import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import {
  findOrCreateClient,
  findOrCreateVehicle,
  normalizePlate,
} from '../datos/datos.helpers';
import {
  buscarEnCatalogo,
  nombreCatalogo,
  nuevoId,
  tipoDeLinea,
  type ProductoCatalogo,
} from './catalogo';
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
      ALTER TABLE clients ADD COLUMN IF NOT EXISTS nif TEXT;
      ALTER TABLE clients ADD COLUMN IF NOT EXISTS address TEXT;
      ALTER TABLE clients ADD COLUMN IF NOT EXISTS postal_code TEXT;
      ALTER TABLE clients ADD COLUMN IF NOT EXISTS city TEXT;
      ALTER TABLE clients ADD COLUMN IF NOT EXISTS province TEXT;
      ALTER TABLE clients ADD COLUMN IF NOT EXISTS external_code TEXT;
    `);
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
      const m = buscarEnCatalogo(catalogo, l, tipoDeLinea(l.seccion));
      l.catalogo = m
        ? { id: m.id, nombre: m.name, nuevo: false }
        : { id: null, nuevo: true };
    }
    return datos;
  }

  private async catalogo() {
    const res = await this.db.query<ProductoCatalogo>(
      'SELECT id, name, kind, barcode, price FROM products',
    );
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
          : buscarEnCatalogo(catalogo, l, kind);
      if (match) {
        if (unit > 0)
          await this.db.query(
            'UPDATE products SET price = $2, updated_at = NOW() WHERE id = $1 AND (price IS NULL OR price = 0)',
            [match.id, unit],
          );
        out.push(match.id);
        continue;
      }
      const nombre = nombreCatalogo(l.descripcion || l.codigo || '');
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
          kind === 'pieza' && l.codigo ? `Ref. ${l.codigo.trim()}` : '',
          'ud',
          unit > 0 ? unit : null,
          kind,
        ],
      );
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
    const clientId = await findOrCreateClient(this.db, {
      name: c.nombre ?? null,
      phone: telefono || null,
    });
    if (clientId) {
      await this.db.query(
        `UPDATE clients SET
           name = COALESCE(NULLIF($2, ''), name),
           phone = COALESCE(NULLIF($3, ''), phone),
           nif = COALESCE(NULLIF($4, ''), nif),
           address = COALESCE(NULLIF($5, ''), address),
           postal_code = COALESCE(NULLIF($6, ''), postal_code),
           city = COALESCE(NULLIF($7, ''), city),
           province = COALESCE(NULLIF($8, ''), province),
           external_code = COALESCE(NULLIF($9, ''), external_code)
         WHERE id = $1`,
        [
          clientId,
          c.nombre ?? '',
          telefono,
          c.nif ?? '',
          c.direccion ?? '',
          c.cp ?? '',
          c.poblacion ?? '',
          c.provincia ?? '',
          c.codigo ?? '',
        ],
      );
    }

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
