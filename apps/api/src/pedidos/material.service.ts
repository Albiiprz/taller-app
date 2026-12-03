import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { Hoja } from '../albaranes/ocr';
import { igualar, marcas } from '../albaranes/parse-albaran';
import { AlbaranesService } from '../albaranes/albaranes.service';
import { AvisosService } from '../avisos/avisos.service';
import { DatabaseService } from '../database/database.service';
import { nombreCatalogo } from '../orden-import/catalogo';
import { clave, parsePedido, pedidoDe, tipoHoja } from './parse-pedido';
import { pedidosPendientes, RECIBIDAS } from './pendientes';

export type ActorMaterial = { name: string | null };
export type NuevoMaterial = {
  proveedor?: string;
  cif?: string;
  numero?: string;
  otros?: string[];
  nuestra?: string;
  fecha?: string;
  entrega?: string;
  base?: number | null;
  iva?: number | null;
  total?: number | null;
  lineas?: Array<{
    referencia?: string;
    descripcion?: string;
    cantidad?: number | null;
    precio?: number | null;
    importe?: number | null;
  }>;
  fotos?: string[];
};

const TZ = 'Europe/Madrid';
const FOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAX_FOTO = 2_500_000;
const num = (v: unknown) =>
  v === null || v === undefined || v === '' || !Number.isFinite(Number(v))
    ? null
    : Number(v);
const esFecha = (v: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });

/**
 * Pedidos de material a proveedores: se registran con una foto, avisan cada día a los de Almacén
 * y dejan de estar pendientes cuando se añade su albarán.
 */
@Injectable()
export class MaterialService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly albaranes: AlbaranesService,
    private readonly avisos: AvisosService,
  ) {}

  onModuleInit() {
    if (
      (process.env.NOTIFICATION_WORKER_ENABLED ?? 'true').toLowerCase() ===
      'false'
    )
      return;
    this.timer = setInterval(
      () => void this.avisoDiario().catch(() => undefined),
      5 * 60_000,
    );
    void this.avisoDiario().catch(() => undefined);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private id(v: string) {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0)
      throw new BadRequestException('Pedido no válido');
    return n;
  }

  /** Lo leído en la foto (no guarda nada). */
  async leer(hoja: Hoja) {
    const p = parsePedido(hoja);
    const conocido = await this.albaranes.conocido(
      p.proveedor,
      hoja.palabras.map((w) => igualar(w.t)),
      marcas(hoja),
    );
    if (conocido)
      p.proveedor = {
        nombre: conocido.nombre,
        cif: conocido.cif || p.proveedor.cif,
      };
    const casado =
      tipoHoja(hoja) === 'albaran'
        ? pedidoDe(await pedidosPendientes(this.db), hoja.palabras)
        : null;
    return {
      ...p,
      lineas: p.lineas.map((l) => ({
        ...l,
        descripcion: nombreCatalogo(l.descripcion),
      })),
      esAlbaran: tipoHoja(hoja) === 'albaran',
      /** Es el albarán de un pedido pendiente. */
      albaranDe: casado && { id: casado.p.id, numero: casado.p.numero },
      repetido: await this.repetido(
        p.proveedor.nombre,
        p.proveedor.cif,
        p.numero,
      ),
    };
  }

  private async repetido(nombre: string, cif: string, numero: string) {
    if (!clave(numero)) return null;
    const res = await this.db.query<{
      id: string;
      supplier_key: string;
      supplier_name: string;
    }>(
      'SELECT id, supplier_key, supplier_name FROM supplier_orders WHERE voided_at IS NULL AND number_key = $1',
      [clave(numero)],
    );
    // Antes de saber su CIF, el proveedor va por el nombre
    const r = res.rows.find(
      (x) =>
        x.supplier_key === (clave(cif) || clave(nombre)) ||
        clave(x.supplier_name) === clave(nombre),
    );
    return r ? String(r.id) : null;
  }

  async guardar(b: NuevoMaterial, a: ActorMaterial) {
    const t = (v: unknown, max = 120) =>
      (typeof v === 'string' ? v : '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
    const proveedor = t(b.proveedor);
    const cif = clave(t(b.cif)).slice(0, 20);
    const numero = t(b.numero, 40);
    const fecha = t(b.fecha);
    const entrega = t(b.entrega);
    if (!proveedor) throw new BadRequestException('Falta el proveedor');
    if (!clave(numero))
      throw new BadRequestException('Falta el número del pedido');
    if ((fecha && !esFecha(fecha)) || (entrega && !esFecha(entrega)))
      throw new BadRequestException('Hay una fecha mal escrita');
    const lineas = (Array.isArray(b.lineas) ? b.lineas : [])
      .slice(0, 300)
      .map((l) => ({
        ref: t(l?.referencia, 80),
        desc: t(l?.descripcion, 200),
        qty: Number(l?.cantidad),
        precio: num(l?.precio),
        importe: num(l?.importe),
      }));
    if (!lineas.length)
      throw new BadRequestException('El pedido no tiene ninguna pieza');
    lineas.forEach((l, i) => {
      if (!Number.isInteger(l.qty) || l.qty <= 0 || l.qty > 100_000)
        throw new BadRequestException(
          `Línea ${i + 1}: la cantidad tiene que ser un número entero`,
        );
      if (!l.ref && !l.desc)
        throw new BadRequestException(
          `Línea ${i + 1}: pon el nombre o la referencia`,
        );
    });
    const fotos = (Array.isArray(b.fotos) ? b.fotos : []).slice(0, 6);
    if (
      fotos.some(
        (f) => typeof f !== 'string' || !FOTO.test(f) || f.length > MAX_FOTO,
      )
    )
      throw new BadRequestException('Alguna foto no es válida');
    const otros = (Array.isArray(b.otros) ? b.otros : [])
      .map((x) => t(x, 40))
      .filter((x) => clave(x).length >= 3)
      .slice(0, 5);
    if (await this.repetido(proveedor, cif, numero))
      throw new ConflictException(`El pedido ${numero} ya está guardado`);

    const id = await this.db
      .transaction(async (tx) => {
        const r = await tx.query<{ id: string }>(
          `INSERT INTO supplier_orders (supplier_name, supplier_cif, supplier_key, number, number_key, other_numbers, our_ref, order_date, due_date, base, tax, total, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
          [
            proveedor,
            cif,
            cif || clave(proveedor),
            numero,
            clave(numero),
            otros,
            t(b.nuestra, 60),
            fecha || null,
            entrega || null,
            num(b.base),
            num(b.iva),
            num(b.total),
            a.name,
          ],
        );
        const oid = r.rows[0].id;
        for (const [i, l] of lineas.entries())
          await tx.query(
            'INSERT INTO supplier_order_lines (order_id, line_no, ref, description, qty, price, amount) VALUES ($1,$2,$3,$4,$5,$6,$7)',
            [oid, i + 1, l.ref, l.desc, l.qty, l.precio, l.importe],
          );
        for (const [n, f] of fotos.entries())
          await tx.query(
            'INSERT INTO supplier_order_photos (order_id, n, data) VALUES ($1,$2,$3)',
            [oid, n + 1, f],
          );
        return String(oid);
      })
      .catch((e: { code?: string }) => {
        if (e.code === '23505')
          throw new ConflictException(`El pedido ${numero} ya está guardado`);
        throw e;
      });
    await this.avisos.notify({
      tipo: 'PEDIDO_LLEGAR',
      userIds: await this.avisos.almacen(),
      exceptName: a.name,
      title: `Pedido nuevo: ${proveedor}`,
      body: `Nº ${numero}${entrega ? `, llega el ${entrega.split('-').reverse().join('/')}` : ''}. Cuando llegue, ábrelo y pulsa «Recibido».`,
      url: `/inventario/pedidos/material/${id}`,
    });
    return this.uno(id);
  }

  private async ver(id?: number) {
    const res = await this.db.query(
      `SELECT o.*, to_char(o.order_date, 'YYYY-MM-DD') AS fecha, to_char(o.due_date, 'YYYY-MM-DD') AS entrega,
              (SELECT COUNT(*)::int FROM supplier_order_photos f WHERE f.order_id = o.id) AS fotos,
              (SELECT json_agg(json_build_object('n', l.line_no, 'referencia', l.ref, 'descripcion', l.description, 'cantidad', l.qty,
                 'precio', l.price, 'importe', l.amount, 'recibidas', ${RECIBIDAS}) ORDER BY l.line_no)
               FROM supplier_order_lines l WHERE l.order_id = o.id) AS lineas,
              (SELECT json_agg(json_build_object('id', d.id::text, 'numero', d.number, 'fecha', to_char(d.note_date, 'YYYY-MM-DD'),
                 'fotos', (SELECT COUNT(*)::int FROM delivery_note_photos p WHERE p.note_id = d.id)) ORDER BY d.id)
               FROM delivery_notes d WHERE d.voided_at IS NULL AND d.id IN (SELECT note_id FROM supplier_order_receipts r WHERE r.order_id = o.id)) AS albaranes
       FROM supplier_orders o ${id ? 'WHERE o.id = $1' : ''} ORDER BY o.due_date NULLS LAST, o.id LIMIT 3000`,
      id ? [id] : [],
    );
    const dia = hoy();
    return res.rows.map((r) => {
      const lineas = (r.lineas ?? []) as Array<{
        n: number;
        referencia: string;
        descripcion: string;
        cantidad: number;
        precio: number | null;
        importe: number | null;
        recibidas: number;
      }>;
      const completo = lineas.every((l) => l.recibidas >= l.cantidad);
      const algo = lineas.some((l) => l.recibidas > 0);
      const estado = r.voided_at
        ? 'anulado'
        : completo
          ? 'recibido'
          : r.closed_at
            ? 'cerrado'
            : algo
              ? 'parcial'
              : 'pendiente';
      return {
        id: String(r.id),
        proveedor: r.supplier_name as string,
        cif: r.supplier_cif as string,
        numero: r.number as string,
        otros: r.other_numbers as string[],
        nuestra: r.our_ref as string,
        fecha: r.fecha as string | null,
        entrega: r.entrega as string | null,
        base: num(r.base),
        iva: num(r.tax),
        total: num(r.total),
        estado: estado as
          | 'anulado'
          | 'recibido'
          | 'cerrado'
          | 'parcial'
          | 'pendiente',
        retraso:
          (estado === 'pendiente' || estado === 'parcial') &&
          !!r.entrega &&
          r.entrega < dia,
        lineas,
        albaranes: (r.albaranes ?? []) as Array<{
          id: string;
          numero: string;
          fecha: string;
          fotos: number;
        }>,
        fotos: r.fotos as number,
        guardadoPor: r.created_by as string | null,
        guardadoEl: r.created_at as string,
        cerradoPor: r.closed_by as string | null,
        anuladoPor: r.voided_by as string | null,
      };
    });
  }

  lista() {
    return this.ver();
  }

  async pendientes() {
    return (await this.ver()).filter(
      (p) => p.estado === 'pendiente' || p.estado === 'parcial',
    );
  }

  /** Para la campana: solo los de Almacén ven los pedidos por llegar. */
  async misPendientes(userId: number) {
    return (await this.avisos.almacen()).includes(userId)
      ? this.pendientes()
      : [];
  }

  async uno(id: string) {
    const [p] = await this.ver(this.id(id));
    if (!p) throw new NotFoundException('Pedido no encontrado');
    return p;
  }

  async foto(id: string, n: string) {
    const res = await this.db.query<{ data: string }>(
      'SELECT data FROM supplier_order_photos WHERE order_id = $1 AND n = $2',
      [this.id(id), Number(n) || 0],
    );
    if (!res.rows[0]) throw new NotFoundException('Esa foto no está');
    return { foto: res.rows[0].data };
  }

  private async quitarAvisos(id: number) {
    await this.db.query(
      `DELETE FROM user_notifications WHERE type = 'PEDIDO_LLEGAR' AND url = $1`,
      [`/inventario/pedidos/material/${id}`],
    );
  }

  async anular(id: string, a: ActorMaterial) {
    const p = await this.uno(id);
    if (p.albaranes.length)
      throw new BadRequestException(
        'Este pedido ya tiene un albarán. Anula antes el albarán.',
      );
    const res = await this.db.query(
      'UPDATE supplier_orders SET voided_at = NOW(), voided_by = $2 WHERE id = $1 AND voided_at IS NULL RETURNING id',
      [this.id(id), a.name],
    );
    if (!res.rows[0])
      throw new BadRequestException('Este pedido ya está anulado');
    await this.quitarAvisos(this.id(id));
    return this.uno(id);
  }

  /** Lo que falta no va a llegar (o sí, al final). */
  async cerrar(id: string, cerrado: boolean, a: ActorMaterial) {
    await this.db.query(
      `UPDATE supplier_orders SET closed_at = CASE WHEN $2 THEN NOW() END, closed_by = CASE WHEN $2 THEN $3::text END
       WHERE id = $1 AND voided_at IS NULL`,
      [this.id(id), cerrado, a.name],
    );
    if (cerrado) await this.quitarAvisos(this.id(id));
    return this.uno(id);
  }

  /** De lunes a viernes, a las 8:00, a los de Almacén: lo que tiene que llegar. */
  private async avisoDiario() {
    const now = new Date();
    const hora = Number(
      now.toLocaleString('en-GB', {
        hour: '2-digit',
        hour12: false,
        timeZone: TZ,
      }),
    );
    const desde = Number(process.env.AVISO_PEDIDOS_HORA ?? 8);
    const dow = new Date(`${hoy()}T12:00:00Z`).getUTCDay();
    if (dow === 0 || dow === 6 || hora < desde || hora >= 21) return;
    const claimed = await this.db.query(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ('aviso_pedidos_dia', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
       WHERE app_settings.value IS DISTINCT FROM EXCLUDED.value
       RETURNING key`,
      [hoy()],
    );
    if (!claimed.rows[0]) return;
    await this.avisarPendientes();
  }

  async avisarPendientes() {
    // El aviso de ayer ya no cuenta
    await this.db.query(
      `DELETE FROM user_notifications WHERE type = 'PEDIDO_LLEGAR' AND url = '/inventario/pedidos'`,
    );
    const ps = await this.pendientes();
    if (!ps.length) return;
    const tarde = ps.filter((p) => p.retraso).length;
    const uno = ps.length === 1;
    await this.avisos.notify({
      tipo: 'PEDIDO_LLEGAR',
      userIds: await this.avisos.almacen(),
      title: uno
        ? `Por llegar: ${ps[0].proveedor}`
        : `${ps.length} pedidos por llegar`,
      body: `${ps
        .slice(0, 5)
        .map((p) => (uno ? `Nº ${p.numero}` : `${p.proveedor} (${p.numero})`))
        .join(', ')}${ps.length > 5 ? '…' : ''}${
        tarde ? (uno ? ', con retraso' : `. Con retraso: ${tarde}`) : ''
      }.`,
      url: '/inventario/pedidos',
    });
  }
}
