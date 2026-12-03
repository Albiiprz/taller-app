import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { isPlaceholderClient, isPlaceholderPlate, PLACEHOLDER_PLATE_SQL } from '../datos/datos.helpers';
import { AvisosService, OFICINA_AVISOS } from '../avisos/avisos.service';

// Orden de reparación sencilla: 3 momentos (entrada, trabajo, salida) y 4 estados que avanzan solos.
//  · Citado     (PROGRAMADA)       → llega solo desde Google Calendar.
//  · En taller  (RECEPCION / REPARACION) → firma de entrada; el técnico pulsa Empiezo.
//  · Listo      (LISTO_ENTREGA)    → el técnico pulsa Terminado: se descuenta el stock.
//  · Entregado  (ENTREGADO)        → firma de salida: garantía y próxima revisión de tacógrafo.

export type Actor = { roles: string[]; name: string | null };

const ADMIN = 'Administración';
const OFICINA = 'Oficina';
const JEFE = 'Jefe de Taller';
const TECNICO = 'Técnico';
const CONTA = 'Contabilidad';

const OFFICE_ROLES = [ADMIN, OFICINA, JEFE, CONTA];
const WORKSHOP_ROLES = [ADMIN, OFICINA, JEFE, TECNICO];
const MANAGE_PHOTO_ROLES = [ADMIN, OFICINA, JEFE];

const VIAS = ['Firma', 'Teléfono', 'WhatsApp', 'Email'];
const PHOTO_TAGS = ['Recepción', 'Avería', 'Reparación', 'Entrega', 'Material'];
const MAX_IMAGE_CHARS = 3_000_000; // ~2,2 MB de imagen

export const CITADO = ['PROGRAMADA', 'PRE_ENTRADA'];
export const EN_TALLER = ['RECEPCION', 'DIAGNOSTICO', 'PRESUPUESTO_ENVIADO', 'APROBADO', 'REPARACION', 'QC'];
const LISTO = ['LISTO_ENTREGA'];

export const GARANTIA =
  'El periodo de garantía será de tres meses, salvo si se trata de vehículos industriales, en que este periodo será de quince días, considerándose extinguida antes de citados periodos si el vehículo ha recorrido más de dos mil kilómetros. Todo esto se entiende sin perjuicio del hecho de que las piezas incluidas en la reparación tengan un plazo de garantía superior, rigiendo en este caso y para estas piezas el plazo mayor.';

type BudgetLine = { id: string; concept: string; qty: number; price: number; productId?: string | null };

// Los precios del catálogo y del presupuesto van sin IVA. Al cliente se le enseña también con IVA.
export const IVA_PCT = 21;
export function conIva(base: number) {
  const b = Math.round(base * 100) / 100;
  const iva = Math.round(b * IVA_PCT) / 100;
  return { base: b, iva, total: Math.round((b + iva) * 100) / 100 };
}

const SISTEMA: Actor = { roles: [], name: 'Automático' };

// «Revisión tacógrafo - 1234KLM» → «revision tacografo 1234klm»
function normWork(v: string | null | undefined) {
  return (v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

type Elecciones = { piezas: 'SI' | 'NO'; imprevisto: 'AVISO' | 'PROCEDER'; autorizo: true };

@Injectable()
export class OrdenService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly avisos: AvisosService,
  ) {}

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
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS work_order_extra_works (
        id BIGSERIAL PRIMARY KEY,
        work_order_id BIGINT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        description TEXT NOT NULL,
        amount NUMERIC(10,2),
        product_id TEXT,
        qty NUMERIC(10,2) NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'PENDIENTE',
        authorized_by TEXT,
        authorized_via TEXT,
        authorized_at TIMESTAMPTZ,
        recorded_by TEXT,
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE work_order_extra_works ADD COLUMN IF NOT EXISTS product_id TEXT;
      ALTER TABLE work_order_extra_works ADD COLUMN IF NOT EXISTS qty NUMERIC(10,2) NOT NULL DEFAULT 1;
      CREATE INDEX IF NOT EXISTS idx_work_order_extra_works_wo ON work_order_extra_works(work_order_id);

      CREATE TABLE IF NOT EXISTS work_order_signatures (
        id BIGSERIAL PRIMARY KEY,
        work_order_id BIGINT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        moment TEXT NOT NULL,
        signer_name TEXT NOT NULL,
        data_url TEXT NOT NULL,
        accepted_text TEXT,
        recorded_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE work_order_signatures ADD COLUMN IF NOT EXISTS accepted_text TEXT;
      ALTER TABLE work_order_signatures ADD COLUMN IF NOT EXISTS choices JSONB;
      CREATE INDEX IF NOT EXISTS idx_work_order_signatures_wo ON work_order_signatures(work_order_id);

      ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS stock_discounted_at TIMESTAMPTZ;
      ALTER TABLE products ADD COLUMN IF NOT EXISTS price NUMERIC(10,2);
      ALTER TABLE products ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'pieza';
      ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS next_tacho_revision DATE;
      ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS tacho_reminder_done_for DATE;
    `);

    await this.linkVehiclesToClients();

    if ((process.env.NOTIFICATION_WORKER_ENABLED ?? 'true').toLowerCase() !== 'false') {
      this.timer = setInterval(() => void this.housekeeping().catch(() => undefined), 30 * 60_000);
      void this.housekeeping().catch(() => undefined);
    }
  }

  // ── Acciones que hacen avanzar la orden ────────────────

  async empezar(id: string, actor: Actor) {
    this.require(actor, WORKSHOP_ROLES, 'No tienes permiso para empezar trabajos');
    const wo = await this.workOrder(id);
    if (LISTO.includes(wo.status) || this.isDelivered(wo.status)) {
      throw new BadRequestException('Este trabajo ya está terminado');
    }
    await this.setStatus(wo, 'REPARACION', actor, 'Empieza el trabajo');
    const running = await this.db.query(
      'SELECT 1 FROM work_order_time_sessions WHERE work_order_id = $1 AND ended_at IS NULL',
      [wo.id],
    );
    if (!running.rows[0]) {
      await this.db.query(
        `INSERT INTO work_order_time_sessions (work_order_id, started_at, actor_role, actor_name, origin)
         VALUES ($1, NOW(), $2, $3, 'web')`,
        [wo.id, actor.roles[0] ?? null, actor.name],
      );
    }
    // Quien empieza un trabajo sin dueño (o de «Sin asignar», la cuenta de Google) se lo queda.
    if (actor.name) {
      await this.db.query(
        `UPDATE work_orders SET assigned_to_user_id = (SELECT id FROM users WHERE name = $2 AND is_active LIMIT 1)
         WHERE id = $1 AND (assigned_to_user_id IS NULL
           OR assigned_to_user_id IN (SELECT id FROM users WHERE login_name = $3))`,
        [wo.id, actor.name, (process.env.GOOGLE_IMPORT_TECHNICIAN_LOGIN ?? 'tecnico').trim()],
      );
    }
    return this.summary(id);
  }

  async terminar(id: string, actor: Actor) {
    this.require(actor, WORKSHOP_ROLES, 'No tienes permiso para terminar trabajos');
    const wo = await this.workOrder(id);
    if (this.isDelivered(wo.status)) throw new BadRequestException('Este trabajo ya está entregado');
    await this.db.query(
      `UPDATE work_order_time_sessions
       SET ended_at = NOW(), total_seconds = GREATEST(0, EXTRACT(EPOCH FROM (NOW() - started_at))::int)
       WHERE work_order_id = $1 AND ended_at IS NULL`,
      [wo.id],
    );
    await this.db.query(
      `INSERT INTO work_order_time (work_order_id, total_seconds, running, started_at, updated_at)
       VALUES ($1, (SELECT COALESCE(SUM(total_seconds),0) FROM work_order_time_sessions WHERE work_order_id = $1), FALSE, NULL, NOW())
       ON CONFLICT (work_order_id) DO UPDATE SET total_seconds = EXCLUDED.total_seconds, running = FALSE, started_at = NULL, updated_at = NOW()`,
      [wo.id],
    );
    await this.discountStock(wo.id, actor);
    const yaEstaba = LISTO.includes(wo.status);
    await this.setStatus(wo, 'LISTO_ENTREGA', actor, 'Trabajo terminado');
    if (!yaEstaba) {
      void this.avisos.notify({
        tipo: 'TRABAJO_TERMINADO',
        roles: OFICINA_AVISOS,
        exceptName: actor.name,
        title: `Terminado · ${this.matricula(wo)}`,
        body: `${wo.title || wo.work_type || 'Trabajo'}${actor.name ? ` (${actor.name})` : ''}. Avisa al cliente para que pase a recogerlo.`,
        url: `/ordenes/${wo.id}`,
      });
    }
    return this.summary(id);
  }

  // ── Resumen de la orden (lo que pinta la pantalla) ─────

  async summary(id: string) {
    const wo = await this.workOrder(id);
    const time = await this.db.query(
      `SELECT COALESCE(SUM(CASE WHEN ended_at IS NULL THEN EXTRACT(EPOCH FROM (NOW() - started_at))::int ELSE total_seconds END),0)::int AS seconds,
              BOOL_OR(ended_at IS NULL) AS running,
              MIN(started_at) AS first_start, MAX(ended_at) AS last_end
       FROM work_order_time_sessions WHERE work_order_id = $1`,
      [wo.id],
    );
    const t = time.rows[0] ?? {};
    return {
      id: String(wo.id),
      step: this.step(wo.status),
      status: wo.status,
      seconds: Number(t.seconds ?? 0),
      running: Boolean(t.running),
      startedAt: t.first_start ?? null,
      finishedAt: t.last_end ?? null,
      stockDiscountedAt: wo.stock_discounted_at ?? null,
      garantia: GARANTIA,
    };
  }

  // ── Fotos (opcionales) ─────────────────────────────────

  async listPhotos(id: string) {
    const wo = await this.workOrder(id);
    const res = await this.db.query(
      `SELECT id, tag, data_url, actor_role, actor_name, origin, created_at
       FROM work_order_photos WHERE work_order_id = $1 ORDER BY created_at DESC, id DESC`,
      [wo.id],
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
    const wo = await this.workOrder(id);
    const tag = PHOTO_TAGS.includes(body.tag ?? '') ? body.tag! : 'Avería';
    const dataUrl = this.image(body.dataUrl);
    const createdAt = this.optionalDate(body.createdAt) ?? new Date();
    const res = await this.db.query(
      `INSERT INTO work_order_photos (work_order_id, tag, data_url, actor_role, actor_name, origin, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [wo.id, tag, dataUrl, actor.roles[0] ?? null, actor.name, body.origin === 'movil' ? 'movil' : 'web', createdAt],
    );
    await this.audit(wo.id, 'foto', `Foto añadida · ${tag}`, actor);
    return { id: String(res.rows[0].id) };
  }

  async deletePhoto(id: string, photoId: string, actor: Actor) {
    const wo = await this.workOrder(id);
    const res = await this.db.query(
      'SELECT actor_name, tag FROM work_order_photos WHERE id = $1 AND work_order_id = $2',
      [this.num(photoId), wo.id],
    );
    const photo = res.rows[0];
    if (!photo) throw new NotFoundException('Foto no encontrada');
    const isAuthor = actor.name && photo.actor_name === actor.name;
    if (!isAuthor && !this.has(actor, MANAGE_PHOTO_ROLES)) {
      throw new ForbiddenException('Solo quien hizo la foto, oficina o jefe de taller pueden borrarla');
    }
    await this.db.query('DELETE FROM work_order_photos WHERE id = $1', [this.num(photoId)]);
    await this.audit(wo.id, 'foto', `Foto borrada · ${photo.tag}`, actor);
    return { deleted: true };
  }

  // ── Presupuesto (líneas del catálogo o libres) y extras ─

  async getBudget(id: string) {
    const wo = await this.workOrder(id);
    await this.autoBudget(wo);
    const res = await this.db.query('SELECT * FROM work_order_budgets WHERE work_order_id = $1', [wo.id]);
    const extras = await this.db.query(
      'SELECT * FROM work_order_extra_works WHERE work_order_id = $1 ORDER BY created_at ASC, id ASC',
      [wo.id],
    );
    const b = res.rows[0];
    const lines = (b?.lines_json ?? []) as BudgetLine[];
    const extraRows = extras.rows.map((e) => ({
      id: String(e.id),
      description: e.description,
      amount: e.amount === null ? null : Number(e.amount),
      productId: e.product_id ?? null,
      qty: Number(e.qty ?? 1),
      status: e.status as 'PENDIENTE' | 'AUTORIZADO' | 'RECHAZADO',
      authorizedBy: e.authorized_by,
      authorizedVia: e.authorized_via,
      authorizedAt: e.authorized_at,
      recordedBy: e.recorded_by,
      createdBy: e.created_by,
      createdAt: e.created_at,
    }));
    const total = lines.reduce((s, l) => s + l.qty * l.price, 0);
    const extrasTotal = extraRows.filter((e) => e.status === 'AUTORIZADO').reduce((s, e) => s + (e.amount ?? 0), 0);
    return {
      status: (b?.status ?? 'BORRADOR') as string,
      lines,
      total: Math.round(total * 100) / 100,
      totalWithExtras: Math.round((total + extrasTotal) * 100) / 100,
      accepted: b?.status === 'APROBADO',
      authorizedBy: b?.authorized_by ?? null,
      authorizedVia: b?.authorized_via ?? null,
      authorizedAt: b?.authorized_at ?? null,
      exists: Boolean(b),
      extras: extraRows,
    };
  }

  async saveLines(id: string, body: { lines?: unknown }, actor: Actor) {
    this.require(actor, OFFICE_ROLES, 'Solo oficina o jefe de taller cambian el presupuesto');
    const wo = await this.workOrder(id);
    const before = await this.getBudget(id);
    if (before.accepted) {
      throw new BadRequestException('El cliente ya firmó este presupuesto. Lo nuevo va como trabajo adicional.');
    }
    const lines = this.lines(body.lines);
    await this.db.query(
      `INSERT INTO work_order_budgets (work_order_id, status, lines_json, updated_at)
       VALUES ($1, 'BORRADOR', $2::jsonb, NOW())
       ON CONFLICT (work_order_id) DO UPDATE SET lines_json = EXCLUDED.lines_json, updated_at = NOW()`,
      [wo.id, JSON.stringify(lines)],
    );
    const after = await this.getBudget(id);
    if (after.total !== before.total || after.lines.length !== before.lines.length) {
      await this.audit(wo.id, 'presupuesto', `Presupuesto: ${this.eur(after.total)}`, actor);
    }
    return after;
  }

  async addExtra(id: string, body: { description?: string; amount?: unknown; productId?: string; qty?: unknown }, actor: Actor) {
    this.require(actor, WORKSHOP_ROLES, 'No tienes permiso para añadir trabajos');
    const wo = await this.workOrder(id);
    let description = typeof body.description === 'string' ? body.description.trim() : '';
    let amount = this.amount(body.amount);
    const qty = Number(body.qty ?? 1) > 0 ? Number(body.qty ?? 1) : 1;
    let productId: string | null = null;
    if (body.productId) {
      const p = await this.db.query('SELECT id, name, price FROM products WHERE id = $1', [String(body.productId)]);
      if (!p.rows[0]) throw new BadRequestException('Esa pieza no está en el catálogo');
      productId = p.rows[0].id;
      if (!description) description = p.rows[0].name;
      if (amount === null && p.rows[0].price !== null && p.rows[0].price !== undefined) amount = Math.round(Number(p.rows[0].price) * qty * 100) / 100;
    }
    if (!description) throw new BadRequestException('Escribe qué trabajo adicional hace falta');
    await this.db.query(
      `INSERT INTO work_order_extra_works (work_order_id, description, amount, product_id, qty, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [wo.id, description.slice(0, 300), amount, productId, qty, actor.name],
    );
    await this.audit(wo.id, 'presupuesto', `Trabajo adicional pendiente de que el cliente lo acepte: ${description}`, actor);
    void this.avisos.notify({
      tipo: 'EXTRA_PEDIDO',
      roles: OFICINA_AVISOS,
      exceptName: actor.name,
      urgente: true,
      title: `Llamar al cliente · ${this.matricula(wo)}`,
      body: `${actor.name ?? 'El taller'} pide un extra: ${description}${amount !== null ? ` (${amount} €)` : ''}. Pregunta al cliente y apunta si lo acepta.`,
      url: `/ordenes/${wo.id}`,
    });
    return this.getBudget(id);
  }

  async decideExtra(
    id: string,
    extraId: string,
    body: { status?: string; authorizedBy?: string; authorizedVia?: string },
    actor: Actor,
  ) {
    this.require(actor, OFFICE_ROLES, 'Solo oficina o jefe de taller apuntan la respuesta del cliente');
    const wo = await this.workOrder(id);
    const res = await this.db.query('SELECT * FROM work_order_extra_works WHERE id = $1 AND work_order_id = $2', [
      this.num(extraId),
      wo.id,
    ]);
    const extra = res.rows[0];
    if (!extra) throw new NotFoundException('Trabajo adicional no encontrado');
    const status = body.status;
    if (status !== 'AUTORIZADO' && status !== 'RECHAZADO') throw new BadRequestException('Elige si lo acepta o no');
    const by = (typeof body.authorizedBy === 'string' && body.authorizedBy.trim()) || wo.client_name || 'Cliente';
    const via = this.via(body.authorizedVia ?? 'Teléfono');
    await this.db.query(
      `UPDATE work_order_extra_works
       SET status = $2, authorized_by = $3, authorized_via = $4, authorized_at = NOW(), recorded_by = $5
       WHERE id = $1`,
      [extra.id, status, by.slice(0, 200), via, actor.name],
    );
    await this.audit(
      wo.id,
      'presupuesto',
      `Trabajo adicional ${status === 'AUTORIZADO' ? 'aceptado' : 'no aceptado'} por ${by} (${via}): ${extra.description}`,
      actor,
    );
    if (extra.status !== status) {
      void this.avisos.notify({
        tipo: 'EXTRA_RESPUESTA',
        userNames: extra.created_by ? [extra.created_by] : [],
        userIds: extra.created_by ? [] : [wo.assigned_to_user_id],
        exceptName: actor.name,
        urgente: true,
        title: `${status === 'AUTORIZADO' ? 'Extra aceptado' : 'Extra NO aceptado'} · ${this.matricula(wo)}`,
        body: `${extra.description}. ${status === 'AUTORIZADO' ? 'Puedes hacerlo.' : 'No lo hagas.'}`,
        url: `/ordenes/${wo.id}`,
      });
    }
    return this.getBudget(id);
  }

  // ── Firmas: la de entrada acepta el presupuesto, la de salida entrega ──

  async listSignatures(id: string) {
    const wo = await this.workOrder(id);
    const res = await this.db.query(
      'SELECT * FROM work_order_signatures WHERE work_order_id = $1 ORDER BY created_at ASC, id ASC',
      [wo.id],
    );
    return res.rows.map((s) => ({
      id: String(s.id),
      moment: s.moment as 'ENTRADA' | 'ENTREGA',
      signerName: s.signer_name,
      dataUrl: s.data_url,
      acceptedText: s.accepted_text ?? null,
      elecciones: (s.choices ?? null) as Elecciones | null,
      recordedBy: s.recorded_by,
      createdAt: s.created_at,
    }));
  }

  /** Lo que marca el cliente antes de firmar la entrega. */
  private elecciones(v: unknown): Elecciones | null {
    const e = (v ?? {}) as Partial<Elecciones>;
    const piezas = e.piezas === 'SI' || e.piezas === 'NO' ? e.piezas : null;
    const imprevisto = e.imprevisto === 'AVISO' || e.imprevisto === 'PROCEDER' ? e.imprevisto : null;
    return piezas && imprevisto && e.autorizo === true ? { piezas, imprevisto, autorizo: true } : null;
  }

  async addSignature(id: string, body: { moment?: string; signerName?: string; dataUrl?: string; elecciones?: unknown }, actor: Actor) {
    this.require(actor, OFFICE_ROLES, 'Las firmas las recoge oficina');
    const wo = await this.workOrder(id);
    const moment = body.moment === 'ENTREGA' ? 'ENTREGA' : body.moment === 'ENTRADA' ? 'ENTRADA' : null;
    if (!moment) throw new BadRequestException('Elige firma de entrada o de salida');
    const signer = this.text(body.signerName, 'Escribe el nombre de quien firma');
    const dataUrl = this.image(body.dataUrl);
    const marcado = moment === 'ENTREGA' ? this.elecciones(body.elecciones) : null;
    const budget = await this.getBudget(id);

    if (moment === 'ENTREGA' && !LISTO.includes(wo.status) && !this.isDelivered(wo.status)) {
      throw new BadRequestException('Primero el taller tiene que marcar el trabajo como terminado');
    }

    const vehiculo = isPlaceholderPlate(wo.plate) ? 'el vehículo' : `el vehículo ${wo.plate}`;
    const accepted =
      moment === 'ENTRADA'
        ? budget.lines.length > 0
          ? `Acepto el presupuesto de ${this.eur(conIva(budget.total).total)} IVA incluido y dejo ${vehiculo} en el taller.`
          : `Dejo ${vehiculo} en el taller y autorizo el diagnóstico. El presupuesto se me comunicará antes de reparar.`
        : `Recojo ${vehiculo}. ${GARANTIA}`;

    await this.db.query(
      `INSERT INTO work_order_signatures (work_order_id, moment, signer_name, data_url, accepted_text, recorded_by, choices)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [wo.id, moment, signer, dataUrl, accepted, actor.name, marcado ? JSON.stringify(marcado) : null],
    );

    if (moment === 'ENTRADA') {
      if (budget.lines.length > 0 && !budget.accepted) {
        await this.db.query(
          `UPDATE work_order_budgets SET status = 'APROBADO', authorized_by = $2, authorized_via = 'Firma',
             authorized_at = NOW(), recorded_by = $3, updated_at = NOW()
           WHERE work_order_id = $1`,
          [wo.id, signer, actor.name],
        );
      }
      if (CITADO.includes(wo.status)) await this.setStatus(wo, 'RECEPCION', actor, `Entrada firmada por ${signer}`);
      else await this.audit(wo.id, 'firma', `Entrada firmada por ${signer}`, actor);
    } else {
      await this.setStatus(wo, 'ENTREGADO', actor, `Entregado; firma ${signer}`);
      if (this.isTacho(wo) && !isPlaceholderPlate(wo.plate)) {
        await this.db.query(
          `UPDATE vehicles SET next_tacho_revision = (CURRENT_DATE + INTERVAL '2 years')::date, tacho_reminder_done_for = NULL
           WHERE id = $1 OR (plate = $2 AND $1::bigint IS NULL)`,
          [wo.vehicle_id, wo.plate],
        );
      }
    }
    return this.listSignatures(id);
  }

  // ── Aviso de próxima revisión de tacógrafo ─────────────

  async tachoReminders(days = 31) {
    const res = await this.db.query(
      `SELECT v.id, v.plate, v.model, v.next_tacho_revision::text AS next_revision,
              v.next_tacho_revision < CURRENT_DATE AS overdue,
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

  // ── Tareas automáticas ─────────────────────────────────

  private async housekeeping() {
    await this.linkVehiclesToClients();
    await this.autoBudgetsTodayTomorrow();
    await this.backfillTachoRevisions();
    await this.queueDailyTachoPush();
  }

  // ── Presupuesto automático desde el catálogo ───────────
  // Si la orden aún no tiene presupuesto y está citada o en taller, se crea con el servicio
  // del catálogo que mejor encaja con el trabajo. Nunca toca una orden que ya tenga presupuesto.
  private async autoBudget(wo: { id: number; status: string; title?: string | null; work_type?: string | null }) {
    if (!CITADO.includes(wo.status) && !EN_TALLER.includes(wo.status)) return false;
    const has = await this.db.query('SELECT 1 FROM work_order_budgets WHERE work_order_id = $1', [wo.id]);
    if (has.rows[0]) return false;
    const product = await this.matchService([wo.work_type, wo.title]);
    // La app no se inventa precios: solo se pone si MALU ha puesto precio a ese servicio en el catálogo.
    if (!product || !(Number(product.price) > 0)) return false;
    const line: BudgetLine = {
      id: `auto-${product.id}`,
      concept: product.name,
      qty: 1,
      price: Math.round(Number(product.price ?? 0) * 100) / 100,
      productId: product.id,
    };
    const ins = await this.db.query(
      `INSERT INTO work_order_budgets (work_order_id, status, lines_json, updated_at)
       VALUES ($1, 'BORRADOR', $2::jsonb, NOW())
       ON CONFLICT (work_order_id) DO NOTHING RETURNING work_order_id`,
      [wo.id, JSON.stringify([line])],
    );
    if (!ins.rows[0]) return false;
    await this.audit(wo.id, 'presupuesto', `Presupuesto automático: ${line.concept} (${this.eur(line.price)} sin IVA)`, SISTEMA);
    return true;
  }

  // Igual exacto primero; si no, el nombre del catálogo más largo que aparece dentro del trabajo.
  private async matchService(works: Array<string | null | undefined>) {
    const targets = works.map(normWork).filter(Boolean);
    if (targets.length === 0) return null;
    const res = await this.db.query(
      `SELECT p.id, p.name, p.price, x.n AS buscar FROM products p
       CROSS JOIN LATERAL (SELECT p.name AS n UNION SELECT a.alias FROM product_aliases a WHERE a.product_id = p.id) x
       WHERE p.kind = 'servicio' ORDER BY LENGTH(x.n) DESC, p.id ASC`,
    );
    const catalog = res.rows.map((p) => ({ ...p, n: normWork(p.buscar) })).filter((p) => p.n);
    for (const t of targets) {
      const exact = catalog.find((p) => p.n === t);
      if (exact) return exact;
    }
    for (const t of targets) {
      const inside = catalog.find((p) => ` ${t} `.includes(` ${p.n} `));
      if (inside) return inside;
    }
    return null;
  }

  private async autoBudgetsTodayTomorrow() {
    const res = await this.db.query(
      `SELECT wo.id, wo.status, wo.title,
              (SELECT a.work_type FROM appointments a WHERE a.work_order_id = wo.id ORDER BY a.id DESC LIMIT 1) AS work_type
       FROM work_orders wo
       WHERE wo.status = ANY($1::text[])
         AND NOT EXISTS (SELECT 1 FROM work_order_budgets b WHERE b.work_order_id = wo.id)
         AND (COALESCE((SELECT a.start_at FROM appointments a WHERE a.work_order_id = wo.id ORDER BY a.id DESC LIMIT 1), wo.scheduled_start)
               AT TIME ZONE 'Europe/Madrid')::date
             BETWEEN (NOW() AT TIME ZONE 'Europe/Madrid')::date AND (NOW() AT TIME ZONE 'Europe/Madrid')::date + 1`,
      [[...CITADO, ...EN_TALLER]],
    );
    let made = 0;
    for (const wo of res.rows) if (await this.autoBudget({ ...wo, id: Number(wo.id) })) made += 1;
    return made;
  }

  // Vehículos sin próxima revisión: se calcula desde su última revisión de tacógrafo entregada (+2 años).
  async backfillTachoRevisions() {
    const res = await this.db.query(`
      UPDATE vehicles v
      SET next_tacho_revision = ((last.done_at AT TIME ZONE 'Europe/Madrid')::date + INTERVAL '2 years')::date,
          tacho_reminder_done_for = NULL
      FROM (
        SELECT v2.id AS vehicle_id, MAX(COALESCE(a.start_at, wo.scheduled_start, wo.updated_at)) AS done_at
        FROM vehicles v2
        JOIN work_orders wo
          ON wo.vehicle_id = v2.id
          OR regexp_replace(UPPER(wo.plate), '[^A-Z0-9]', '', 'g') = regexp_replace(UPPER(v2.plate), '[^A-Z0-9]', '', 'g')
        LEFT JOIN LATERAL (
          SELECT ap.start_at, ap.work_type FROM appointments ap WHERE ap.work_order_id = wo.id ORDER BY ap.id DESC LIMIT 1
        ) a ON TRUE
        WHERE v2.next_tacho_revision IS NULL
          AND v2.plate !~* '${PLACEHOLDER_PLATE_SQL}'
          AND wo.status IN ('ENTREGADO', 'FACTURADO', 'CERRADO')
          AND (wo.title ~* 'tac[oóÓ]grafo' OR a.work_type ~* 'tac[oóÓ]grafo')
        GROUP BY v2.id
      ) last
      WHERE v.id = last.vehicle_id AND v.next_tacho_revision IS NULL
      RETURNING v.id
    `);
    return res.rowCount ?? res.rows.length;
  }

  // ── Por facturar: entregados que aún no se han facturado ─

  async porFacturar(actor: Actor) {
    this.require(actor, OFFICE_ROLES, 'Solo oficina ve lo que falta por facturar');
    const res = await this.db.query(`
      SELECT wo.id, wo.plate, wo.updated_at, c.name AS client_name,
             COALESCE(
               (SELECT MAX(e.created_at) FROM audit_events e
                WHERE e.work_order_id = wo.id AND e.after_json->>'status' = 'ENTREGADO'),
               (SELECT MAX(s.created_at) FROM work_order_signatures s
                WHERE s.work_order_id = wo.id AND s.moment = 'ENTREGA'),
               wo.updated_at
             ) AS delivered_at,
             COALESCE((SELECT SUM((l->>'qty')::numeric * (l->>'price')::numeric)
                       FROM work_order_budgets b, jsonb_array_elements(b.lines_json) l
                       WHERE b.work_order_id = wo.id), 0) AS budget,
             COALESCE((SELECT SUM(x.amount) FROM work_order_extra_works x
                       WHERE x.work_order_id = wo.id AND x.status = 'AUTORIZADO'), 0) AS extras
      FROM work_orders wo
      LEFT JOIN clients c ON c.id = wo.client_id
      WHERE wo.status = 'ENTREGADO'
        AND EXISTS (SELECT 1 FROM work_order_signatures s WHERE s.work_order_id = wo.id AND s.moment = 'ENTREGA')
      ORDER BY delivered_at ASC, wo.id ASC
    `);
    return res.rows.map((r) => {
      const v = conIva(Number(r.budget) + Number(r.extras));
      return {
        id: String(r.id),
        plate: isPlaceholderPlate(r.plate) ? 'Sin matrícula' : r.plate,
        clientName: isPlaceholderClient(r.client_name) ? null : (r.client_name ?? null),
        deliveredAt: r.delivered_at,
        base: v.base,
        iva: v.iva,
        total: v.total,
      };
    });
  }

  async marcarFacturado(id: string, actor: Actor) {
    this.require(actor, [ADMIN, OFICINA], 'Solo administración u oficina marcan como facturado');
    const wo = await this.workOrder(id);
    if (wo.status === 'FACTURADO') return { invoiced: true };
    if (wo.status !== 'ENTREGADO') throw new BadRequestException('Solo se factura un trabajo ya entregado');
    await this.setStatus(wo, 'FACTURADO', actor, 'Facturado');
    return { invoiced: true };
  }

  // Los vehículos que llegan desde Google Calendar se guardan sin cliente: se enlazan con el de su última orden.
  private async linkVehiclesToClients() {
    await this.db.query(`
      UPDATE vehicles v SET client_id = last.client_id
      FROM (
        SELECT DISTINCT ON (wo.vehicle_id) wo.vehicle_id, wo.client_id
        FROM work_orders wo JOIN clients c ON c.id = wo.client_id
        WHERE wo.vehicle_id IS NOT NULL AND lower(c.name) <> 'cliente google'
        ORDER BY wo.vehicle_id, wo.created_at DESC
      ) last
      WHERE v.id = last.vehicle_id AND v.client_id IS NULL AND v.plate !~* '${PLACEHOLDER_PLATE_SQL}'
    `);
  }

  // Una vez al día (de 9 a 20 h) deja un aviso push si hay revisiones de tacógrafo por avisar.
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
    await this.avisos.notify({
      tipo: 'TACOGRAFO',
      roles: OFICINA_AVISOS,
      title: 'Revisión de tacógrafo',
      body: `${pending.length} vehículo${pending.length > 1 ? 's' : ''} con revisión en el próximo mes. Avisa al cliente.`,
      url: '/inicio',
    });
  }

  // Al terminar: baja el stock de las piezas del catálogo usadas (presupuesto + extras aceptados). Solo una vez.
  private async discountStock(woId: number, actor: Actor) {
    const done = await this.db.query('SELECT stock_discounted_at FROM work_orders WHERE id = $1', [woId]);
    if (done.rows[0]?.stock_discounted_at) return;
    const budget = await this.db.query('SELECT lines_json FROM work_order_budgets WHERE work_order_id = $1', [woId]);
    const extras = await this.db.query(
      `SELECT product_id, qty FROM work_order_extra_works WHERE work_order_id = $1 AND status = 'AUTORIZADO' AND product_id IS NOT NULL`,
      [woId],
    );
    const used = new Map<string, number>();
    for (const l of (budget.rows[0]?.lines_json ?? []) as BudgetLine[]) {
      if (l.productId) used.set(l.productId, (used.get(l.productId) ?? 0) + Number(l.qty || 0));
    }
    for (const e of extras.rows) used.set(e.product_id, (used.get(e.product_id) ?? 0) + Number(e.qty || 0));

    for (const [productId, qty] of used) {
      const q = Math.round(qty);
      if (q <= 0) continue;
      const p = await this.db.query(
        `UPDATE products SET stock = stock - $2, updated_at = NOW()
         WHERE id = $1 AND COALESCE(kind, 'pieza') = 'pieza' RETURNING name`,
        [productId, q],
      );
      if (!p.rows[0]) continue;
      await this.db.query(
        `INSERT INTO stock_moves (product_id, qty, reason, label, work_order_id, actor_role, actor_name, origin)
         VALUES ($1, $2, 'consumo', $3, $4, $5, $6, 'web')`,
        [productId, -q, `OT #${woId}`, woId, actor.roles[0] ?? null, actor.name],
      );
      await this.audit(woId, 'material', `Pieza usada: ${q} × ${p.rows[0].name}`, actor);
    }
    await this.db.query('UPDATE work_orders SET stock_discounted_at = NOW() WHERE id = $1', [woId]);
  }

  // ── Ayudas ─────────────────────────────────────────────

  private step(status: string): 'citado' | 'en_taller' | 'listo' | 'entregado' {
    if (CITADO.includes(status)) return 'citado';
    if (EN_TALLER.includes(status)) return 'en_taller';
    if (LISTO.includes(status)) return 'listo';
    return 'entregado';
  }

  private isDelivered(status: string) {
    return ['ENTREGADO', 'FACTURADO', 'CERRADO'].includes(status);
  }

  private isTacho(wo: { title?: string | null; work_type?: string | null }) {
    return /tac[oó]grafo/i.test(`${wo.title ?? ''} ${wo.work_type ?? ''}`);
  }

  private async setStatus(wo: { id: number; status: string }, to: string, actor: Actor, reason: string) {
    if (wo.status === to) return;
    await this.db.query('UPDATE work_orders SET status = $2, archived_at = NULL, updated_at = NOW() WHERE id = $1', [wo.id, to]);
    await this.audit(wo.id, 'estado', reason, actor, { status: wo.status }, { status: to });
    wo.status = to;
  }

  private async workOrder(id: string) {
    const n = this.num(id);
    const res = await this.db.query(
      `SELECT wo.id, wo.status, wo.plate, wo.title, wo.vehicle_id, wo.assigned_to_user_id, wo.stock_discounted_at,
              c.name AS client_name,
              (SELECT a.work_type FROM appointments a WHERE a.work_order_id = wo.id ORDER BY a.id DESC LIMIT 1) AS work_type
       FROM work_orders wo LEFT JOIN clients c ON c.id = wo.client_id WHERE wo.id = $1`,
      [n],
    );
    if (!res.rows[0]) throw new NotFoundException(`OT #${n} no encontrada`);
    return { ...res.rows[0], id: n };
  }

  private matricula(wo: { plate?: string | null; client_name?: string | null; title?: string | null }) {
    if (wo.plate && !isPlaceholderPlate(wo.plate)) return wo.plate;
    if (wo.client_name && !isPlaceholderClient(wo.client_name)) return wo.client_name;
    return 'sin matrícula';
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

  private eur(n: number) {
    return `${n.toFixed(2).replace('.', ',')} €`;
  }

  private lines(value: unknown): BudgetLine[] {
    if (!Array.isArray(value)) throw new BadRequestException('Líneas de presupuesto no válidas');
    return value
      .slice(0, 200)
      .filter((l: Partial<BudgetLine>) => typeof l?.concept === 'string' && l.concept.trim())
      .map((l: Partial<BudgetLine>, i) => {
        const qty = Number(l.qty);
        const price = Number(l.price);
        if (!Number.isFinite(qty) || !Number.isFinite(price) || qty <= 0 || price < 0) {
          throw new BadRequestException(`Revisa la línea ${i + 1} del presupuesto`);
        }
        return {
          id: typeof l.id === 'string' && l.id ? l.id : `${Date.now()}-${i}`,
          concept: String(l.concept).trim().slice(0, 300),
          qty,
          price: Math.round(price * 100) / 100,
          productId: typeof l.productId === 'string' && l.productId ? l.productId : null,
        };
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
