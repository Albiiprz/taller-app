// De la foto de un pedido a un proveedor («Nota de desglose de pedido», «Confirmación de pedido»…) a sus datos,
// y cómo se reconoce después el albarán que le corresponde.

import type { Hoja, Palabra } from '../albaranes/ocr';
import {
  enFilas,
  igualar,
  noEsPieza,
  numero,
  parseAlbaran,
  valorDe,
  type LineaAlbaran,
} from '../albaranes/parse-albaran';

export type PedidoLeido = {
  proveedor: { nombre: string; cif: string };
  numero: string;
  /** Otros números del mismo pedido (el de SAP, el de la web…): son los que luego vienen en el albarán. */
  otros: string[];
  /** Nuestro nombre o número de pedido («VICTOR»). */
  nuestra: string;
  fecha: string;
  entrega: string;
  lineas: LineaAlbaran[];
  base: number | null;
  iva: number | null;
  total: number | null;
};

const llano = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const clave = (s: string | null | undefined) =>
  (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const texto = (f: Palabra[]) => f.map((p) => p.t).join(' ');
const alto = (p: Palabra) => p.y1 - p.y0;
const FECHA = /(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2}|\d{2})(?!\d)/;

function fechaEn(t: string): string {
  const m = FECHA.exec(t.replace(/\s*([/.-])\s*/g, '$1'));
  if (!m) return '';
  const [d, mes, a] = [Number(m[1]), Number(m[2]), m[3]];
  if (d < 1 || d > 31 || mes < 1 || mes > 12) return '';
  return `${a.length === 2 ? `20${a}` : a}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** ¿Qué hoja es? Se mira el título, en la parte de arriba. */
export function tipoHoja(hoja: Hoja): 'albaran' | 'pedido' | 'otro' {
  const arriba = enFilas(hoja.palabras).filter(
    (f) => f[0].y0 < hoja.alto * 0.45,
  );
  if (
    arriba.some((f) => f.some((p) => /^(n[.º°]{0,2})?albaran/.test(llano(p.t))))
  )
    return 'albaran';
  const titulo =
    /(desglose|confirmacion|nota|hoja|orden|resumen|justificante)\b.{0,25}\bpedido|^(su |nuestro )?pedido\b.{0,12}\d|\bpedido (de compra|a proveedor)/;
  return arriba.some((f) => titulo.test(llano(texto(f)))) ? 'pedido' : 'otro';
}

/** Trozos de renglón: cada título o casilla por separado. */
function trozos(f: Palabra[]): Palabra[][] {
  const out: Palabra[][] = [];
  for (const p of f) {
    const t = out[out.length - 1];
    if (t && p.x0 - t[t.length - 1].x1 <= alto(p) * 1.3) t.push(p);
    else out.push([p]);
  }
  return out;
}

const conNumero = (s: string) => /\d{3}/.test(s) && !FECHA.test(s);

export function parsePedido(hoja: Hoja): PedidoLeido {
  const filas = enFilas(hoja.palabras);
  const a = parseAlbaran(hoja);
  let num = '';
  const otros: string[] = [];
  let nuestra = '';
  let fecha = '';
  let entrega = '';
  filas.forEach((f, i) => {
    for (const t of trozos(f)) {
      const s = llano(texto(t));
      const debajo = () =>
        texto(
          valorDe(
            filas,
            i,
            t[0].x0,
            t[t.length - 1].x1,
            alto(t[0]) * 0.5,
          ).filter((p) => p.x0 < t[t.length - 1].x1 + alto(p)),
        ).trim();
      if (/pedido/.test(s) && !/fecha/.test(s)) {
        // «… PEDIDO Nº 35654» en el mismo sitio, o el número en la casilla de debajo
        const der =
          /pedido\b(?:[^\d]*?)\b((?=[a-z0-9/-]*\d{3})[a-z0-9][a-z0-9/-]+)$/i.exec(
            llano(texto(t)),
          );
        const v = der ? der[1].toUpperCase() : debajo();
        if (!v || FECHA.test(v) || v.length > 30) continue;
        if (/taller|extranet|cliente|su pedido|referencia/.test(s)) {
          if (!nuestra) nuestra = v;
        } else if (conNumero(v)) {
          if (!num) num = v;
          else if (clave(v) !== clave(num)) otros.push(v);
        }
      } else if (/fecha/.test(s)) {
        const v = fechaEn(texto(t)) || fechaEn(debajo());
        if (!v) continue;
        if (/entrega|prevista|deseada|llegada/.test(s)) entrega ||= v;
        else fecha ||= v;
      }
    }
  });
  // Totales por su título: «IVA (21%) 60.31 €»
  const importe = (re: RegExp) => {
    for (const f of [...filas].reverse()) {
      if (!re.test(llano(f[0].t))) continue;
      const n = f
        .slice(1)
        .map((p) => (/%/.test(p.t) ? null : numero(p.t)))
        .filter((x): x is number => x !== null)
        .pop();
      if (n !== undefined) return n;
    }
    return null;
  };
  const base = a.base ?? importe(/^(sub-?total|base)/);
  const iva = a.iva ?? importe(/^(iva|i\.v\.a)/);
  const total = a.total ?? importe(/^total/);
  return {
    proveedor: a.proveedor,
    numero: num,
    otros: [...new Set(otros)].slice(0, 5),
    nuestra,
    // Si solo hay una fecha y es la de entrega, la del pedido se queda vacía
    fecha: fecha || (entrega ? '' : a.fecha),
    entrega,
    // Los portes no son una pieza que tenga que llegar
    lineas: a.lineas.filter((l) => !noEsPieza(l.descripcion)),
    base,
    iva,
    total,
  };
}

// ── Casar el albarán con su pedido ──────────────────────────

export type LineaPedido = {
  n: number;
  referencia: string;
  descripcion: string;
  cantidad: number;
  recibidas: number;
  precio: number | null;
};
export type PedidoPendiente = {
  id: string;
  proveedor: string;
  cif: string;
  numero: string;
  otros: string[];
  nuestra: string;
  lineas: LineaPedido[];
};

const cambios = (a: string, b: string) =>
  a.length !== b.length ? 99 : [...a].filter((c, i) => c !== b[i]).length;

/** Qué datos del pedido salen en la hoja del albarán. */
export function coincidencias(p: PedidoPendiente, palabras: Palabra[]) {
  const ws = palabras.map((w) => clave(w.t)).filter(Boolean);
  const numeros = [p.numero, ...p.otros].filter((x) => clave(x).length >= 5);
  const igual = numeros.find((x) => ws.includes(clave(x)));
  const casi =
    !igual &&
    numeros.find(
      (x) => clave(x).length >= 8 && ws.some((w) => cambios(w, clave(x)) === 1),
    );
  // «654-VICTOR»: las últimas cifras del pedido y nuestro nombre
  const nuestra =
    clave(p.nuestra).length >= 3 &&
    ws.some(
      (w) =>
        w.endsWith(clave(p.nuestra)) &&
        w.length > clave(p.nuestra).length &&
        clave(p.numero).endsWith(w.slice(0, -clave(p.nuestra).length)),
    );
  const marca = p.proveedor
    .split(/[^A-Za-zÀ-ÿ0-9]+/)
    .map(igualar)
    .find((w) => w.length >= 4);
  const proveedor =
    (!!p.cif && ws.some((w) => w.includes(clave(p.cif)))) ||
    (!!marca && palabras.some((w) => igualar(w.t).includes(marca)));
  const refs = p.lineas.filter(
    (l) =>
      clave(l.referencia).length >= 5 &&
      ws.some((w) => w.includes(clave(l.referencia))),
  );
  return {
    numero: igual ?? casi ?? (nuestra ? p.numero : null),
    proveedor,
    refs: refs.map((l) => l.n),
    puntos:
      (igual ? (clave(igual).length >= 7 ? 6 : 4) : 0) +
      (casi ? 4 : 0) +
      (nuestra ? 3 : 0) +
      (proveedor ? 2 : 0) +
      Math.min(4, refs.length * 2),
  };
}

/** El pedido pendiente de este albarán, si se ve claro cuál es. */
export function pedidoDe(pendientes: PedidoPendiente[], palabras: Palabra[]) {
  const [uno, dos] = pendientes
    .map((p) => ({ p, c: coincidencias(p, palabras) }))
    .filter((x) => x.c.puntos >= 6 || (x.c.puntos >= 4 && x.c.refs.length > 0))
    .sort((a, b) => b.c.puntos - a.c.puntos);
  return uno && (!dos || uno.c.puntos > dos.c.puntos) ? uno : null;
}

type LineaCasa = {
  referencia?: string;
  descripcion?: string;
  cantidad?: number | null;
};

/** ¿La línea del albarán es esta del pedido? Por la referencia o, si falta, por el nombre. */
export function mismaLinea(l: LineaCasa, p: LineaCasa) {
  const [a, b] = [clave(l.referencia), clave(p.referencia)];
  if (a && b) return a === b;
  return (
    !!clave(p.descripcion) && clave(l.descripcion) === clave(p.descripcion)
  );
}

/** Con el pedido delante, se arreglan las líneas leídas del albarán: referencia, unidades y precio. */
export function conElPedido<L extends LineaAlbaran & { descripcion: string }>(
  p: PedidoPendiente,
  lineas: L[],
  palabras: Palabra[],
): LineaAlbaran[] {
  const filas = enFilas(palabras);
  const out: LineaAlbaran[] = lineas.map((l) => ({ ...l }));
  for (const o of p.lineas) {
    const ref = clave(o.referencia);
    if (ref.length < 5) continue;
    const fila = filas.find((f) => f.some((w) => clave(w.t) === ref));
    if (!fila) continue;
    let l = out.find(
      (x) =>
        clave(x.referencia) === ref ||
        x.descripcion.split(' ').some((w) => clave(w) === ref),
    );
    if (!l) {
      l = {
        referencia: '',
        descripcion: '',
        cantidad: null,
        precio: null,
        dto: null,
        importe: null,
        cuadra: false,
      };
      out.push(l);
    }
    l.referencia = o.referencia;
    const desc = l.descripcion
      .split(' ')
      .filter((w) => clave(w) !== ref)
      .join(' ')
      .replace(/(\s+[A-Z]{2})?\s+(PCE|PCS|PC|ST|UN|UD|UDS)\.?$/, '')
      .trim();
    l.descripcion = /[A-Za-z]{3}/.test(desc) ? desc : o.descripcion;
    // «40 PCE»: las unidades van pegadas a su medida
    const k = fila.findIndex((w) =>
      /^(pce|pcs?|st|un|uds?|unid\w*)\.?$/i.test(w.t),
    );
    const q = k > 0 ? numero(fila[k - 1].t) : null;
    if (q !== null && Number.isInteger(q) && q > 0) l.cantidad = q;
    if (l.precio === null && o.precio !== null) {
      l.precio = o.precio;
      l.importe =
        l.cantidad === null
          ? null
          : Math.round(l.cantidad * o.precio * 100) / 100;
      l.cuadra = l.cantidad !== null;
    }
  }
  return out;
}
