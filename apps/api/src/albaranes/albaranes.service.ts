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
  CATALOGO_SQL,
  nombreCatalogo,
  nuevoId,
  type ProductoCatalogo,
} from '../orden-import/catalogo';
import { aprender, nombreLimpio, reconocer } from '../orden-import/reconocer';
import { esVale } from '../pedidos/leer-vale';
import {
  coincidencias,
  conElPedido,
  mismaLinea,
  pedidoDe,
  tipoHoja,
} from '../pedidos/parse-pedido';
import {
  pedidosPendientes,
  TABLAS_PEDIDOS,
  type Db,
} from '../pedidos/pendientes';
import { leerFoto } from './ocr';
import {
  GENERICAS,
  igualar,
  marcas,
  noEsPieza,
  parseAlbaran,
} from './parse-albaran';

export type Actor = { role: string | null; name: string | null };
export type LineaNueva = {
  referencia?: string;
  descripcion?: string;
  cantidad?: number | null;
  precio?: number | null;
  dto?: number | null;
  importe?: number | null;
  /** Pieza del inventario a la que se suma; null = pieza nueva. */
  productId?: string | null;
  /** Dicho a mano: es una pieza nueva. */
  nueva?: boolean;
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
  /** Teléfonos y correos leídos en la hoja. */
  marcas?: string[];
  /** Pedido que llega con este albarán. */
  pedidoId?: string | null;
  /** Ya se ha avisado de que puede estar repetido y se guarda igual. */
  aunqueParezcaRepetido?: boolean;
};

const FOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAX_FOTO = 2_500_000;
const clave = (s: string | null | undefined) =>
  (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Referencia sin las letras que la foto confunde con cifras (TRI162815 y TR1162815). */
const dudosa = (s: string) => clave(s).replace(/[IL]/g, '1').replace(/O/g, '0');
/** Las palabras que distinguen a una empresa de otra. */
const palabrasSuyas = (nombre: string) =>
  nombre
    .split(/[^A-Za-zÀ-ÿ0-9]+/)
    .filter(
      (w) =>
        w.length >= 5 &&
        !GENERICAS.test(igualarTexto(w)) &&
        !/^(trading|spain|hispania|ferreteria)$/.test(igualarTexto(w)),
    )
    .map(igualar);
/** La misma palabra, o con una letra mal leída (de 6 o más), o pegada a la siguiente. */
const casiIgual = (leida: string, w: string) =>
  leida.startsWith(w) ||
  (w.length >= 6 && cambios(leida.slice(0, w.length), w) <= 1);
/** Sin tildes y en minúsculas. */
const igualarTexto = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
/** Cuántas cifras o letras cambian entre dos números de albarán igual de largos. */
const cambios = (a: string, b: string) =>
  a.length !== b.length ? 99 : [...a].filter((c, i) => c !== b[i]).length;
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
      -- Teléfonos y correos de cada proveedor, para reconocerlo aunque no se lea su nombre.
      CREATE TABLE IF NOT EXISTS supplier_marks (
        supplier_key TEXT NOT NULL,
        mark TEXT NOT NULL,
        PRIMARY KEY (supplier_key, mark)
      );
    `);
    await this.db.query(TABLAS_PEDIDOS);
  }

  private claveProveedor(p: { nombre?: string; cif?: string } | undefined) {
    return clave(p?.cif) || clave(p?.nombre);
  }

  async leer(foto: string | undefined, pedidoId?: string | null) {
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
    if (esVale(hoja.palabras))
      throw new BadRequestException(
        'Esto es un vale de la gasolinera: se añade en Almacén → Pedidos.',
      );
    if (tipoHoja(hoja) === 'pedido')
      throw new BadRequestException(
        pedidoId
          ? 'Esta es la hoja del pedido. Aquí va la foto del albarán que ha llegado.'
          : 'Esto es un pedido, no un albarán: se añade en Almacén → Pedidos.',
      );
    const a = parseAlbaran(hoja);

    // ¿De qué pedido es? El que se ha abierto o el que se reconoce por sus números
    const pendientes = await pedidosPendientes(this.db);
    const elegido = pedidoId
      ? pendientes.find((p) => p.id === String(pedidoId))
      : undefined;
    const casado = elegido
      ? { p: elegido, c: coincidencias(elegido, hoja.palabras) }
      : pedidoDe(pendientes, hoja.palabras);
    if (casado) a.lineas = conElPedido(casado.p, a.lineas, hoja.palabras);

    const huellas = marcas(hoja);
    const conocido = await this.conocido(
      a.proveedor,
      hoja.palabras.map((w) => igualar(w.t)),
      huellas,
    );
    if (conocido)
      a.proveedor = {
        nombre: conocido.nombre,
        cif: conocido.cif || a.proveedor.cif,
      };
    // Los datos del pedido ya los revisó alguien: su nombre vale más que el leído en la foto
    else if (casado?.c.proveedor)
      a.proveedor = {
        nombre: casado.p.proveedor,
        cif: a.proveedor.cif || casado.p.cif,
      };
    const key = this.claveProveedor(a.proveedor);
    const unidas = await this.unir(key, a.lineas);
    const lineas = a.lineas.map((l, i) => ({
      ...l,
      descripcion: nombreCatalogo(l.descripcion),
      ...unidas[i],
      // Portes y envases no son piezas
      fuera: noEsPieza(l.descripcion),
    }));
    return {
      ...a,
      lineas,
      giro: hoja.giro,
      marcas: huellas,
      pedido: casado && {
        id: casado.p.id,
        proveedor: casado.p.proveedor,
        numero: casado.p.numero,
        coincideNumero: casado.c.numero,
        coincideProveedor: casado.c.proveedor,
        lineas: casado.p.lineas,
      },
      ...(await this.avisos({ ...a, lineas })),
    };
  }

  /** Qué pieza del inventario es cada línea: por la referencia de ese proveedor o reconociéndola por su nombre. */
  private async unir(
    key: string,
    lineas: Array<{ referencia?: string; descripcion?: string }>,
  ) {
    const catalogo = await this.catalogo();
    const refs = key
      ? (
          await this.db.query<{ ref_key: string; product_id: string }>(
            'SELECT ref_key, product_id FROM supplier_refs WHERE supplier_key = $1',
            [key],
          )
        ).rows
      : [];
    const suyas = new Set<string>(refs.map((r) => r.product_id));
    return lineas.map((l) => {
      const parecidas = refs.filter(
        (r) => !!l.referencia && dudosa(r.ref_key) === dudosa(l.referencia),
      );
      const sabida =
        refs.find((r) => !!l.referencia && r.ref_key === clave(l.referencia)) ??
        (parecidas.length === 1 ? parecidas[0] : undefined);
      const p = sabida && catalogo.find((c) => c.id === sabida.product_id);
      const rec = p
        ? { seguro: p, parecidas: [] }
        : reconocer(
            catalogo,
            { codigo: l.referencia, descripcion: l.descripcion },
            // Con otra referencia del mismo proveedor, es otra pieza aunque se llame igual
            clave(l.referencia) ? suyas : undefined,
          );
      return {
        productId: rec.seguro?.id ?? null,
        productName: rec.seguro?.name ?? null,
        parecidas: rec.parecidas.map(({ id, name }) => ({ id, name })),
        /** Cómo se llamará si es nueva. */
        nombreNuevo: nombreLimpio(
          l.descripcion || l.referencia || '',
          l.referencia,
        ),
      };
    });
  }

  /** Lo mismo mientras se escribe o se corrige una línea. */
  async casar(body: NuevoAlbaran) {
    const lineas = (Array.isArray(body.lineas) ? body.lineas : []).slice(
      0,
      200,
    );
    const texto = (v: unknown) =>
      typeof v === 'string' ? v.slice(0, 300) : '';
    return this.unir(
      this.claveProveedor(body.proveedor),
      lineas.map((l) => ({
        referencia: texto(l?.referencia),
        descripcion: texto(l?.descripcion),
      })),
    );
  }

  async catalogo() {
    const res = await this.db.query<ProductoCatalogo>(
      `${CATALOGO_SQL} WHERE COALESCE(p.kind, 'pieza') = 'pieza'`,
    );
    return res.rows;
  }

  /** Proveedores ya registrados, con albaranes o con pedidos. */
  async proveedores() {
    const res = await this.db.query<{
      supplier_key: string;
      supplier_name: string;
      supplier_cif: string;
    }>(
      `SELECT DISTINCT ON (supplier_key) supplier_key, supplier_name, supplier_cif
       FROM (SELECT supplier_key, supplier_name, supplier_cif, 1 AS orden, id FROM delivery_notes WHERE voided_at IS NULL
             UNION ALL SELECT supplier_key, supplier_name, supplier_cif, 2, id FROM supplier_orders WHERE voided_at IS NULL) x
       ORDER BY supplier_key, orden, id DESC`,
    );
    const todos = res.rows.map((r) => ({
      carpeta: r.supplier_key,
      nombre: r.supplier_name,
      cif: r.supplier_cif,
    }));
    // El mismo, guardado una vez sin CIF y otra con él: vale el que lo tiene
    return todos.filter(
      (p) =>
        p.cif ||
        !todos.some((o) => o.cif && clave(o.nombre) === clave(p.nombre)),
    );
  }

  /** ¿Es un proveedor que ya tenemos? Por su CIF, por su nombre en la hoja o por sus teléfonos y correos. */
  async conocido(
    leido: { nombre: string; cif: string },
    hoja: string[],
    huellas: string[],
  ) {
    const todos = await this.proveedores();
    const porCif =
      leido.cif && todos.find((p) => clave(p.cif) === clave(leido.cif));
    if (porCif) return porCif;
    // Su CIF sale en la hoja, aunque pegado a otras letras
    const enHoja = todos.filter(
      (p) => p.cif && hoja.some((h) => h.includes(igualar(p.cif))),
    );
    if (enHoja.length === 1 && !leido.cif) return enHoja[0];
    const porNombre = todos.filter((p) => {
      const ws = p.nombre
        .split(/[^A-Za-zÀ-ÿ0-9]+/)
        .filter((w) => w.length >= 4 && !GENERICAS.test(igualarTexto(w)))
        .map(igualar);
      return ws.length > 0 && ws.every((w) => hoja.some((h) => h.includes(w)));
    });
    // Con otro CIF a la vista no puede ser el mismo
    if (porNombre.length === 1 && (!leido.cif || !porNombre[0].cif))
      return porNombre[0];
    // El nombre leído tiene alguna letra mal: «AUMOVID Trading Spain»
    const suyas = palabrasSuyas(leido.nombre);
    const casi = todos.filter((p) => {
      const ws = palabrasSuyas(p.nombre);
      const si = ws.filter((w) => suyas.some((s) => casiIgual(s, w)));
      return si.length > 0 && si.length >= ws.length * 0.6;
    });
    if (casi.length === 1 && (!leido.cif || !casi[0].cif)) return casi[0];
    if (leido.cif || !huellas.length) return null;
    // Una marca que comparten dos proveedores (el transportista) no vale
    const res = await this.db.query<{ supplier_key: string; n: number }>(
      `SELECT supplier_key, COUNT(*)::int AS n FROM supplier_marks m
       WHERE mark = ANY($1) AND NOT EXISTS (SELECT 1 FROM supplier_marks o WHERE o.mark = m.mark AND o.supplier_key <> m.supplier_key)
       GROUP BY supplier_key ORDER BY n DESC`,
      [huellas],
    );
    const [uno, dos] = res.rows;
    if (!uno || (dos && dos.n === uno.n)) return null;
    return todos.find((p) => p.carpeta === uno.supplier_key) ?? null;
  }

  /**
   * ¿Ya está guardado? «repetido» = el mismo proveedor y número (no se deja guardar).
   * «parecidos» = puede ser el mismo (se avisa y se puede guardar).
   */
  async avisos(b: NuevoAlbaran) {
    const key = this.claveProveedor(b.proveedor);
    const numero = clave(b.numero);
    const total = num(b.total) ?? num(b.base);
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(b.fecha ?? '') ? b.fecha! : null;
    const lineas = (Array.isArray(b.lineas) ? b.lineas : [])
      .map(
        (l) =>
          `${clave(l.referencia) || clave(l.descripcion)}x${Number(l.cantidad)}`,
      )
      .sort();
    const res = await this.db.query<{
      id: string;
      supplier_key: string;
      supplier_name: string;
      number: string;
      number_key: string;
      fecha: string;
      total: string | null;
      base: string | null;
      created_at: string;
      created_by: string | null;
      lineas: string[] | null;
    }>(
      `SELECT n.id, n.supplier_key, n.supplier_name, n.number, n.number_key, to_char(n.note_date, 'YYYY-MM-DD') AS fecha, n.total, n.base, n.created_at, n.created_by,
              (SELECT array_agg(COALESCE(NULLIF(regexp_replace(upper(l.ref), '[^A-Z0-9]', '', 'g'), ''), regexp_replace(upper(l.description), '[^A-Z0-9]', '', 'g')) || 'x' || l.qty)
               FROM delivery_note_lines l WHERE l.note_id = n.id) AS lineas
       FROM delivery_notes n
       WHERE n.voided_at IS NULL AND (n.number_key = $1 OR n.supplier_key = $2 OR (n.note_date = $3::date AND (n.total = $4::numeric OR n.base = $4::numeric)))`,
      [numero, key, fecha, total],
    );
    const dato = (r: (typeof res.rows)[number], motivo: string) => ({
      id: String(r.id),
      proveedor: r.supplier_name,
      numero: r.number,
      fecha: r.fecha,
      total: num(r.total) ?? num(r.base),
      guardadoEl: r.created_at,
      guardadoPor: r.created_by,
      motivo,
    });
    const igual =
      numero && key
        ? res.rows.find(
            (r) => r.supplier_key === key && r.number_key === numero,
          )
        : undefined;
    const parecidos = res.rows
      .filter((r) => r !== igual)
      .map((r) => {
        const mismoProv = !!key && r.supplier_key === key;
        const mismoTotal =
          total !== null && (num(r.total) === total || num(r.base) === total);
        const mismaFecha = !!fecha && r.fecha === fecha;
        const mismas =
          lineas.length > 0 &&
          [...(r.lineas ?? [])].sort().join('|') === lineas.join('|');
        if (numero.length >= 4 && r.number_key === numero && !mismoProv)
          return dato(r, 'Tiene el mismo número, con otro proveedor');
        if (
          mismoProv &&
          numero &&
          cambios(r.number_key, numero) <= 1 &&
          (mismoTotal || (mismaFecha && mismas))
        )
          return dato(r, 'El número solo cambia en una cifra');
        if (mismoProv && mismaFecha && mismoTotal)
          return dato(r, 'Mismo proveedor, fecha y total');
        if (mismoProv && mismaFecha && mismas)
          return dato(r, 'Mismo proveedor, fecha y piezas');
        if (mismaFecha && mismoTotal && mismas)
          return dato(r, 'Misma fecha, total y piezas');
        return null;
      })
      .filter((x) => x !== null)
      .slice(0, 3);
    return {
      repetido: igual ? dato(igual, 'Es el mismo albarán') : null,
      parecidos,
    };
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
    const aviso = await this.avisos({ ...body, proveedor: { nombre, cif } });
    if (aviso.repetido)
      throw new ConflictException(
        `El albarán ${numero} de ${nombre} ya está guardado`,
      );
    if (aviso.parecidos.length && !body.aunqueParezcaRepetido)
      throw new ConflictException(
        'Puede que este albarán ya esté guardado. Míralo y, si es otro, guárdalo de todas formas.',
      );
    const huellas = (Array.isArray(body.marcas) ? body.marcas : [])
      .filter((m) => typeof m === 'string' && /^[\w.-]{5,80}$/.test(m))
      .slice(0, 30);

    // Lo que no se ha elegido a mano se vuelve a mirar, para no crear una pieza que ya está
    const unidas = await this.unir(key, lineas);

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

        for (const m of huellas)
          await tx.query(
            'INSERT INTO supplier_marks (supplier_key, mark) VALUES ($1, $2) ON CONFLICT DO NOTHING',
            [key, m],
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
              l.productId ||
              (l.nueva ? null : unidas[i].productId) ||
              creadas.get(clave(ref) || clave(desc)) ||
              null;
            if (!productId) {
              const nombreP = nombreLimpio(desc || ref, ref);
              productId = nuevoId(ids, 'pieza', ref, nombreP);
              creada = true;
              // El precio del inventario es el de venta: el del albarán es coste y queda en el albarán.
              await tx.query(
                `INSERT INTO products (id, name, description, stock, min_stock, unit, location, price, kind, updated_at)
               VALUES ($1, $2, $3, 0, 0, 'ud', '', NULL, 'pieza', NOW())`,
                [
                  productId,
                  nombreP,
                  ref && ref.toUpperCase() !== productId ? `Ref. ${ref}` : '',
                ],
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
            await aprender(tx, productId, desc, creada ? null : noteId);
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
        if (body.pedidoId)
          await this.recibir(
            tx,
            this.id(String(body.pedidoId)),
            noteId,
            lineas,
          );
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

  /** Apunta en el pedido lo que ha llegado con este albarán y deja las dos hojas unidas. */
  private async recibir(
    tx: Db,
    pedidoId: number,
    noteId: string,
    lineas: LineaNueva[],
  ) {
    await tx.query('SELECT id FROM supplier_orders WHERE id = $1 FOR UPDATE', [
      pedidoId,
    ]);
    const [p] = await pedidosPendientes(tx, pedidoId);
    if (!p)
      throw new ConflictException(
        'Ese pedido ya está recibido o anulado. Vuelve a abrir la lista de pedidos.',
      );
    let algo = false;
    for (const [i, l] of lineas.entries()) {
      let quedan = Number(l.cantidad);
      if (quedan <= 0) continue;
      const suyas = p.lineas.filter((o) => mismaLinea(l, o));
      for (const [k, o] of suyas.entries()) {
        // Lo que sobra se apunta en la última
        const toca =
          k === suyas.length - 1
            ? quedan
            : Math.min(quedan, Math.max(0, o.cantidad - o.recibidas));
        if (toca <= 0) continue;
        await tx.query(
          'INSERT INTO supplier_order_receipts (order_id, line_no, note_id, note_line_no, qty) VALUES ($1, $2, $3, $4, $5)',
          [pedidoId, o.n, noteId, i + 1, toca],
        );
        o.recibidas += toca;
        quedan -= toca;
        algo = true;
      }
    }
    if (!algo)
      throw new BadRequestException(
        `Ninguna pieza de este albarán es del pedido ${p.numero}. Mira las referencias o quita el pedido.`,
      );
    if (p.lineas.every((o) => o.recibidas >= o.cantidad)) {
      const quedan = (await pedidosPendientes(tx)).length > 0;
      await tx.query(
        `DELETE FROM user_notifications WHERE type = 'PEDIDO_LLEGAR' AND url = ANY($1::text[])`,
        [
          [
            `/inventario/pedidos/material/${pedidoId}`,
            // El aviso del día, si ya no queda ninguno
            ...(quedan ? [] : ['/inventario/pedidos']),
          ],
        ],
      );
    }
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
      await tx.query('DELETE FROM product_aliases WHERE note_id = $1', [nid]);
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
      `SELECT n.id, n.supplier_key, n.supplier_name, n.number, to_char(n.note_date, 'YYYY-MM-DD') AS note_date, n.total, n.base, n.created_by, n.created_at, n.voided_at,
              COALESCE(l.lineas, 0)::int AS lineas, COALESCE(l.texto, '') AS texto
       FROM delivery_notes n
       LEFT JOIN (SELECT note_id, COUNT(*) AS lineas, string_agg(ref || ' ' || description, ' ') AS texto FROM delivery_note_lines GROUP BY note_id) l ON l.note_id = n.id
       ORDER BY n.note_date DESC, n.id DESC LIMIT 5000`,
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      carpeta: r.supplier_key,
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
    const pedidos = await this.db.query<{
      id: string;
      number: string;
      supplier_name: string;
      fotos: number;
    }>(
      `SELECT o.id, o.number, o.supplier_name, (SELECT COUNT(*)::int FROM supplier_order_photos f WHERE f.order_id = o.id) AS fotos
       FROM supplier_orders o WHERE o.id IN (SELECT order_id FROM supplier_order_receipts WHERE note_id = $1) ORDER BY o.id`,
      [nid],
    );
    return {
      id: String(n.id),
      pedidos: pedidos.rows.map((p) => ({
        id: String(p.id),
        numero: p.number,
        proveedor: p.supplier_name,
        fotos: p.fotos,
      })),
      carpeta: n.supplier_key,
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
