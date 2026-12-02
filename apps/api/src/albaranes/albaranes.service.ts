import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import {
  buscarEnCatalogo,
  nombreCatalogo,
  nuevoId,
  type ProductoCatalogo,
} from '../orden-import/catalogo';
import { leerFoto } from './ocr';
import { igualar, parseAlbaran } from './parse-albaran';

export type Actor = { role: string | null; name: string | null };
export type LineaNueva = {
  referencia?: string;
  descripcion?: string;
  cantidad?: number;
  precio?: number | null;
  dto?: number | null;
  importe?: number | null;
  /** Pieza del inventario a la que se suma; null = pieza nueva. */
  productId?: string | null;
  /** No va al inventario (portes, envases…): solo queda apuntada en el albarán. */
  fuera?: boolean;
};
export type NuevoAlbaran = {
  proveedor?: { nombre?: string; cif?: string };
  numero?: string;
  fecha?: string;
  base?: number | null;
  iva?: number | null;
  total?: number | null;
  lineas?: LineaNueva[];
  fotos?: string[];
};

const FOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAX_FOTO = 2_500_000;
const clave = (s: string | null | undefined) =>
  (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const num = (v: unknown) =>
  v === null || v === undefined || v === '' || !Number.isFinite(Number(v))
    ? null
    : Number(v);

/**
 * Albaranes de recambios: se lee la foto en el propio servidor, la oficina revisa y, al guardar,
 * las piezas entran en el inventario. Todo queda en el historial y se puede anular.
 */
@Injectable()
export class AlbaranesService implements OnModuleInit {
  constructor(private readonly db: DatabaseService) {}

  async onModuleInit() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS delivery_notes (
        id BIGSERIAL PRIMARY KEY,
        supplier_name TEXT NOT NULL,
        supplier_cif TEXT NOT NULL DEFAULT '',
        supplier_key TEXT NOT NULL,
        number TEXT NOT NULL,
        number_key TEXT NOT NULL,
        note_date DATE NOT NULL,
        base NUMERIC(12,2),
        tax NUMERIC(12,2),
        total NUMERIC(12,2),
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        voided_by TEXT,
        voided_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_delivery_notes_unique
        ON delivery_notes(supplier_key, number_key) WHERE voided_at IS NULL;
      CREATE TABLE IF NOT EXISTS delivery_note_lines (
        note_id BIGINT NOT NULL REFERENCES delivery_notes(id) ON DELETE CASCADE,
        line_no INTEGER NOT NULL,
        ref TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        qty INTEGER NOT NULL,
        price NUMERIC(12,4),
        discount NUMERIC(6,2),
        amount NUMERIC(12,2),
        product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
        product_created BOOLEAN NOT NULL DEFAULT FALSE,
        PRIMARY KEY (note_id, line_no)
      );
      CREATE INDEX IF NOT EXISTS idx_delivery_note_lines_product ON delivery_note_lines(product_id);
      CREATE TABLE IF NOT EXISTS delivery_note_photos (
        note_id BIGINT NOT NULL REFERENCES delivery_notes(id) ON DELETE CASCADE,
        n INTEGER NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (note_id, n)
      );
      -- Qué pieza del taller es cada referencia de cada proveedor (se aprende al guardar).
      CREATE TABLE IF NOT EXISTS supplier_refs (
        supplier_key TEXT NOT NULL,
        ref_key TEXT NOT NULL,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        PRIMARY KEY (supplier_key, ref_key)
      );
    `);
  }

  private claveProveedor(p: { nombre?: string; cif?: string } | undefined) {
    return clave(p?.cif) || clave(p?.nombre);
  }

  async leer(foto: string | undefined) {
    const m = FOTO.exec(foto ?? '');
    if (!m)
      throw new BadRequestException(
        'Haz una foto del albarán o elige una imagen',
      );
    if (foto!.length > MAX_FOTO)
      throw new BadRequestException('La foto es demasiado grande');
    let hoja: Awaited<ReturnType<typeof leerFoto>>;
    try {
      hoja = await leerFoto(Buffer.from(m[2], 'base64'));
    } catch (e) {
      console.error('albaranes: no se pudo leer la foto', e);
      throw new ServiceUnavailableException(
        'No se pudo leer la foto. Prueba con otra o rellénalo a mano.',
      );
    }
    const a = parseAlbaran(hoja);

    // Proveedor ya conocido: por su CIF o, si no se lee, por su nombre en la hoja. Se usa lo que ya está guardado.
    const conocidos = (
      await this.db.query<{ supplier_name: string; supplier_cif: string }>(
        'SELECT DISTINCT ON (supplier_key) supplier_name, supplier_cif FROM delivery_notes WHERE voided_at IS NULL ORDER BY supplier_key, id DESC',
      )
    ).rows;
    const hojaJunta = hoja.palabras.map((w) => igualar(w.t));
    const conocido = a.proveedor.cif
      ? conocidos.find((c) => clave(c.supplier_cif) === clave(a.proveedor.cif))
      : conocidos.find((c) => {
          const w = igualar(c.supplier_name.split(/[,\s]/)[0]);
          return w.length >= 5 && hojaJunta.some((h) => h.includes(w));
        });
    if (conocido)
      a.proveedor = {
        nombre: conocido.supplier_name,
        cif: conocido.supplier_cif || a.proveedor.cif,
      };
    const key = this.claveProveedor(a.proveedor);
    const catalogo = await this.catalogo();
    const refs = key
      ? (
          await this.db.query<{ ref_key: string; product_id: string }>(
            'SELECT ref_key, product_id FROM supplier_refs WHERE supplier_key = $1',
            [key],
          )
        ).rows
      : [];
    const lineas = a.lineas.map((l) => {
      const sabida =
        l.referencia && refs.find((r) => r.ref_key === clave(l.referencia));
      const p = sabida
        ? catalogo.find((c) => c.id === sabida.product_id)
        : buscarEnCatalogo(
            catalogo,
            { codigo: l.referencia, descripcion: l.descripcion },
            'pieza',
          );
      return {
        ...l,
        descripcion: nombreCatalogo(l.descripcion),
        productId: p?.id ?? null,
        productName: p?.name ?? null,
        // Portes y envases no son piezas
        fuera: /^(portes?|transporte|envio|gastos|embalaje|envase)\b/i.test(
          l.descripcion,
        ),
      };
    });
    return {
      ...a,
      lineas,
      giro: hoja.giro,
      repetido: await this.repetido(key, a.numero),
    };
  }

  private async catalogo() {
    const res = await this.db.query<ProductoCatalogo>(
      `SELECT id, name, kind, barcode, price FROM products WHERE COALESCE(kind, 'pieza') = 'pieza'`,
    );
    return res.rows;
  }

  /** El mismo albarán ya guardado (o null). */
  private async repetido(supplierKey: string, numero: string | undefined) {
    if (!supplierKey || !clave(numero)) return null;
    const res = await this.db.query<{
      id: string;
      created_at: string;
      created_by: string | null;
    }>(
      'SELECT id, created_at, created_by FROM delivery_notes WHERE supplier_key = $1 AND number_key = $2 AND voided_at IS NULL',
      [supplierKey, clave(numero)],
    );
    const r = res.rows[0];
    return r
      ? {
          id: String(r.id),
          guardadoEl: r.created_at,
          guardadoPor: r.created_by,
        }
      : null;
  }

  async guardar(body: NuevoAlbaran, actor: Actor) {
    const nombre = (body.proveedor?.nombre ?? '').trim();
    const cif = clave(body.proveedor?.cif);
    const numero = (body.numero ?? '').trim();
    const fecha = (body.fecha ?? '').trim();
    if (!nombre) throw new BadRequestException('Falta el nombre del proveedor');
    if (!clave(numero))
      throw new BadRequestException('Falta el número del albarán');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha)))
      throw new BadRequestException('Falta la fecha del albarán');
    const lineas = Array.isArray(body.lineas) ? body.lineas : [];
    if (!lineas.length)
      throw new BadRequestException('El albarán no tiene ninguna línea');
    const fotos = (Array.isArray(body.fotos) ? body.fotos : []).slice(0, 6);
    if (
      fotos.some(
        (f) => typeof f !== 'string' || !FOTO.test(f) || f.length > MAX_FOTO,
      )
    )
      throw new BadRequestException('Alguna foto no es válida');
    lineas.forEach((l, i) => {
      const q = Number(l.cantidad);
      if (!Number.isInteger(q) || q === 0 || Math.abs(q) > 100_000)
        throw new BadRequestException(
          `Línea ${i + 1}: la cantidad tiene que ser un número entero`,
        );
      if (!(l.descripcion ?? '').trim() && !(l.referencia ?? '').trim())
        throw new BadRequestException(
          `Línea ${i + 1}: pon el nombre o la referencia`,
        );
    });

    const key = this.claveProveedor({ nombre, cif });
    const rep = await this.repetido(key, numero);
    if (rep)
      throw new ConflictException(
        `El albarán ${numero} de ${nombre} ya está guardado`,
      );

    const id = await this.db
      .transaction(async (tx) => {
        const note = await tx.query<{ id: string }>(
          `INSERT INTO delivery_notes (supplier_name, supplier_cif, supplier_key, number, number_key, note_date, base, tax, total, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [
            nombre,
            cif,
            key,
            numero,
            clave(numero),
            fecha,
            num(body.base),
            num(body.iva),
            num(body.total),
            actor.name,
          ],
        );
        const noteId = note.rows[0].id;
        for (const [n, f] of fotos.entries())
          await tx.query(
            'INSERT INTO delivery_note_photos (note_id, n, data) VALUES ($1, $2, $3)',
            [noteId, n + 1, f],
          );

        const ids = new Set<string>(
          (await tx.query<{ id: string }>('SELECT id FROM products')).rows.map(
            (r) => r.id.toUpperCase(),
          ),
        );
        const creadas = new Map<string, string>(); // la misma pieza nueva en dos líneas se crea una vez
        for (const [i, l] of lineas.entries()) {
          const qty = Number(l.cantidad);
          const ref = (l.referencia ?? '').trim();
          const desc = (l.descripcion ?? '').trim();
          let productId: string | null = null;
          let creada = false;
          if (!l.fuera) {
            productId =
              l.productId || creadas.get(clave(ref) || clave(desc)) || null;
            if (!productId) {
              const nombreP = nombreCatalogo(desc) || ref;
              productId = nuevoId(ids, 'pieza', ref, nombreP);
              creada = true;
              // El precio del inventario es el de venta: el del albarán es coste y queda en el albarán.
              await tx.query(
                `INSERT INTO products (id, name, description, stock, min_stock, unit, location, price, kind, updated_at)
               VALUES ($1, $2, $3, 0, 0, 'ud', '', NULL, 'pieza', NOW())`,
                [productId, nombreP, ref ? `Ref. ${ref}` : ''],
              );
              creadas.set(clave(ref) || clave(desc), productId);
            }
            const up = await tx.query(
              `UPDATE products SET stock = stock + $2, updated_at = NOW() WHERE id = $1 AND COALESCE(kind, 'pieza') = 'pieza'`,
              [productId, qty],
            );
            if (!up.rowCount)
              throw new BadRequestException(
                `Línea ${i + 1}: esa pieza ya no está en el inventario`,
              );
            await this.movimiento(
              tx,
              productId,
              qty,
              'albaran',
              `Albarán ${numero} · ${nombre}`,
              actor,
            );
            if (clave(ref))
              await tx.query(
                `INSERT INTO supplier_refs (supplier_key, ref_key, product_id) VALUES ($1, $2, $3)
               ON CONFLICT (supplier_key, ref_key) DO UPDATE SET product_id = EXCLUDED.product_id`,
                [key, clave(ref), productId],
              );
          }
          await tx.query(
            `INSERT INTO delivery_note_lines (note_id, line_no, ref, description, qty, price, discount, amount, product_id, product_created)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              noteId,
              i + 1,
              ref,
              desc,
              qty,
              num(l.precio),
              num(l.dto),
              num(l.importe),
              productId,
              creada,
            ],
          );
        }
        return noteId;
      })
      .catch((e: { code?: string; constraint?: string }) => {
        if (e.code === '23505' && e.constraint === 'idx_delivery_notes_unique')
          throw new ConflictException(
            `El albarán ${numero} de ${nombre} ya está guardado`,
          );
        throw e;
      });
    return this.uno(String(id));
  }

  private movimiento(
    tx: { query: (t: string, v: unknown[]) => Promise<unknown> },
    productId: string,
    qty: number,
    reason: string,
    label: string,
    actor: Actor,
  ) {
    return tx.query(
      `INSERT INTO stock_moves (product_id, qty, reason, label, work_order_id, actor_role, actor_name, origin)
       VALUES ($1, $2, $3, $4, NULL, $5, $6, 'web')`,
      [productId, qty, reason, label, actor.role, actor.name],
    );
  }

  /** Deshace el albarán: quita del inventario lo que sumó. Se queda en el historial como anulado. */
  async anular(id: string, actor: Actor) {
    const nid = this.id(id);
    await this.db.transaction(async (tx) => {
      const n = await tx.query<{ number: string; supplier_name: string }>(
        'UPDATE delivery_notes SET voided_at = NOW(), voided_by = $2 WHERE id = $1 AND voided_at IS NULL RETURNING number, supplier_name',
        [nid, actor.name],
      );
      // Lo que se aprendió con las piezas que creó este albarán tampoco vale
      await tx.query(
        `DELETE FROM supplier_refs r USING delivery_note_lines l
         WHERE l.note_id = $1 AND l.product_created AND r.product_id = l.product_id`,
        [nid],
      );
      if (!n.rows[0])
        throw new BadRequestException(
          'Ese albarán no existe o ya está anulado',
        );
      const ls = await tx.query<{ product_id: string; qty: number }>(
        'SELECT product_id, qty FROM delivery_note_lines WHERE note_id = $1 AND product_id IS NOT NULL ORDER BY line_no',
        [nid],
      );
      for (const l of ls.rows) {
        await tx.query(
          'UPDATE products SET stock = stock - $2, updated_at = NOW() WHERE id = $1',
          [l.product_id, l.qty],
        );
        await this.movimiento(
          tx,
          l.product_id,
          -l.qty,
          'albaran-anulado',
          `Albarán ${n.rows[0].number} · ${n.rows[0].supplier_name}`,
          actor,
        );
      }
    });
    return this.uno(id);
  }

  async lista() {
    const res = await this.db.query(
      `SELECT n.id, n.supplier_name, n.number, to_char(n.note_date, 'YYYY-MM-DD') AS note_date, n.total, n.base, n.created_by, n.created_at, n.voided_at,
              COALESCE(l.lineas, 0)::int AS lineas, COALESCE(l.texto, '') AS texto
       FROM delivery_notes n
       LEFT JOIN (SELECT note_id, COUNT(*) AS lineas, string_agg(ref || ' ' || description, ' ') AS texto FROM delivery_note_lines GROUP BY note_id) l ON l.note_id = n.id
       ORDER BY n.note_date DESC, n.id DESC LIMIT 500`,
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      proveedor: r.supplier_name,
      numero: r.number,
      fecha: r.note_date,
      base: num(r.base),
      total: num(r.total),
      lineas: r.lineas,
      /** Para buscar por referencia o nombre de pieza. */
      texto: r.texto,
      guardadoPor: r.created_by,
      guardadoEl: r.created_at,
      anulado: !!r.voided_at,
    }));
  }

  async uno(id: string) {
    const nid = this.id(id);
    const n = (
      await this.db.query(
        `SELECT *, to_char(note_date, 'YYYY-MM-DD') AS fecha, (SELECT COUNT(*)::int FROM delivery_note_photos p WHERE p.note_id = delivery_notes.id) AS fotos
         FROM delivery_notes WHERE id = $1`,
        [nid],
      )
    ).rows[0];
    if (!n) throw new NotFoundException('Albarán no encontrado');
    const ls = await this.db.query(
      `SELECT l.*, p.name AS product_name, p.stock FROM delivery_note_lines l LEFT JOIN products p ON p.id = l.product_id WHERE l.note_id = $1 ORDER BY l.line_no`,
      [nid],
    );
    return {
      id: String(n.id),
      proveedor: { nombre: n.supplier_name, cif: n.supplier_cif },
      numero: n.number,
      fecha: n.fecha,
      base: num(n.base),
      iva: num(n.tax),
      total: num(n.total),
      fotos: n.fotos,
      guardadoPor: n.created_by,
      guardadoEl: n.created_at,
      anuladoPor: n.voided_by,
      anuladoEl: n.voided_at,
      lineas: ls.rows.map((l) => ({
        referencia: l.ref,
        descripcion: l.description,
        cantidad: l.qty,
        precio: num(l.price),
        dto: num(l.discount),
        importe: num(l.amount),
        productId: l.product_id,
        productName: l.product_name,
        nueva: l.product_created,
        stock: l.stock,
      })),
    };
  }

  async foto(id: string, n: string) {
    const res = await this.db.query<{ data: string }>(
      'SELECT data FROM delivery_note_photos WHERE note_id = $1 AND n = $2',
      [this.id(id), Number(n) || 0],
    );
    if (!res.rows[0]) throw new NotFoundException('Esa foto no está');
    return { foto: res.rows[0].data };
  }

  private id(v: string) {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0)
      throw new BadRequestException('Albarán no válido');
    return n;
  }
}
