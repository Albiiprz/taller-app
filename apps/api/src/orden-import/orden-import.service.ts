import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { findOrCreateVehicle, normalizePlate } from '../datos/datos.helpers';
import {
  CATALOGO_SQL,
  hayGenerico,
  nombreCatalogo,
  servicioGenerico,
  nuevoId,
  tipoDeLinea,
  type ProductoCatalogo,
} from './catalogo';
import { aprender, nombreLimpio, unirLinea } from './reconocer';
import { clienteDeLaOrden } from './cliente';
import { horasDeLinea, minutosDeLinea } from './tiempos';
import { parseOrden, type OrdenImportada, type TextoPdf } from './parse-orden';

// pdf-parse es CommonJS y no trae tipos: se carga su parte interna (sin el modo de prueba del index).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (
  data: Buffer,
  opts: {
    pagerender: (page: {
      getTextContent: () => Promise<{
        items: Array<{ str: string; transform: number[] }>;
      }>;
    }) => Promise<string>;
  },
) => Promise<unknown>;

export type Actor = { roles: string[]; name: string | null };
const OFICINA = ['Administración', 'Oficina', 'Jefe de Taller', 'Contabilidad'];
const MAX_PDF = 6_000_000; // ~4,5 MB de PDF en base64

/**
 * Importar la «ORDEN REPARACIÓN» del otro programa: se lee el PDF, se revisan los datos y,
 * al aplicarlos, la orden, la cita, el cliente, el vehículo y el presupuesto quedan con esos datos.
 * La hoja para el cliente se hace con ellos.
 */
@Injectable()
export class OrdenImportService implements OnModuleInit {
  constructor(private readonly db: DatabaseService) {}

  async onModuleInit() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS work_order_documents (
        work_order_id BIGINT PRIMARY KEY REFERENCES work_orders(id) ON DELETE CASCADE,
        data JSONB NOT NULL,
        original_pdf TEXT,
        imported_by TEXT,
        imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      -- La primera versión guardó CIF y código en columnas aparte: pasan a las de la ficha si están vacías.
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = current_schema() AND table_name = 'clients' AND column_name = 'nif') THEN
          UPDATE clients SET tax_id = nif WHERE COALESCE(tax_id, '') = '' AND COALESCE(nif, '') <> '';
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = current_schema() AND table_name = 'clients' AND column_name = 'external_code') THEN
          UPDATE clients c SET code = c.external_code
          WHERE COALESCE(c.code, '') = '' AND COALESCE(c.external_code, '') <> ''
            AND NOT EXISTS (SELECT 1 FROM clients o WHERE o.id <> c.id
                            AND (o.code = c.external_code OR o.external_code = c.external_code));
        END IF;
      END $$;
      -- Tiempo de mano de obra: el fijo que se ponga en el inventario y el de cada orden importada.
      ALTER TABLE products ADD COLUMN IF NOT EXISTS labor_minutes INTEGER;
      CREATE TABLE IF NOT EXISTS service_labor_times (
        work_order_id BIGINT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        line_no INTEGER NOT NULL,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        minutes INTEGER NOT NULL CHECK (minutes > 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (work_order_id, line_no)
      );
      CREATE INDEX IF NOT EXISTS idx_service_labor_times_product ON service_labor_times(product_id);
    `);
    await this.tiemposDeOrdenesAnteriores();
  }

  /** Las órdenes importadas antes de guardar tiempos: se sacan de sus líneas y de su presupuesto. */
  private async tiemposDeOrdenesAnteriores() {
    const res = await this.db.query<{
      work_order_id: string;
      data: OrdenImportada;
      lines_json: Array<{ id: string; productId?: string | null }> | null;
    }>(
      `SELECT d.work_order_id, d.data, b.lines_json
       FROM work_order_documents d JOIN work_order_budgets b ON b.work_order_id = d.work_order_id
       WHERE NOT EXISTS (SELECT 1 FROM service_labor_times t WHERE t.work_order_id = d.work_order_id)`,
    );
    for (const r of res.rows) {
      const lineas = Array.isArray(r.data?.lineas) ? r.data.lineas : [];
      const ids = lineas.map(
        (_, i) =>
          (r.lines_json ?? []).find((l) => l.id === `imp-${i + 1}`)
            ?.productId ?? null,
      );
      await this.guardarTiempos(Number(r.work_order_id), lineas, ids);
    }
  }

  private async guardarTiempos(
    woId: number,
    lineas: OrdenImportada['lineas'],
    productIds: Array<string | null>,
  ) {
    await this.db.query(
      'DELETE FROM service_labor_times WHERE work_order_id = $1',
      [woId],
    );
    for (const [i, l] of lineas.entries()) {
      const min = minutosDeLinea(l);
      if (!min || !productIds[i]) continue;
      await this.db.query(
        `INSERT INTO service_labor_times (work_order_id, line_no, product_id, minutes)
         SELECT $1, $2, id, $4 FROM products WHERE id = $3 AND kind = 'servicio'`,
        [woId, i + 1, productIds[i], min],
      );
    }
  }

  private require(actor: Actor) {
    if (!actor.roles.some((r) => OFICINA.includes(r)))
      throw new ForbiddenException('Solo la oficina puede importar la orden');
  }

  private async workOrderId(id: string) {
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0)
      throw new BadRequestException('Orden no válida');
    const res = await this.db.query<{ id: number }>(
      'SELECT id FROM work_orders WHERE id = $1',
      [n],
    );
    if (!res.rows[0]) throw new NotFoundException('Orden no encontrada');
    return Number(res.rows[0].id);
  }

  /** Lee el PDF y devuelve los datos para revisarlos (no cambia nada). */
  async leer(id: string, pdfDataUrl: string | undefined, actor: Actor) {
    this.require(actor);
    await this.workOrderId(id);
    const m = /^data:application\/pdf;base64,(.+)$/s.exec(
      String(pdfDataUrl ?? ''),
    );
    if (!m)
      throw new BadRequestException('Elige el PDF de la orden de reparación');
    if (m[1].length > MAX_PDF)
      throw new BadRequestException('El PDF es demasiado grande');
    const items: TextoPdf[] = [];
    try {
      await pdfParse(Buffer.from(m[1], 'base64'), {
        pagerender: (page) =>
          page.getTextContent().then((tc) => {
            if (items.length === 0)
              for (const it of tc.items)
                items.push({
                  s: it.str,
                  x: it.transform[4],
                  y: it.transform[5],
                });
            return '';
          }),
      });
    } catch {
      throw new BadRequestException('No se pudo leer el PDF');
    }
    if (!items.length)
      throw new BadRequestException(
        'Este PDF no tiene texto (¿es una foto escaneada?). Usa el PDF que genera el programa.',
      );
    const datos = parseOrden(items);
    if (
      !datos.vehiculo.matricula &&
      !datos.cliente.nombre &&
      datos.lineas.length === 0
    ) {
      throw new BadRequestException(
        'Este PDF no parece una orden de reparación del programa del taller',
      );
    }
    // Propuesta: con qué servicio o recambio del inventario se une cada línea (se puede cambiar al revisar)
    const catalogo = await this.catalogo();
    for (const l of datos.lineas) {
      const m = unirLinea(catalogo, l, tipoDeLinea(l.seccion));
      l.catalogo = m
        ? { id: m.id, nombre: m.name, nuevo: false }
        : { id: null, nuevo: true };
    }
    for (const l of datos.lineas)
      if (tipoDeLinea(l.seccion) === 'servicio') l.horas = horasDeLinea(l);
    return datos;
  }

  private async catalogo() {
    const res = await this.db.query<ProductoCatalogo>(CATALOGO_SQL);
    return res.rows;
  }

  /**
   * Guarda los servicios y recambios de la orden en el inventario sin duplicar:
   * si ya existe (mismo código o nombre parecido) se une; si no, se crea con el precio de la orden.
   * Nunca cambia un precio que MALU ya tenga puesto. Devuelve el id del inventario de cada línea.
   */
  private async guardarEnInventario(lineas: OrdenImportada['lineas']) {
    const catalogo = await this.catalogo();
    const ids = new Set<string>(
      catalogo.map((p) => String(p.id).toUpperCase()),
    );
    const out: Array<string | null> = [];
    for (const l of lineas) {
      const kind = tipoDeLinea(l.seccion);
      const qty = Number(l.unidades) > 0 ? Number(l.unidades) : 1;
      const unit =
        Math.round(
          ((Number(l.importe) || Number(l.precio) * qty) / qty) * 100,
        ) / 100;
      const elegido = l.catalogo?.id
        ? catalogo.find((p) => p.id === l.catalogo?.id)
        : undefined;
      const match = elegido
        ? { id: elegido.id }
        : l.catalogo?.nuevo
          ? null
          : unirLinea(catalogo, l, kind);
      if (match) {
        if (unit > 0)
          await this.db.query(
            'UPDATE products SET price = $2, updated_at = NOW() WHERE id = $1 AND (price IS NULL OR price = 0)',
            [match.id, unit],
          );
        // La próxima vez que venga con este nombre, ya se sabe cuál es
        if (elegido && !servicioGenerico(l.descripcion))
          await aprender(this.db, match.id, l.descripcion ?? '');
        out.push(match.id);
        continue;
      }
      // Genérico: se crea con su nombre corto; si ya existe y se dijo «No es el mismo», con su texto entero.
      const generico =
        kind === 'servicio' ? servicioGenerico(l.descripcion) : null;
      const nombre =
        generico && !hayGenerico(catalogo, kind, generico)
          ? generico
          : kind === 'pieza'
            ? nombreLimpio(l.descripcion || l.codigo || '', l.codigo)
            : nombreCatalogo(l.descripcion || l.codigo || '');
      if (!nombre) {
        out.push(null);
        continue;
      }
      const id = nuevoId(ids, kind, l.codigo, nombre);
      await this.db.query(
        `INSERT INTO products (id, name, description, stock, min_stock, unit, location, price, kind, updated_at)
         VALUES ($1, $2, $3, 0, 0, $4, '', $5, $6, NOW()) ON CONFLICT (id) DO NOTHING`,
        [
          id,
          nombre,
          kind === 'pieza' && l.codigo && l.codigo.trim().toUpperCase() !== id
            ? `Ref. ${l.codigo.trim()}`
            : '',
          'ud',
          unit > 0 ? unit : null,
          kind,
        ],
      );
      if (kind === 'pieza') await aprender(this.db, id, l.descripcion ?? '');
      catalogo.push({ id, name: nombre, kind, barcode: null, price: unit });
      out.push(id);
    }
    return out;
  }

  /** Aplica los datos revisados a la orden, la cita, el cliente, el vehículo y el presupuesto. */
  async aplicar(
    id: string,
    body: { datos?: OrdenImportada; pdf?: string },
    actor: Actor,
  ) {
    this.require(actor);
    const woId = await this.workOrderId(id);
    const d = body.datos;
    if (!d || typeof d !== 'object' || !Array.isArray(d.lineas))
      throw new BadRequestException('Faltan los datos de la orden');
    const c = d.cliente ?? {};
    const v = d.vehiculo ?? {};
    const telefono = (d.telefono ?? '').trim();

    // Cliente
    const clientId = await clienteDeLaOrden(this.db, c, telefono);

    // Vehículo
    const plate = normalizePlate(v.matricula ?? '');
    const vehicle = plate
      ? await findOrCreateVehicle(this.db, plate, clientId)
      : null;
    if (vehicle) {
      const model = [v.marca, v.modelo]
        .map((x) => (x ?? '').trim())
        .filter(Boolean)
        .join(' ');
      await this.db.query(
        `UPDATE vehicles SET vin = COALESCE(NULLIF($2, ''), vin), model = COALESCE(NULLIF($3, ''), model),
                client_id = COALESCE($4, client_id) WHERE id = $1`,
        [vehicle.id, (v.bastidor ?? '').trim(), model, clientId],
      );
    }

    // Orden y cita
    const trabajos = d.lineas
      .filter((l) => /mano/i.test(l.seccion))
      .map((l) => l.descripcion)
      .filter(Boolean);
    const titulo = (
      trabajos.join(' · ') ||
      d.lineas[0]?.descripcion ||
      ''
    ).slice(0, 200);
    await this.db.query(
      `UPDATE work_orders SET
         plate = COALESCE(NULLIF($2, ''), plate),
         client_id = COALESCE($3, client_id),
         vehicle_id = COALESCE($4, vehicle_id),
         title = COALESCE(NULLIF($5, ''), title),
         updated_at = NOW()
       WHERE id = $1`,
      [woId, plate, clientId, vehicle?.id ?? null, titulo],
    );
    await this.db.query(
      `UPDATE appointments SET
         client_id = COALESCE($2, client_id),
         vehicle_id = COALESCE($3, vehicle_id),
         work_type = COALESCE(NULLIF($4, ''), work_type)
       WHERE work_order_id = $1`,
      [woId, clientId, vehicle?.id ?? null, titulo],
    );

    // Presupuesto = líneas de la orden (precio neto por unidad, sin IVA), enlazadas al inventario
    const enInventario = await this.guardarEnInventario(d.lineas);
    await this.guardarTiempos(woId, d.lineas, enInventario);
    const lines = d.lineas.map((l, i) => {
      const qty = Number(l.unidades) > 0 ? Number(l.unidades) : 1;
      const total = Number.isFinite(Number(l.importe))
        ? Number(l.importe)
        : Number(l.precio) * qty;
      return {
        id: `imp-${i + 1}`,
        concept: l.descripcion || l.codigo || 'Línea',
        qty,
        price: Math.round((total / qty) * 100) / 100,
        productId: enInventario[i],
      };
    });
    await this.db.query(
      `INSERT INTO work_order_budgets (work_order_id, status, lines_json, updated_at)
       VALUES ($1, 'BORRADOR', $2::jsonb, NOW())
       ON CONFLICT (work_order_id) DO UPDATE SET lines_json = EXCLUDED.lines_json, updated_at = NOW()`,
      [woId, JSON.stringify(lines)],
    );

    // Documento importado (para la hoja) y el PDF original
    const pdf =
      typeof body.pdf === 'string' &&
      body.pdf.startsWith('data:application/pdf;base64,') &&
      body.pdf.length <= MAX_PDF
        ? body.pdf
        : null;
    await this.db.query(
      `INSERT INTO work_order_documents (work_order_id, data, original_pdf, imported_by, imported_at)
       VALUES ($1, $2::jsonb, $3, $4, NOW())
       ON CONFLICT (work_order_id) DO UPDATE SET data = EXCLUDED.data, original_pdf = COALESCE(EXCLUDED.original_pdf, work_order_documents.original_pdf),
         imported_by = EXCLUDED.imported_by, imported_at = NOW()`,
      [woId, JSON.stringify(d), pdf, actor.name],
    );
    await this.db.query(
      `INSERT INTO audit_events (work_order_id, event_type, message, actor_role, actor_name, origin, after_json)
       VALUES ($1, 'importar-orden', $2, $3, $4, 'web', $5::jsonb)`,
      [
        woId,
        `Orden ${d.numero ?? ''} importada del PDF (${d.lineas.length} líneas, total ${d.totales?.total ?? '—'} €)`.replace(
          '  ',
          ' ',
        ),
        actor.roles[0] ?? null,
        actor.name,
        JSON.stringify({ numero: d.numero, total: d.totales?.total }),
      ],
    );
    return this.documento(id);
  }

  /** Datos importados de la orden (o null) y datos del cliente para la hoja. */
  async documento(id: string) {
    const woId = await this.workOrderId(id);
    const res = await this.db.query<{
      data: OrdenImportada;
      imported_at: string;
      imported_by: string | null;
      has_pdf: boolean;
    }>(
      `SELECT data, imported_at, imported_by, original_pdf IS NOT NULL AS has_pdf FROM work_order_documents WHERE work_order_id = $1`,
      [woId],
    );
    const r = res.rows[0];
    return r
      ? {
          datos: r.data,
          importadaEl: r.imported_at,
          importadaPor: r.imported_by,
          tienePdf: r.has_pdf,
        }
      : null;
  }

  async pdfOriginal(id: string) {
    const woId = await this.workOrderId(id);
    const res = await this.db.query<{ original_pdf: string | null }>(
      'SELECT original_pdf FROM work_order_documents WHERE work_order_id = $1',
      [woId],
    );
    if (!res.rows[0]?.original_pdf)
      throw new NotFoundException('No hay PDF original');
    return { pdf: res.rows[0].original_pdf };
  }
}
