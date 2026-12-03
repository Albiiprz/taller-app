import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { isPlaceholderClient, isPlaceholderPlate } from '../datos/datos.helpers';

export type Actor = { roles: string[]; name: string | null };
export type Estado = 'PENDIENTE' | 'ACEPTADO' | 'NO_ACEPTADO';

const OFICINA = ['Administración', 'Oficina', 'Jefe de Taller', 'Contabilidad'];
const VIAS = ['Firma', 'Teléfono', 'WhatsApp', 'Email'];
const DIAS = 30; // lo que vale un presupuesto
const MAX_FIRMA = 3_000_000;
// Antes de empezar: citado o con el vehículo recién dejado. Después, el papel es la orden.
const ANTES = ['PROGRAMADA', 'PRE_ENTRADA', 'RECEPCION', 'DIAGNOSTICO', 'PRESUPUESTO_ENVIADO'];

type Fila = {
  id: number;
  status: string;
  plate: string | null;
  client_name: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  province: string | null;
  nif: string | null;
  phone: string | null;
  mobile: string | null;
  model: string | null;
  vin: string | null;
  trabajo: string | null;
  entrega: string | null;
  cita: string | null;
  empezado: boolean;
  importada: boolean;
  orden: string;
  importe_orden: string | null;
  lineas: Array<{ qty: number; price: number }>;
  presupuesto_estado: string | null;
  numero: string | null;
  issued_at: string | null;
  valid_until: string | null;
  estado: Estado | null;
  decided_by: string | null;
  decided_via: string | null;
  decided_at: string | null;
  motivo: string | null;
  signature: string | null;
};

/** Hoja de presupuesto: un papel con número para el cliente ANTES de hacer el trabajo. Aceptado, sigue como orden. */
@Injectable()
export class PresupuestoService implements OnModuleInit {
  constructor(private readonly db: DatabaseService) {}

  async onModuleInit() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS work_order_quotes (
        work_order_id BIGINT PRIMARY KEY REFERENCES work_orders(id) ON DELETE CASCADE,
        year INT NOT NULL,
        seq INT NOT NULL,
        issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        valid_until DATE NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (status IN ('PENDIENTE', 'ACEPTADO', 'NO_ACEPTADO')),
        decided_by TEXT,
        decided_via TEXT,
        decided_at TIMESTAMPTZ,
        reason TEXT,
        signature TEXT,
        created_by TEXT,
        UNIQUE (year, seq)
      );
    `);
  }

  private oficina(a: Actor) {
    if (!a.roles.some((r) => OFICINA.includes(r)))
      throw new ForbiddenException('Solo la oficina puede hacer esto');
  }

  private async fila(id: string): Promise<Fila> {
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0)
      throw new BadRequestException('Orden no válida');
    const r = await this.db.query<Fila>(
      `SELECT w.id, w.status, w.plate, w.title,
              c.name AS client_name, c.address, c.postal_code, c.city, c.province, COALESCE(NULLIF(c.tax_id, ''), to_jsonb(c)->>'nif') AS nif, c.phone, c.mobile,
              v.model, v.vin,
              COALESCE(NULLIF(a.work_type, ''), w.title) AS trabajo, a.end_at AS entrega, a.id AS cita,
              (w.stock_discounted_at IS NOT NULL OR EXISTS (SELECT 1 FROM work_order_time_sessions t WHERE t.work_order_id = w.id)) AS empezado,
              EXISTS (SELECT 1 FROM work_order_documents d WHERE d.work_order_id = w.id) AS importada,
              COALESCE((SELECT NULLIF(d.data->>'numero', '') FROM work_order_documents d WHERE d.work_order_id = w.id), w.id::text) AS orden,
              (SELECT d.data->'totales'->>'base' FROM work_order_documents d WHERE d.work_order_id = w.id) AS importe_orden,
              COALESCE(b.lines_json, '[]'::jsonb) AS lineas, b.status AS presupuesto_estado,
              'P' || RIGHT(q.year::text, 2) || '-' || LPAD(q.seq::text, 4, '0') AS numero,
              q.issued_at, q.valid_until::text AS valid_until, q.status AS estado,
              COALESCE(q.decided_by, b.authorized_by) AS decided_by, COALESCE(q.decided_via, b.authorized_via) AS decided_via,
              COALESCE(q.decided_at, b.authorized_at) AS decided_at, q.reason AS motivo, q.signature
       FROM work_orders w
       LEFT JOIN clients c ON c.id = w.client_id
       LEFT JOIN vehicles v ON v.id = w.vehicle_id
       LEFT JOIN LATERAL (SELECT id, work_type, end_at FROM appointments x WHERE x.work_order_id = w.id ORDER BY x.id DESC LIMIT 1) a ON TRUE
       LEFT JOIN work_order_budgets b ON b.work_order_id = w.id
       LEFT JOIN work_order_quotes q ON q.work_order_id = w.id
       WHERE w.id = $1`,
      [n],
    );
    if (!r.rows[0]) throw new NotFoundException('Orden no encontrada');
    return r.rows[0];
  }

  /** Por qué ya no se puede hacer presupuesto ('' = sí se puede). */
  private cerrado(f: Fila): string {
    if (f.importada) return 'Esta orden ya tiene la orden de reparación del programa.';
    if (f.empezado || !ANTES.includes(f.status))
      return 'El trabajo ya ha empezado: el papel para el cliente es la orden.';
    return '';
  }

  /** Lo que suma la orden importada (sin IVA), si no es lo mismo que los conceptos de la app. */
  private distinto(f: Fila): number | null {
    const base = f.importe_orden === null ? NaN : Number(f.importe_orden);
    if (!f.importada || !Number.isFinite(base)) return null;
    const suma = f.lineas.reduce((s, l) => s + Number(l.qty) * Number(l.price), 0);
    return Math.abs(base - suma) > 0.05 ? base : null;
  }

  private abierto(f: Fila) {
    const motivo = this.cerrado(f);
    if (motivo) throw new BadRequestException(motivo);
  }

  /** Para mandarlo: que exista y que todavía se pueda. Devuelve su número. */
  async paraEnviar(id: string): Promise<string> {
    const f = await this.fila(id);
    this.abierto(f);
    if (!f.numero) throw new BadRequestException('Abre antes la hoja de presupuesto');
    if (f.lineas.length === 0)
      throw new BadRequestException('El presupuesto no tiene conceptos');
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    if (f.presupuesto_estado !== 'APROBADO' && (f.estado === 'NO_ACEPTADO' || (f.valid_until ?? '') < hoy))
      throw new BadRequestException('Ofrécelo otra vez antes de mandarlo');
    return f.numero;
  }

  async ver(id: string, a: Actor) {
    this.oficina(a);
    const f = await this.fila(id);
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    const aceptado = f.presupuesto_estado === 'APROBADO';
    // La entrada firmada ya acepta el presupuesto: la hoja lo dice igual.
    const estado: Estado = aceptado ? 'ACEPTADO' : (f.estado ?? 'PENDIENTE');
    return {
      cerrado: this.cerrado(f),
      orden: f.orden,
      // Para decirlo en la copia: no vale como presupuesto de algo por hacer
      hecho: !ANTES.includes(f.status),
      // La orden importada suma otra cosa: hay que decirlo (o revisarla, si ya está hecha)
      importeOrden: this.distinto(f),
      numero: f.numero,
      fecha: f.issued_at,
      valido: f.valid_until,
      caducado: estado === 'PENDIENTE' && !!f.valid_until && f.valid_until < hoy,
      estado,
      decididoPor: f.decided_by,
      decididoVia: f.decided_via,
      decididoEl: f.decided_at,
      motivo: f.motivo,
      firma: f.signature,
      cita: f.cita ? String(f.cita) : null,
      trabajo: f.trabajo ?? '',
      entrega: f.entrega,
      cliente: {
        nombre: isPlaceholderClient(f.client_name) ? '' : (f.client_name ?? ''),
        direccion: f.address ?? '',
        poblacion: [f.postal_code, f.city].filter(Boolean).join(' ') + (f.province ? ` (${f.province})` : ''),
        nif: f.nif ?? '',
        telefono: f.mobile || f.phone || '',
      },
      vehiculo: {
        matricula: isPlaceholderPlate(f.plate) ? '' : (f.plate ?? ''),
        modelo: f.model ?? '',
        bastidor: f.vin ?? '',
      },
    };
  }

  /** Le da número la primera vez; después solo renueva la fecha si caducó o si el cliente lo había rechazado. */
  async crear(id: string, a: Actor) {
    this.oficina(a);
    const f = await this.fila(id);
    this.abierto(f);
    if (f.lineas.length === 0)
      throw new BadRequestException('Añade antes los conceptos del presupuesto');
    if (f.presupuesto_estado === 'APROBADO' && f.numero) return this.ver(id, a);
    const hasta = `((NOW() AT TIME ZONE 'Europe/Madrid')::date + ${DIAS})`;
    if (f.numero) {
      const r = await this.db.query(
        `UPDATE work_order_quotes SET issued_at = NOW(), valid_until = ${hasta}, status = 'PENDIENTE',
           decided_by = NULL, decided_via = NULL, decided_at = NULL, reason = NULL, signature = NULL
         WHERE work_order_id = $1 AND (status = 'NO_ACEPTADO' OR (status = 'PENDIENTE' AND valid_until < (NOW() AT TIME ZONE 'Europe/Madrid')::date))
         RETURNING 1`,
        [f.id],
      );
      if (r.rows[0]) await this.auditar(f.id, `Presupuesto ${f.numero} ofrecido otra vez`, a);
      return this.ver(id, a);
    }
    // Si otro se lleva el mismo número a la vez, la base de datos no lo deja repetir y se coge el siguiente.
    for (let i = 0; i < 20; i++) {
      const r = await this.db.query(
        `WITH y AS (SELECT EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Europe/Madrid')::int AS y)
         INSERT INTO work_order_quotes (work_order_id, year, seq, valid_until, created_by)
         SELECT $1, y.y, COALESCE((SELECT MAX(q.seq) FROM work_order_quotes q WHERE q.year = y.y), 0) + 1, ${hasta}, $2 FROM y
         ON CONFLICT DO NOTHING RETURNING 1`,
        [f.id, a.name],
      );
      const { numero } = await this.fila(id);
      if (!numero) continue;
      if (r.rows[0]) await this.auditar(f.id, `Presupuesto ${numero} hecho`, a);
      return this.ver(id, a);
    }
    throw new BadRequestException('No se ha podido dar número. Vuelve a probar.');
  }

  async decidir(
    id: string,
    b: { acepta?: boolean; via?: string; nombre?: string; motivo?: string; firma?: string; total?: number },
    a: Actor,
  ) {
    this.oficina(a);
    const f = await this.fila(id);
    this.abierto(f);
    if (!f.numero) throw new BadRequestException('Abre antes la hoja de presupuesto');
    if (f.presupuesto_estado === 'APROBADO')
      throw new BadRequestException('El cliente ya aceptó este presupuesto');
    if (f.lineas.length === 0)
      throw new BadRequestException('El presupuesto no tiene conceptos');
    if (typeof b.via !== 'string' || !VIAS.includes(b.via))
      throw new BadRequestException('Elige cómo ha contestado el cliente');
    const texto = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
    const nombre = texto(b.nombre, 200);
    if (b.acepta !== true && b.acepta !== false)
      throw new BadRequestException('Di si lo acepta o no');
    if (b.acepta && !nombre)
      throw new BadRequestException('Escribe el nombre de quien lo acepta');
    let firma: string | null = null;
    if (b.acepta && b.via === 'Firma') {
      if (
        typeof b.firma !== 'string' ||
        b.firma.length > MAX_FIRMA ||
        !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(b.firma)
      )
        throw new BadRequestException('Falta la firma');
      firma = b.firma;
    }
    // Se acepta lo que el cliente está viendo: si la oficina ha cambiado un precio entretanto, no vale.
    const total = Math.round(f.lineas.reduce((s, l) => s + Number(l.qty) * Number(l.price), 0) * 100) / 100;
    if (b.acepta && typeof b.total === 'number' && Math.abs(b.total - total) > 0.005)
      throw new BadRequestException('El presupuesto ha cambiado. Vuelve a abrirlo antes de aceptarlo.');
    if (b.acepta) {
      const r = await this.db.query(
        `WITH q AS (
           UPDATE work_order_quotes SET status = 'ACEPTADO', decided_by = $2, decided_via = $3, decided_at = NOW(), reason = NULL, signature = $4
           WHERE work_order_id = $1 RETURNING 1)
         UPDATE work_order_budgets SET status = 'APROBADO', authorized_by = $2, authorized_via = $3, authorized_at = NOW(),
           recorded_by = $5, updated_at = NOW()
         WHERE work_order_id = $1 AND EXISTS (SELECT 1 FROM q) RETURNING 1`,
        [f.id, nombre, b.via, firma, a.name],
      );
      if (!r.rows[0]) throw new BadRequestException('No se ha podido guardar');
    } else {
      await this.db.query(
        `UPDATE work_order_quotes SET status = 'NO_ACEPTADO', decided_by = $2, decided_via = $3, decided_at = NOW(), reason = $4, signature = NULL
         WHERE work_order_id = $1`,
        [f.id, nombre || null, b.via, texto(b.motivo, 300) || null],
      );
    }
    const motivo = texto(b.motivo, 300);
    await this.auditar(
      f.id,
      b.acepta
        ? `Presupuesto ${f.numero} aceptado por ${nombre} (${b.via})`
        : `Presupuesto ${f.numero} no aceptado (${b.via})${motivo ? `: ${motivo}` : ''}`,
      a,
    );
    return this.ver(id, a);
  }

  private async auditar(woId: number, mensaje: string, a: Actor) {
    await this.db.query(
      `INSERT INTO audit_events (work_order_id, event_type, message, actor_role, actor_name, origin)
       VALUES ($1, 'presupuesto', $2, $3, $4, 'web')`,
      [woId, mensaje, a.roles[0] ?? null, a.name],
    );
  }
}
