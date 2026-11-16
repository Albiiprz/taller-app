import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

// Orden de reparación (borrador de Llave, bloques A–G): fotos, presupuesto,
// autorizaciones, trabajos adicionales, hoja y firmas. Todo vive en el servidor.

export type Actor = { roles: string[]; name: string | null };

export const SECTIONS = ['recepcion', 'inspeccion', 'ejecucion', 'entrega'] as const;
export type Section = (typeof SECTIONS)[number];

const ADMIN = 'Administración';
const OFICINA = 'Oficina';
const JEFE = 'Jefe de Taller';
const TECNICO = 'Técnico';
const CONTA = 'Contabilidad';

const SECTION_ROLES: Record<Section, string[]> = {
  recepcion: [ADMIN, OFICINA, JEFE],
  inspeccion: [ADMIN, JEFE, TECNICO],
  ejecucion: [ADMIN, JEFE, TECNICO],
  entrega: [ADMIN, OFICINA, CONTA],
};
const BUDGET_ROLES = [ADMIN, OFICINA, JEFE];
const INTERNAL_APPROVAL_ROLES = [ADMIN];
const MANAGE_PHOTO_ROLES = [ADMIN, OFICINA, JEFE];

// Campos permitidos por bloque de la hoja (texto, sí/no o lista).
const SECTION_FIELDS: Record<Section, string[]> = {
  recepcion: [
    'canal', 'canalOtro', 'citaPrevia', 'urgencia',
    'datosFiscales', 'autorizaNombre', 'autorizaTelefono', 'autorizaEmail',
    'docFichaTecnica', 'docPermisoCirculacion', 'docDatosFrio', 'docAtp', 'horasEquipo',
    'servicios', 'servicioOtro', 'sintoma', 'horarioEntrega',
  ],
  inspeccion: ['alcance', 'queHaceFalta', 'derivado', 'derivadoNota', 'tiempoEstimado', 'fechaPrevista'],
  ejecucion: ['trabajoRealizado', 'retraso', 'retrasoMotivo', 'certificadoTacografo'],
  entrega: [
    'explicado', 'garantia', 'formaPago', 'entregadoPor', 'entregadoEn',
    'proximaRevisionTacografo', 'resena',
  ],
};

const VIAS = ['Firma', 'Teléfono', 'WhatsApp', 'Email'];
const PHOTO_TAGS = ['Recepción', 'Avería', 'Reparación', 'Entrega', 'Material'];
const BUDGET_STATUSES = ['BORRADOR', 'ENVIADO', 'APROBADO', 'RECHAZADO'];
const MAX_IMAGE_CHARS = 3_000_000; // ~2,2 MB de imagen

type BudgetLine = { id: string; concept: string; qty: number; price: number };

@Injectable()
export class OrdenService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly db: DatabaseService) {}

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async onModuleInit() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS work_order_photos (
        id BIGSERIAL PRIMARY KEY,
        work_order_id BIGINT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        tag TEXT NOT NULL,
        data_url TEXT NOT NULL,
        actor_role TEXT,
        actor_name TEXT,
        origin TEXT NOT NULL DEFAULT 'web',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_work_order_photos_wo ON work_order_photos(work_order_id);

      CREATE TABLE IF NOT EXISTS work_order_budgets (
        work_order_id BIGINT PRIMARY KEY REFERENCES work_orders(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'BORRADOR',
        lines_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        authorized_by TEXT,
        authorized_via TEXT,
        authorized_at TIMESTAMPTZ,
        recorded_by TEXT,
        internal_approved_by TEXT,
        internal_approved_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS work_order_extra_works (
        id BIGSERIAL PRIMARY KEY,
        work_order_id BIGINT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        description TEXT NOT NULL,
        amount NUMERIC(10,2),
        status TEXT NOT NULL DEFAULT 'PENDIENTE',
        authorized_by TEXT,
        authorized_via TEXT,
        authorized_at TIMESTAMPTZ,
        recorded_by TEXT,
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_work_order_extra_works_wo ON work_order_extra_works(work_order_id);

      CREATE TABLE IF NOT EXISTS work_order_sheets (
        work_order_id BIGINT PRIMARY KEY REFERENCES work_orders(id) ON DELETE CASCADE,
        data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS work_order_signatures (
        id BIGSERIAL PRIMARY KEY,
        work_order_id BIGINT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        moment TEXT NOT NULL,
        signer_name TEXT NOT NULL,
        data_url TEXT NOT NULL,
        recorded_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_work_order_signatures_wo ON work_order_signatures(work_order_id);

      ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS next_tacho_revision DATE;
      ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS tacho_reminder_done_for DATE;
    `);

    if ((process.env.NOTIFICATION_WORKER_ENABLED ?? 'true').toLowerCase() !== 'false') {
      this.timer = setInterval(() => void this.queueDailyTachoPush().catch(() => undefined), 30 * 60_000);
      void this.queueDailyTachoPush().catch(() => undefined);
    }
  }

  // Una vez al día (de 9 a 20 h) deja un aviso push si hay revisiones de tacógrafo por avisar.
  // Lo envía el trabajador de avisos que ya existe (notification_jobs).
  private async queueDailyTachoPush() {
    const now = new Date();
    const hour = Number(now.toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Madrid' }));
    if (hour < 9 || hour >= 20) return;
    const today = now.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    const last = await this.db.query("SELECT value FROM app_settings WHERE key = 'tacho_push_last_day'");
    if (last.rows[0]?.value === today) return;
    await this.db.query(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ('tacho_push_last_day', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [today],
    );
    const pending = await this.tachoReminders(31);
    if (pending.length === 0) return;
    await this.db.query(
      `INSERT INTO notification_jobs (type, channel, status, run_at, payload_json)
       VALUES ('TACHO_REMINDER', 'WEB_PUSH', 'PENDING', NOW(), $1::jsonb)`,
      [
        JSON.stringify({
          title: 'Revisión de tacógrafo',
          body: `${pending.length} vehículo${pending.length > 1 ? 's' : ''} con revisión en el próximo mes. Avisa al cliente.`,
          url: '/avisos',
        }),
      ],
    );
  }

  // ── Fotos ──────────────────────────────────────────────

  async listPhotos(id: string) {
    const woId = await this.workOrderId(id);
    const res = await this.db.query(
      `SELECT id, tag, data_url, actor_role, actor_name, origin, created_at
       FROM work_order_photos WHERE work_order_id = $1 ORDER BY created_at DESC, id DESC`,
      [woId],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      tag: r.tag,
      dataUrl: r.data_url,
      actorRole: r.actor_role,
      actorName: r.actor_name,
      origin: r.origin,
      createdAt: r.created_at,
    }));
  }

  async addPhoto(id: string, body: { tag?: string; dataUrl?: string; origin?: string; createdAt?: string }, actor: Actor) {
    const woId = await this.workOrderId(id);
    const tag = PHOTO_TAGS.includes(body.tag ?? '') ? body.tag! : 'Avería';
    const dataUrl = this.image(body.dataUrl);
    const createdAt = this.optionalDate(body.createdAt) ?? new Date();
    const res = await this.db.query(
      `INSERT INTO work_order_photos (work_order_id, tag, data_url, actor_role, actor_name, origin, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [woId, tag, dataUrl, actor.roles[0] ?? null, actor.name, body.origin === 'movil' ? 'movil' : 'web', createdAt],
    );
    await this.audit(woId, 'foto', `Foto añadida · ${tag}`, actor);
    return { id: String(res.rows[0].id) };
  }

  async deletePhoto(id: string, photoId: string, actor: Actor) {
    const woId = await this.workOrderId(id);
    const res = await this.db.query(
      'SELECT actor_name, tag FROM work_order_photos WHERE id = $1 AND work_order_id = $2',
      [this.num(photoId), woId],
    );
    const photo = res.rows[0];
    if (!photo) throw new NotFoundException('Foto no encontrada');
    const isAuthor = actor.name && photo.actor_name === actor.name;
    if (!isAuthor && !this.has(actor, MANAGE_PHOTO_ROLES)) {
      throw new ForbiddenException('Solo quien hizo la foto, oficina o jefe de taller pueden borrarla');
    }
    await this.db.query('DELETE FROM work_order_photos WHERE id = $1', [this.num(photoId)]);
    await this.audit(woId, 'foto', `Foto borrada · ${photo.tag}`, actor);
    return { deleted: true };
  }

  // ── Presupuesto y autorización ─────────────────────────

  async getBudget(id: string) {
    const woId = await this.workOrderId(id);
    const res = await this.db.query('SELECT * FROM work_order_budgets WHERE work_order_id = $1', [woId]);
    const extras = await this.db.query(
      'SELECT * FROM work_order_extra_works WHERE work_order_id = $1 ORDER BY created_at ASC, id ASC',
      [woId],
    );
    const b = res.rows[0];
    return {
      status: b?.status ?? 'BORRADOR',
      lines: (b?.lines_json ?? []) as BudgetLine[],
      authorizedBy: b?.authorized_by ?? null,
      authorizedVia: b?.authorized_via ?? null,
      authorizedAt: b?.authorized_at ?? null,
      recordedBy: b?.recorded_by ?? null,
      internalApprovedBy: b?.internal_approved_by ?? null,
      internalApprovedAt: b?.internal_approved_at ?? null,
      updatedAt: b?.updated_at ?? null,
      exists: Boolean(b),
      extras: extras.rows.map((e) => ({
        id: String(e.id),
        description: e.description,
        amount: e.amount === null ? null : Number(e.amount),
        status: e.status,
        authorizedBy: e.authorized_by,
        authorizedVia: e.authorized_via,
        authorizedAt: e.authorized_at,
        recordedBy: e.recorded_by,
        createdBy: e.created_by,
        createdAt: e.created_at,
      })),
    };
  }

  async saveBudget(
    id: string,
    body: {
      status?: string;
      lines?: BudgetLine[];
      authorizedBy?: string;
      authorizedVia?: string;
      authorizedAt?: string;
    },
    actor: Actor,
  ) {
    this.require(actor, BUDGET_ROLES, 'No tienes permiso para modificar presupuestos');
    const woId = await this.workOrderId(id);
    const before = await this.getBudget(id);

    const lines = body.lines === undefined ? before.lines : this.lines(body.lines);
    const status = body.status === undefined ? before.status : body.status;
    if (!BUDGET_STATUSES.includes(status)) throw new BadRequestException('Estado de presupuesto no válido');

    let authorizedBy = before.authorizedBy;
    let authorizedVia = before.authorizedVia;
    let authorizedAt: Date | string | null = before.authorizedAt;
    let recordedBy = before.recordedBy;
    if (status === 'APROBADO' && before.status !== 'APROBADO') {
      // El borrador pide: quién del cliente autoriza, cuándo y por qué vía.
      authorizedBy = this.text(body.authorizedBy, 'Escribe quién del cliente lo autoriza');
      authorizedVia = this.via(body.authorizedVia);
      authorizedAt = this.optionalDate(body.authorizedAt) ?? new Date();
      recordedBy = actor.name;
    }
    if (status !== 'APROBADO') {
      authorizedBy = null;
      authorizedVia = null;
      authorizedAt = null;
      recordedBy = null;
    }
    // Si cambian las líneas de un presupuesto ya aprobado internamente, hay que volver a aprobarlo.
    const linesChanged = JSON.stringify(lines) !== JSON.stringify(before.lines);
    const resetInternal = linesChanged || status !== before.status;

    await this.db.query(
      `INSERT INTO work_order_budgets
         (work_order_id, status, lines_json, authorized_by, authorized_via, authorized_at, recorded_by,
          internal_approved_by, internal_approved_at, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, NOW())
       ON CONFLICT (work_order_id) DO UPDATE SET
         status = EXCLUDED.status, lines_json = EXCLUDED.lines_json,
         authorized_by = EXCLUDED.authorized_by, authorized_via = EXCLUDED.authorized_via,
         authorized_at = EXCLUDED.authorized_at, recorded_by = EXCLUDED.recorded_by,
         internal_approved_by = EXCLUDED.internal_approved_by,
         internal_approved_at = EXCLUDED.internal_approved_at, updated_at = NOW()`,
      [
        woId, status, JSON.stringify(lines), authorizedBy, authorizedVia, authorizedAt, recordedBy,
        resetInternal ? null : before.internalApprovedBy,
        resetInternal ? null : before.internalApprovedAt,
      ],
    );

    const after = await this.getBudget(id);
    const msg =
      status !== before.status
        ? status === 'APROBADO'
          ? `Presupuesto autorizado por ${authorizedBy} (${authorizedVia})`
          : `Presupuesto: ${status.toLowerCase()}`
        : 'Presupuesto modificado';
    await this.audit(woId, 'presupuesto', msg, actor, this.budgetSnapshot(before), this.budgetSnapshot(after));
    return after;
  }

  async internalApproval(id: string, body: { approved?: boolean }, actor: Actor) {
    this.require(actor, INTERNAL_APPROVAL_ROLES, 'Solo gerencia (Administración) aprueba por dentro');
    const woId = await this.workOrderId(id);
    const before = await this.getBudget(id);
    if (!before.exists) throw new BadRequestException('Primero guarda el presupuesto');
    const approved = body.approved !== false;
    await this.db.query(
      `UPDATE work_order_budgets SET internal_approved_by = $2, internal_approved_at = $3, updated_at = NOW()
       WHERE work_order_id = $1`,
      [woId, approved ? actor.name ?? 'Administración' : null, approved ? new Date() : null],
    );
    await this.audit(woId, 'presupuesto', approved ? 'Aprobación interna de gerencia' : 'Aprobación interna retirada', actor);
    return this.getBudget(id);
  }

  async addExtra(id: string, body: { description?: string; amount?: number | string | null }, actor: Actor) {
    this.require(actor, [ADMIN, OFICINA, JEFE, TECNICO], 'No tienes permiso para añadir trabajos');
    const woId = await this.workOrderId(id);
    const description = this.text(body.description, 'Escribe qué trabajo adicional hace falta');
    const amount = this.amount(body.amount);
    await this.db.query(
      `INSERT INTO work_order_extra_works (work_order_id, description, amount, created_by) VALUES ($1, $2, $3, $4)`,
      [woId, description, amount, actor.name],
    );
    await this.audit(woId, 'presupuesto', `Trabajo adicional pendiente de autorizar: ${description}`, actor);
    return this.getBudget(id);
  }

  async decideExtra(
    id: string,
    extraId: string,
    body: { status?: string; authorizedBy?: string; authorizedVia?: string; authorizedAt?: string; amount?: number | string | null },
    actor: Actor,
  ) {
    this.require(actor, BUDGET_ROLES, 'No tienes permiso para registrar autorizaciones');
    const woId = await this.workOrderId(id);
    const res = await this.db.query('SELECT * FROM work_order_extra_works WHERE id = $1 AND work_order_id = $2', [
      this.num(extraId),
      woId,
    ]);
    const extra = res.rows[0];
    if (!extra) throw new NotFoundException('Trabajo adicional no encontrado');
    const status = body.status;
    if (status !== 'AUTORIZADO' && status !== 'RECHAZADO') throw new BadRequestException('Elige autorizado o rechazado');
    const by = this.text(body.authorizedBy, 'Escribe quién del cliente responde');
    const via = this.via(body.authorizedVia);
    const at = this.optionalDate(body.authorizedAt) ?? new Date();
    const amount = body.amount === undefined ? extra.amount : this.amount(body.amount);
    await this.db.query(
      `UPDATE work_order_extra_works
       SET status = $2, authorized_by = $3, authorized_via = $4, authorized_at = $5, recorded_by = $6, amount = $7
       WHERE id = $1`,
      [extra.id, status, by, via, at, actor.name, amount],
    );
    await this.audit(
      woId,
      'presupuesto',
      `Trabajo adicional ${status === 'AUTORIZADO' ? 'autorizado' : 'rechazado'} por ${by} (${via}): ${extra.description}`,
      actor,
    );
    return this.getBudget(id);
  }

  // ── Hoja (bloques A–G) ─────────────────────────────────

  async getSheet(id: string) {
    const woId = await this.workOrderId(id);
    const res = await this.db.query('SELECT data_json, updated_at FROM work_order_sheets WHERE work_order_id = $1', [woId]);
    return { data: (res.rows[0]?.data_json ?? {}) as Record<string, unknown>, updatedAt: res.rows[0]?.updated_at ?? null };
  }

  async saveSheet(id: string, body: { section?: string; fields?: Record<string, unknown> }, actor: Actor) {
    const section = body.section as Section;
    if (!SECTIONS.includes(section)) throw new BadRequestException('Bloque no válido');
    this.require(actor, SECTION_ROLES[section], 'No tienes permiso para rellenar este bloque');
    const woId = await this.workOrderId(id);
    const current = await this.getSheet(id);

    const allowed = SECTION_FIELDS[section];
    const changes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(body.fields ?? {})) {
      if (!allowed.includes(key)) continue;
      changes[key] = this.cleanValue(value);
    }
    if (Object.keys(changes).length === 0) return current;

    const before = Object.fromEntries(Object.keys(changes).map((k) => [k, current.data[k] ?? null]));
    const next = { ...current.data, ...changes };
    await this.db.query(
      `INSERT INTO work_order_sheets (work_order_id, data_json, updated_at) VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (work_order_id) DO UPDATE SET data_json = EXCLUDED.data_json, updated_at = NOW()`,
      [woId, JSON.stringify(next)],
    );

    if ('proximaRevisionTacografo' in changes) {
      const date = typeof changes.proximaRevisionTacografo === 'string' ? changes.proximaRevisionTacografo : null;
      await this.db.query(
        `UPDATE vehicles SET next_tacho_revision = $2, tacho_reminder_done_for = NULL
         WHERE id = (SELECT vehicle_id FROM work_orders WHERE id = $1)
            OR (plate = (SELECT plate FROM work_orders WHERE id = $1)
                AND (SELECT vehicle_id FROM work_orders WHERE id = $1) IS NULL)`,
        [woId, date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null],
      );
    }

    const labels: Record<Section, string> = {
      recepcion: 'Recepción',
      inspeccion: 'Inspección',
      ejecucion: 'Ejecución',
      entrega: 'Entrega',
    };
    await this.audit(woId, 'hoja', `Orden de reparación · ${labels[section]} actualizada`, actor, before, changes);
    return this.getSheet(id);
  }

  // ── Firmas ─────────────────────────────────────────────

  async listSignatures(id: string) {
    const woId = await this.workOrderId(id);
    const res = await this.db.query(
      'SELECT * FROM work_order_signatures WHERE work_order_id = $1 ORDER BY created_at ASC, id ASC',
      [woId],
    );
    return res.rows.map((s) => ({
      id: String(s.id),
      moment: s.moment,
      signerName: s.signer_name,
      dataUrl: s.data_url,
      recordedBy: s.recorded_by,
      createdAt: s.created_at,
    }));
  }

  async addSignature(id: string, body: { moment?: string; signerName?: string; dataUrl?: string }, actor: Actor) {
    const woId = await this.workOrderId(id);
    const moment = body.moment === 'ENTREGA' ? 'ENTREGA' : body.moment === 'ENTRADA' ? 'ENTRADA' : null;
    if (!moment) throw new BadRequestException('Elige firma de entrada o de entrega');
    const signer = this.text(body.signerName, 'Escribe el nombre de quien firma');
    const dataUrl = this.image(body.dataUrl);
    await this.db.query(
      `INSERT INTO work_order_signatures (work_order_id, moment, signer_name, data_url, recorded_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [woId, moment, signer, dataUrl, actor.name],
    );
    await this.audit(woId, 'firma', `Firma de ${moment === 'ENTRADA' ? 'entrada' : 'entrega'}: ${signer}`, actor);
    return this.listSignatures(id);
  }

  // ── Aviso de próxima revisión de tacógrafo ─────────────

  async tachoReminders(days = 31) {
    const res = await this.db.query(
      `SELECT v.id, v.plate, v.model, v.next_tacho_revision::text AS next_revision, v.next_tacho_revision < CURRENT_DATE AS overdue,
              c.name AS client_name, c.phone AS client_phone, c.company AS client_company
       FROM vehicles v
       LEFT JOIN clients c ON c.id = v.client_id
       WHERE v.next_tacho_revision IS NOT NULL
         AND v.next_tacho_revision <= CURRENT_DATE + $1::int
         AND v.next_tacho_revision >= CURRENT_DATE - 60
         AND (v.tacho_reminder_done_for IS NULL OR v.tacho_reminder_done_for <> v.next_tacho_revision)
       ORDER BY v.next_tacho_revision ASC`,
      [days],
    );
    return res.rows.map((r) => ({
      vehicleId: String(r.id),
      plate: r.plate,
      model: r.model,
      nextRevision: r.next_revision,
      overdue: Boolean(r.overdue),
      clientName: r.client_name,
      clientPhone: r.client_phone,
      clientCompany: r.client_company,
    }));
  }

  async markTachoReminderDone(vehicleId: string, actor: Actor) {
    this.require(actor, [ADMIN, OFICINA], 'Solo oficina marca los avisos como hechos');
    const res = await this.db.query(
      `UPDATE vehicles SET tacho_reminder_done_for = next_tacho_revision WHERE id = $1 RETURNING plate`,
      [this.num(vehicleId)],
    );
    if (!res.rows[0]) throw new NotFoundException('Vehículo no encontrado');
    await this.db.query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, actor_role, actor_name, payload_json)
       VALUES ('vehicle', $1, 'tacho_reminder_done', $2, $3, '{}'::jsonb)`,
      [vehicleId, actor.roles[0] ?? null, actor.name],
    );
    return { done: true };
  }

  // ── Ayudas ─────────────────────────────────────────────

  private budgetSnapshot(b: Awaited<ReturnType<OrdenService['getBudget']>>) {
    const total = b.lines.reduce((sum, l) => sum + l.qty * l.price, 0);
    return { status: b.status, total, lines: b.lines.length, authorizedBy: b.authorizedBy, authorizedVia: b.authorizedVia };
  }

  private async workOrderId(id: string): Promise<number> {
    const n = this.num(id);
    const res = await this.db.query('SELECT id FROM work_orders WHERE id = $1', [n]);
    if (!res.rows[0]) throw new NotFoundException(`OT #${n} no encontrada`);
    return n;
  }

  private num(value: string): number {
    const n = Number(value);
    if (!Number.isInteger(n) || n <= 0) throw new BadRequestException('id inválido');
    return n;
  }

  private has(actor: Actor, roles: string[]) {
    return actor.roles.some((r) => roles.includes(r));
  }

  private require(actor: Actor, roles: string[], message: string) {
    if (!this.has(actor, roles)) throw new ForbiddenException(message);
  }

  private text(value: unknown, message: string): string {
    const s = typeof value === 'string' ? value.trim() : '';
    if (!s) throw new BadRequestException(message);
    return s.slice(0, 500);
  }

  private via(value: unknown): string {
    if (typeof value !== 'string' || !VIAS.includes(value)) {
      throw new BadRequestException('Elige la vía: firma, teléfono, WhatsApp o email');
    }
    return value;
  }

  private amount(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(String(value).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) throw new BadRequestException('Importe no válido');
    return Math.round(n * 100) / 100;
  }

  private lines(value: unknown): BudgetLine[] {
    if (!Array.isArray(value)) throw new BadRequestException('Líneas de presupuesto no válidas');
    return value.slice(0, 200).map((l: Partial<BudgetLine>, i) => {
      const concept = typeof l.concept === 'string' ? l.concept.trim().slice(0, 300) : '';
      const qty = Number(l.qty);
      const price = Number(l.price);
      if (!concept || !Number.isFinite(qty) || !Number.isFinite(price)) {
        throw new BadRequestException(`Revisa la línea ${i + 1} del presupuesto`);
      }
      return { id: typeof l.id === 'string' && l.id ? l.id : `${Date.now()}-${i}`, concept, qty, price };
    });
  }

  private image(value: unknown): string {
    if (typeof value !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(value)) {
      throw new BadRequestException('Imagen no válida');
    }
    if (value.length > MAX_IMAGE_CHARS) throw new BadRequestException('La imagen es demasiado grande');
    return value;
  }

  private optionalDate(value: unknown): Date | null {
    if (typeof value !== 'string' || !value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  private cleanValue(value: unknown): unknown {
    if (typeof value === 'boolean' || value === null) return value;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') return value.trim().slice(0, 2000);
    if (Array.isArray(value)) return value.filter((v) => typeof v === 'string').map((v: string) => v.slice(0, 100)).slice(0, 20);
    return null;
  }

  private async audit(
    woId: number,
    eventType: string,
    message: string,
    actor: Actor,
    beforeData?: unknown,
    afterData?: unknown,
  ) {
    await this.db.query(
      `INSERT INTO audit_events (work_order_id, event_type, message, actor_role, actor_name, origin, before_json, after_json)
       VALUES ($1, $2, $3, $4, $5, 'web', $6::jsonb, $7::jsonb)`,
      [
        woId,
        eventType,
        message,
        actor.roles[0] ?? null,
        actor.name,
        beforeData === undefined ? null : JSON.stringify(beforeData),
        afterData === undefined ? null : JSON.stringify(afterData),
      ],
    );
  }
}
