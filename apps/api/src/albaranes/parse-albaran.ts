// De las palabras de la foto a los campos del albarán. Cada proveedor lo hace distinto, así que se combina:
// 1) los títulos de las columnas (Referencia, Denominación, Cantidad…) y su sitio en la hoja;
// 2) las cuentas: cantidad × precio − descuentos = importe. Eso dice qué número es cada cosa aunque no haya títulos.

import type { Hoja, Palabra } from './ocr';

export type LineaAlbaran = {
  referencia: string;
  descripcion: string;
  cantidad: number | null;
  precio: number | null;
  dto: number | null; // descuento total en %
  importe: number | null;
  /** La cuenta cantidad × precio − dto = importe sale. */
  cuadra: boolean;
};
export type Albaran = {
  proveedor: { nombre: string; cif: string };
  numero: string;
  fecha: string; // AAAA-MM-DD
  lineas: LineaAlbaran[];
  base: number | null;
  iva: number | null;
  total: number | null;
};

const CIF_MALU = 'B45329067';
type Tipo =
  | 'ref'
  | 'desc'
  | 'cant'
  | 'precio'
  | 'dto'
  | 'importe'
  | 'iva'
  | 'otro';
type Columna = { tipo: Tipo; x0: number; x1: number };
type Fila = Palabra[];

const limpio = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9%./ª]+/g, ' ')
    .trim();
const texto = (f: Fila) => f.map((p) => p.t).join(' ');
const alto = (p: Palabra) => p.y1 - p.y0;
const medio = (p: Palabra) => (p.y0 + p.y1) / 2;
const red = (n: number) => Math.round(n * 100) / 100;

/** «1.234,56», «1234.56», «9,74» → número. También arregla O→0 y l→1 dentro de un número. */
export function numero(raw: string): number | null {
  let s = raw
    .trim()
    .replace(/€|EUR|%/gi, '')
    .replace(/(?<=\d)E$/, '') // «49,00E» es 49,00 €
    .replace(/[|]/g, '');
  if (/\d/.test(s) && /^[-\dOolI.,]+-?$/.test(s))
    s = s.replace(/[Oo]/g, '0').replace(/[lI]/g, '1');
  let neg = 1;
  if (/^-.+|.+-$/.test(s)) {
    neg = -1;
    s = s.replace(/^-|-$/g, '');
  }
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const coma = s.lastIndexOf(',');
  const punto = s.lastIndexOf('.');
  const dec = Math.max(coma, punto);
  if (dec >= 0) {
    const cola = s.length - dec - 1;
    const ambos = coma >= 0 && punto >= 0;
    const millar =
      !ambos && punto >= 0 && cola === 3 && /^\d{1,3}(\.\d{3})+$/.test(s);
    s = millar
      ? s.replace(/\./g, '')
      : `${s.slice(0, dec).replace(/[.,]/g, '')}.${s.slice(dec + 1)}`;
  }
  const n = Number(s);
  return Number.isFinite(n) ? neg * n : null;
}

const pegadas = (a: Palabra, b: Palabra, hueco: number) =>
  Math.abs(medio(a) - medio(b)) < alto(a) * 0.4 &&
  b.x0 - a.x1 < alto(a) * hueco;
const unir = (a: Palabra, b: Palabra): Palabra => ({
  ...a,
  t: a.t + b.t,
  x1: b.x1,
  propio: Math.min(a.propio ?? 1, b.propio ?? 1),
});

/** Junta lo que la foto parte: «0,» «12» → 0,12 · «T» «I» «PO» → TIPO · «AL» «BARAN» → ALBARAN · «T A L AV E R A». */
function juntar(f: Fila): Fila {
  const letras = (p: Palabra) => /^[A-ZÁÉÍÓÚÑ]{1,2}$/.test(p.t);
  // Rótulo con las letras separadas
  const sin: Fila = [];
  for (let i = 0; i < f.length; i++) {
    let j = i;
    while (
      j + 1 < f.length &&
      letras(f[j]) &&
      letras(f[j + 1]) &&
      pegadas(f[j], f[j + 1], 0.6)
    )
      j++;
    if (j - i >= 3) {
      sin.push(f.slice(i, j + 1).reduce(unir));
      i = j;
    } else sin.push(f[i]);
  }
  const out: Fila = [];
  for (const p of sin) {
    const u = out[out.length - 1];
    const decimales =
      u &&
      /^[-\dhlI|]{1,6}[.,]$/.test(u.t) &&
      /^\d{2,4}$/.test(p.t) &&
      pegadas(u, p, 0.4);
    // «88» «,78»
    const centimos =
      u &&
      /^\d{1,5}$/.test(u.t) &&
      /^[.,]\d{2}$/.test(p.t) &&
      pegadas(u, p, 0.5);
    const letrasSueltas =
      u &&
      /^[A-ZÑ]+$/.test(u.t) &&
      /^[A-ZÑ]+[.,]?$/.test(p.t) &&
      (u.t.length <= 3 || p.t.length <= 3) &&
      pegadas(u, p, u.t.length <= 2 || p.t.length <= 2 ? 0.06 : 0.02);
    const titulo =
      u && /^n?\.?albaran$/.test(limpio(u.t + p.t)) && pegadas(u, p, 0.6);
    // «h» «o,» «00» → 10,00 · «28/09/202» «6»
    const cifras =
      u &&
      pegadas(u, p, 0.06) &&
      ((/^[\dhH|lI][\doO]{0,4}[.,]?[\doOpb]{0,3}$/.test(u.t + p.t) &&
        /\d|^[hH|][oO][.,]?$/.test(u.t + p.t)) ||
        (/^\d{1,2}\/\d{1,2}\/\d{1,3}$/.test(u.t) && /^\d{1,2}$/.test(p.t)));
    if (decimales || centimos || cifras || letrasSueltas || titulo)
      out[out.length - 1] = unir(u, p);
    else out.push(p);
  }
  // «h0,00», «20,po»: números pisados por la raya de la tabla
  return out.map((p) =>
    /^[\dhH|][\doO]{0,4}[.,][\doOpb]{2}$/.test(p.t) && !/^\d+[.,]\d+$/.test(p.t)
      ? {
          ...p,
          t: p.t.replace(/^[hH|]/, '1').replace(/[oOpb]/g, '0'),
        }
      : p,
  );
}

/** A qué altura debería estar la siguiente palabra de un renglón, según su pendiente. */
function siguiente(f: Fila, p: Palabra): number {
  const u = f[f.length - 1];
  const tramo = u.x1 - f[0].x0;
  if (f.length < 3 || tramo < alto(u) * 8) return medio(u);
  const n = f.length;
  const xs = f.map((w) => (w.x0 + w.x1) / 2);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = f.reduce((a, w) => a + medio(w), 0) / n;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const sxy = f.reduce((a, w, i) => a + (xs[i] - mx) * (medio(w) - my), 0);
  const m = Math.max(-0.04, Math.min(0.04, sxx ? sxy / sxx : 0));
  return medio(u) + m * ((p.x0 + p.x1) / 2 - (u.x0 + u.x1) / 2);
}

/** Palabras → renglones, siguiendo la pendiente si la foto está algo torcida. */
export function enFilas(palabras: Palabra[]): Fila[] {
  const filas: Fila[] = [];
  for (const p of [...palabras].sort((a, b) => a.x0 - b.x0)) {
    let mejor: Fila | null = null;
    let dist = Infinity;
    for (const f of filas) {
      const u = f[f.length - 1];
      if (p.x0 < u.x1 - alto(u)) continue;
      const d = Math.abs(medio(p) - medio(u));
      // Si la hoja está curvada, el renglón sigue su propia pendiente
      const d2 = Math.abs(medio(p) - siguiente(f, p));
      const h = Math.min(alto(p), alto(u));
      if ((d < h * 0.55 || (d2 < h * 0.5 && d < h * 0.85)) && d2 < dist) {
        dist = d2;
        mejor = f;
      }
    }
    if (mejor) mejor.push(p);
    else filas.push([p]);
  }
  return filas.map(juntar).sort((a, b) => medio(a[0]) - medio(b[0]));
}

const TITULOS: Array<[Tipo, RegExp]> = [
  [
    'ref',
    /^(referencia|ref|refer|referenc|codigo|cod|articulo|art|cod\.?articulo|cod\.?art|ref\.?articulo|n\.?articulo)\.?$/,
  ],
  [
    'desc',
    /^(denominacion|descripcion|decripcion|descrip|concepto|detalle|producto|designacion|material)\.?$/,
  ],
  [
    'cant',
    /^(cantidad|cant|cantid|uds|ud|unid|unidades|unds|und|servido|servida|entregado)\.?$/,
  ],
  ['dto', /^(descuentos?|dto|dtos|desc|dcto|%dto|dto%|%dtos|%desc)\.?$/],
  [
    'precio',
    /^(precio|p\.?v\.?p|pvp|tarifa|p\.?unit|p\.?unitario|p\.?neto|neto)\.?$/,
  ],
  ['importe', /^(importe|imp|total|subtotal|imp\.?linea|total\.?linea)\.?$/],
  ['iva', /^(iva|%iva|i\.v\.a)\.?$/],
  [
    'otro',
    /^(familia|fam|marca|almacen|alm|lote|pedido|fecha|bultos|ubicacion|linea|lin|pos|posicion|peso|agente)\.?$/,
  ],
];
const tipoTitulo = (w: string): Tipo | null => {
  const s = limpio(w).replace(/[ª]/g, '');
  return TITULOS.find(([, re]) => re.test(s))?.[0] ?? null;
};

function columnas(f: Fila): Columna[] {
  const out: Columna[] = [];
  for (const p of f) {
    const t = tipoTitulo(p.t);
    const u = out[out.length - 1];
    // «Imp. Línea», «Precio neto»: palabras pegadas del mismo título
    if (
      u &&
      p.x0 - u.x1 < alto(p) * 0.8 &&
      (!t ||
        t === u.tipo ||
        u.tipo === 'precio' ||
        u.tipo === 'importe' ||
        t === 'otro')
    ) {
      u.x1 = p.x1;
      continue;
    }
    if (t) out.push({ tipo: t, x0: p.x0, x1: p.x1 });
  }
  // «Código | Artículo»: la segunda es la descripción
  const refs = out.filter((c) => c.tipo === 'ref');
  if (refs.length > 1 && !out.some((c) => c.tipo === 'desc'))
    refs[refs.length - 1].tipo = 'desc';
  return out;
}

function cabecera(filas: Fila[]): { i: number; cols: Columna[] } | null {
  let mejor: { i: number; cols: Columna[]; n: number } | null = null;
  filas.forEach((f, i) => {
    const cols = columnas(f);
    const tipos = new Set(cols.map((c) => c.tipo));
    const texto = tipos.has('desc') || tipos.has('ref');
    const num =
      tipos.has('cant') || tipos.has('importe') || tipos.has('precio');
    if (!texto || !num) return;
    const n = [...tipos].filter((t) => t !== 'otro' && t !== 'iva').length;
    if (n >= 2 && (!mejor || n > mejor.n)) mejor = { i, cols, n };
  });
  return mejor;
}

const FIN =
  /\b(base imp|suma|b\.? ?imponible|b\.? imp|importe neto|total neto|neto total|suma y sigue|subtotal|importe bruto|total bruto|total albaran|importe total|total a pagar|forma de pago|observaciones|firma|recibi|conforme|total iva|i\.v\.a|portes)\b/;

const columnaDe = (p: Palabra, cols: Columna[]): Columna | null => {
  const cx = (p.x0 + p.x1) / 2;
  let mejor: Columna | null = null;
  let dist = Infinity;
  for (const c of cols) {
    // Distancia entre el número y el título: por el centro o por los bordes (según esté alineado)
    const d = Math.min(
      Math.abs(cx - (c.x0 + c.x1) / 2),
      Math.abs(p.x1 - c.x1),
      Math.abs(p.x0 - c.x0),
    );
    if (d < dist) {
      dist = d;
      mejor = c;
    }
  }
  return mejor;
};

type Num = {
  p: Palabra;
  v: number;
  col: Tipo | null;
  dec: boolean;
  ent: boolean;
};
type Cuenta = {
  puntos: number;
  cant: Num;
  precio: Num;
  importe: Num;
  dtos: Num[];
  div: number;
};

/** Busca qué número es la cantidad, el precio, los descuentos y el importe para que salga la cuenta. */
function cuenta(nums: Num[]): Cuenta | null {
  let mejor: Cuenta | null = null;
  const pts = (n: Num, t: Tipo) =>
    n.col === t ? 3 : n.col === null ? 0 : -1.5;
  for (const a of nums) {
    if (!a.dec && a.col !== 'importe') continue;
    for (const q of nums) {
      if (q === a || q.v === 0 || Math.abs(q.v) > 9999) continue;
      for (const pr of nums) {
        if (pr === a || pr === q || pr.v <= 0) continue;
        const resto = nums
          .filter(
            (n) => n !== a && n !== q && n !== pr && n.v > 0 && n.v <= 100,
          )
          .slice(0, 4);
        for (let mask = 0; mask < 1 << resto.length; mask++) {
          const dtos = resto.filter((_, k) => mask & (1 << k));
          const f = dtos.reduce((x, d) => x * (1 - d.v / 100), 1);
          for (const div of [1, 100]) {
            const r = (q.v * pr.v * f) / div;
            const margen = Math.max(0.011, (Math.abs(q.v) * 0.0051) / div);
            if (Math.abs(r - a.v) > margen || a.v === 0) continue;
            let s = 4 + pts(a, 'importe') + pts(q, 'cant') + pts(pr, 'precio');
            for (const d of dtos) s += d.col === 'dto' ? 2 : -2;
            // Números con valor sin usar: peor (si hay descuento tiene que contar)
            for (const n of resto)
              if (!dtos.includes(n) && n.col === 'dto') s -= 2;
            if (Number.isInteger(q.v)) s += 1;
            if (pr.dec) s += 0.5;
            if (a.p.x0 > pr.p.x0) s += 0.5;
            if (div === 100) s -= 3;
            if (!mejor || s > mejor.puntos)
              mejor = { puntos: s, cant: q, precio: pr, importe: a, dtos, div };
          }
        }
      }
    }
  }
  return mejor;
}

function lineaDe(f: Fila, cols: Columna[]): LineaAlbaran | null {
  const numericas = cols.filter((c) => !['ref', 'desc'].includes(c.tipo));
  const desc = cols.find((c) => c.tipo === 'desc');
  const ref = cols.find((c) => c.tipo === 'ref');
  // La zona de texto llega hasta la primera columna de números que venga después de la descripción
  const trasDesc = desc ? numericas.filter((c) => c.x0 > desc.x1) : [];
  const finTexto = trasDesc.length
    ? Math.min(...trasDesc.map((c) => c.x0))
    : Infinity;

  const hayPrecios = cols.some(
    (c) => c.tipo === 'precio' || c.tipo === 'importe',
  );
  const nums: Num[] = [];
  for (const p of f) {
    const v = numero(p.t);
    if (v === null) continue;
    const c = cols.length ? columnaDe(p, cols) : null;
    const sinPrecios = cols.length > 0 && !hayPrecios;
    const dec = /\d[.,]\d{2,4}-?$/.test(p.t.replace(/[€%]/g, ''));
    // Un número sin decimales metido en el texto (referencia o nombre) no es una cantidad
    if (
      c &&
      (!dec || sinPrecios) &&
      (c.tipo === 'ref' || c.tipo === 'desc' || c.tipo === 'otro')
    )
      continue;
    if (c && c.tipo === 'ref') continue;
    // «1.000» como cantidad suele ser 1 con tres decimales: se prueban las dos y decide la cuenta
    if (v >= 1000 && /^\d{1,3}\.\d{3}$/.test(p.t) && c?.tipo === 'cant')
      nums.push({
        p,
        v: v / 1000,
        col: 'cant',
        dec,
        ent: Number.isInteger(v / 1000),
      });
    nums.push({ p, v, col: c?.tipo ?? null, dec, ent: Number.isInteger(v) });
  }
  const k = cols.length > 0 && !hayPrecios ? null : cuenta(nums.slice(-9));
  const usados = new Set<Palabra>();
  let cantidad: number | null = null;
  let precio: number | null = null;
  let importe: number | null = null;
  let dto: number | null = null;
  if (k) {
    cantidad = k.cant.v;
    precio = Math.round((k.precio.v / k.div) * 10000) / 10000;
    importe = k.importe.v;
    dto = red((1 - k.dtos.reduce((x, d) => x * (1 - d.v / 100), 1)) * 100);
    [k.cant, k.precio, k.importe, ...k.dtos].forEach((n) => usados.add(n.p));
  } else {
    const en = (t: Tipo) => {
      const c = cols.find((x) => x.tipo === t);
      const d = (n: Num) =>
        c ? Math.abs((n.p.x0 + n.p.x1) / 2 - (c.x0 + c.x1) / 2) : 0;
      return nums.filter((n) => n.col === t).sort((a, b) => d(a) - d(b))[0];
    };
    cantidad = en('cant')?.v ?? null;
    precio = en('precio')?.v ?? null;
    importe = en('importe')?.v ?? null;
    // Importe ilegible: se calcula (la suma con la base dirá si está bien)
    if (importe === null && cantidad !== null && precio !== null)
      importe = red(cantidad * precio * (1 - (en('dto')?.v ?? 0) / 100));
    dto = en('dto')?.v ?? null;
    for (const t of ['cant', 'precio', 'importe', 'dto'] as Tipo[]) {
      const n = en(t);
      if (n) usados.add(n.p);
    }
  }
  // Sin cuentas ni columnas, un renglón suelto no es una línea
  if (cantidad !== null && Math.abs(cantidad) > 99_999 && !k) cantidad = null;
  // Sin precios y con la cantidad ilegible: si hay código y nombre en su sitio, se propone para rellenarla
  const codigo = f.find((p) => columnaDe(p, cols)?.tipo === 'ref');
  const sinCantidad =
    !hayPrecios &&
    !!desc &&
    cols.some((c) => c.tipo === 'cant') &&
    f.some((p) => columnaDe(p, cols)?.tipo === 'ref' && /\d{4}/.test(p.t)) &&
    !!codigo &&
    f.some((p) => /^[A-Za-z]{3}/.test(p.t) && p.x0 > codigo.x1);
  if (!k && ((cantidad === null && !sinCantidad) || !cols.length)) return null;

  const textos = f.filter((p) => {
    if (usados.has(p)) return false;
    const n = nums.find((x) => x.p === p);
    if (
      n &&
      (p.x0 >= finTexto - alto(p) || (hayPrecios && n.dec) || !cols.length)
    )
      return false;
    return p.x0 < finTexto || /[a-z]{3}/i.test(p.t);
  });
  let referencia = '';
  // Marcas a boli a la izquierda de la columna de referencias
  if (ref)
    while (
      textos.length > 1 &&
      textos[0].x1 <= ref.x0 &&
      !/\d/.test(textos[0].t) &&
      /\d/.test(textos[1].t)
    )
      textos.shift();
  const resto: Palabra[] = [];
  // Trozos separados por un hueco grande: cada uno es una columna
  const trozos: Fila[] = [];
  for (const p of textos) {
    const t = trozos[trozos.length - 1];
    if (t && p.x0 - t[t.length - 1].x1 <= alto(p) * 1.3) t.push(p);
    else trozos.push([p]);
  }
  const letra = trozos.findIndex(
    (t) => !t.every((p) => /\d/.test(p.t) || p.t.length <= 3),
  );
  if (letra >= 2) {
    // Varios códigos seguidos (familia | referencia | nombre): la referencia es la de su columna o, si no se ve el título, la más larga
    const codigos = trozos.slice(0, letra);
    const lejos = (t: Fila) =>
      ref
        ? Math.abs((t[0].x0 + t[t.length - 1].x1) / 2 - (ref.x0 + ref.x1) / 2)
        : -texto(t).length;
    const cerca = [...codigos].sort((a, b) => lejos(a) - lejos(b))[0];
    // «001 | 025001582»: el 001 es la posición, la referencia es la otra
    const largo = [...codigos].sort(
      (a, b) => texto(b).length - texto(a).length,
    )[0];
    referencia = texto(
      /^0*\d{1,3}$/.test(texto(cerca)) && texto(largo).length >= 5
        ? largo
        : cerca,
    );
    resto.push(...trozos.slice(letra).flat());
  } else if (ref) {
    const cerca = textos.filter((p) => columnaDe(p, cols)?.tipo === 'ref');
    const otras = textos.filter(
      (p) =>
        columnaDe(p, cols)?.tipo === 'otro' && p.x1 < (desc?.x0 ?? Infinity),
    );
    // La descripción suele empezar a la izquierda de su título: lo que sigue a la referencia y ya es texto va a la descripción
    const r: Palabra[] = [];
    const inicio = cerca[0];
    for (const p of cerca) {
      const u = r[r.length - 1];
      if (
        !u ||
        (p.x0 - u.x1 < alto(p) * 0.9 && (/\d/.test(p.t) || p.t.length <= 3))
      )
        r.push(p);
      else resto.push(p);
    }
    // «0 1544986»: una cifra suelta delante es una mancha
    if (r.length > 1 && /^\d$/.test(r[0].t) && /^\d{5,}$/.test(r[1].t))
      r.shift();
    if (inicio) referencia = r.map((p) => p.t).join(' ');
    for (const p of textos)
      if (!cerca.includes(p) && !otras.includes(p)) resto.push(p);
  } else {
    // Sin columna de referencia: el primer trozo con números que no sea una medida suelta
    const i = textos.findIndex((p) => /\d/.test(p.t) && p.t.length >= 3);
    const antes = textos.slice(0, i).some((p) => /[a-z]{4}/i.test(p.t));
    if (i >= 0 && !antes) referencia = textos[i].t;
    resto.push(...textos.filter((_, j) => !(i >= 0 && !antes && j <= i)));
  }
  resto.sort((a, b) => a.x0 - b.x0);
  // Lo escrito a boli detrás del nombre se lee mal: fuera
  const boli = resto.findIndex((p, i) => {
    const cola = resto.slice(i);
    return (
      i >= 2 &&
      // Una sola palabra floja («5 L.») puede ser impresa
      cola.length >= 2 &&
      cola[0].propio !== undefined &&
      cola[0].propio < 0.9 &&
      // Un paréntesis impreso se lee flojo y no es boli
      !resto.slice(0, i + 1).some((x) => x.t.includes('(')) &&
      cola.reduce((s, x) => s + (x.propio ?? 1), 0) / cola.length < 0.8 &&
      resto.slice(0, i).every((x) => (x.propio ?? 1) >= 0.9)
    );
  });
  if (boli > 0) resto.splice(boli);
  const descripcion = texto(resto)
    .replace(/^[-.·:|]+\s*/, '')
    // «4 , 8X200» y «3X2 . 5» son 4,8X200 y 3X2.5
    .replace(/(\d)\s*([.,])\s+(?=\d)/g, '$1$2')
    .replace(/(\d)\s+([.,])(?=\d)/g, '$1$2')
    .replace(/\s+"$/, '"')
    .trim();
  if (!referencia && !descripcion) return null;
  if (!/[a-z]{2}/i.test(descripcion) && !referencia) return null;
  return {
    referencia,
    descripcion,
    cantidad,
    precio,
    dto,
    importe,
    cuadra: !!k,
  };
}

function fechaDe(filas: Fila[]): string {
  const todas: Array<{ d: string; puntos: number }> = [];
  filas.forEach((f, i) => {
    const t = texto(f);
    for (const m of t.replace(/\s*([/.-])\s*/g, '$1').matchAll(
      // La segunda barra a veces se pierde: 24/112026
      /(?<!\d)(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2})|[/.,-]?(20\d{2}))(?!\d)/g,
    )) {
      const dia = Number(m[1]);
      const mes = Number(m[2]);
      const a = m[4] ?? `20${m[3]}`;
      if (dia < 1 || dia > 31 || mes < 1 || mes > 12 || Number(a) < 2020)
        continue;
      const cerca = limpio(`${t} ${i > 0 ? texto(filas[i - 1]) : ''}`);
      const puntos =
        (/fecha/.test(cerca) ? 2 : 0) -
        (/vencim|entrega|pedido/.test(limpio(t)) ? 1 : 0);
      todas.push({
        d: `${a}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`,
        puntos,
      });
    }
  });
  return todas.sort((a, b) => b.puntos - a.puntos)[0]?.d ?? '';
}

/** Lo que hay debajo (o a la derecha) de un título. */
export function valorDe(
  filas: Fila[],
  i: number,
  x0: number,
  x1: number,
  margen: number,
): Palabra[] {
  for (const f of filas.slice(i + 1, i + 4)) {
    const v = f.filter((p) => p.x1 > x0 - margen && p.x0 < x1 + margen);
    if (v.length) return v;
  }
  return [];
}

function numeroAlbaran(filas: Fila[]): string {
  const esNum = (s: string) =>
    /\d{2}/.test(s) &&
    !/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(s) &&
    // Ni un CIF (debajo de «ALBARÁN» suele venir el del cliente)
    !/^[A-HJNP-SUVW]-?\d{8}$/.test(s);
  // Primero, el que lo pone en el mismo renglón («N.º de albarán 01/0/140911»); si no, debajo del título
  for (let i = 0; i < filas.length; i++) {
    const f = filas[i];
    const k = f.findIndex(
      (p) =>
        /albaran|albar/.test(limpio(p.t)) && !/albaranes/.test(limpio(p.t)),
    );
    if (k < 0 || /total/.test(limpio(texto(f)))) continue;
    // «Albarán Nº: A-12345» en el mismo renglón
    const der: string[] = [];
    let prev = f[k];
    for (const p of f.slice(k)) {
      const t = p === f[k] ? p.t.replace(/^.*albar[aá]n[^\w]*/i, '') : p.t;
      if (p !== f[k] && p.x0 - prev.x1 > alto(p) * 5) break;
      prev = p;
      const s = t
        .replace(/^(n[º°o.]*|num\.?|numero|de|entrega)[:.]?$/i, '')
        .replace(/^n[º°][.:]?/i, '')
        .replace(/^[:.]+/, '');
      if (
        !s ||
        /^(de|entrega|cliente|albar[aá]n|n[uú]mero|num|n|no|n[º°o])[.:]*$/i.test(
          s,
        )
      )
        continue;
      if (!/[\dA-Z/-]/.test(s) || /^[A-Z]?[a-zá-ú]{3,}/.test(s)) break;
      der.push(s);
    }
    if (der.some(esNum)) {
      const h = der.findIndex(esNum);
      // «2026 | 7410»: el año y el número en dos casillas
      const dos = /^20\d\d$/.test(der[h]) && /^\d{2,}$/.test(der[h + 1] ?? '');
      return der.slice(0, h + (dos ? 2 : 1)).join(' ');
    }
  }
  for (let i = 0; i < filas.length; i++) {
    const f = filas[i];
    const k = f.findIndex(
      (p) =>
        /albaran|albar/.test(limpio(p.t)) && !/albaranes/.test(limpio(p.t)),
    );
    if (k < 0 || /total/.test(limpio(texto(f)))) continue;
    // Título con el número debajo
    const ini = f.slice(0, k + 1);
    let x0 = f[k].x0;
    for (
      let j = ini.length - 2;
      j >= 0 && ini[j + 1].x0 - ini[j].x1 < alto(ini[j]) * 1.2;
      j--
    )
      x0 = ini[j].x0;
    // El primer renglón de debajo que tenga un número (no un CIF ni una fecha)
    for (let j = i; j < Math.min(filas.length - 1, i + 8); j++) {
      const v = valorDe(
        filas.slice(0, j + 2),
        j,
        x0,
        f[k].x1,
        alto(f[k]) * 0.8,
      ).filter((p) => !/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(p.t));
      if (v.length && medio(v[0]) - medio(f[k]) > alto(f[k]) * 7) break;
      const ini = v.findIndex(
        (p) => esNum(p.t) || /^[A-Z]{1,3}\d{0,3}$/.test(p.t),
      );
      const num = v
        .slice(Math.max(0, ini))
        .filter((p) => !/^albar[aá]n$/i.test(p.t));
      if (num.some((p) => esNum(p.t))) return texto(num).trim();
    }
  }
  // Casilla «Albarán» con el número unos renglones más abajo («Número de entrega»)
  const todas = filas.flat();
  for (const t of todas.filter((p) => /^albaran$/.test(limpio(p.t)))) {
    const v = todas
      .filter(
        (p) =>
          /^\d{6,}$/.test(p.t) &&
          p.y0 > t.y0 &&
          p.y0 - t.y0 < alto(t) * 6 &&
          p.x0 < t.x1 &&
          p.x1 > t.x0,
      )
      .sort((a, b) => a.y0 - b.y0)[0];
    if (v) return v.t;
  }
  return '';
}

const CIF =
  /(?<![A-Z0-9])(?:ES[-. ]?)?([ABCDEFGHJNPQRSUVW][-. ]?\d{2}[. ]?\d{3}[. ]?\d{3}|\d{8}-?[A-Z])(?![A-Z0-9])/g;
const cifLimpio = (s: string) => s.replace(/[^A-Z0-9]/gi, '').toUpperCase();

function proveedorDe(filas: Fila[]): { nombre: string; cif: string } {
  let cif = '';
  for (const f of filas) {
    for (const p of f) {
      for (const m of p.t.toUpperCase().matchAll(CIF)) {
        const c = cifLimpio(m[1]);
        if (c !== CIF_MALU && !cif && cifReal(c)) cif = c;
      }
    }
  }
  if (!cif)
    for (const f of filas) {
      const m = [...texto(f).toUpperCase().matchAll(CIF)]
        .map((x) => cifLimpio(x[1]))
        .find((c) => c !== CIF_MALU && cifReal(c));
      if (m) {
        cif = m;
        break;
      }
    }
  const nombre = conCorreo(filas, nombreProveedor(filas));
  return { nombre, cif: cif || cifSinLetra(filas, nombre) };
}

/** Palabras que llevan muchos proveedores: no sirven para distinguirlos. */
export const GENERICAS =
  /^(comercial|recambios?|suministros|talleres|taller|distribuciones|distribucion|distribuidora|grupo|electro|auto|autos|automocion|hermanos|hnos|industrial|industriales|industria|accesorios|repuestos|almacenes|servicios|sociedad|limitada|anonima|espana|iberica|talavera|toledo|madrid)$/;

/** Logo «BOYBOR, S.L.» y correo «info@comercialboybor.com» → COMERCIAL BOYBOR, S.L. */
function conCorreo(filas: Fila[], nombre: string): string {
  const w = igualar(nombre.split(/[,\s]/)[0]);
  if (w.length < 4) return nombre;
  for (const p of filas.flat()) {
    const dominio = /(?:@|www\.)([a-z0-9-]+)\./i.exec(p.t)?.[1];
    const d = dominio ? igualar(dominio) : '';
    if (!dominio || !d.endsWith(w) || d === w) continue;
    const antes = dominio.slice(0, d.length - w.length).toLowerCase();
    if (GENERICAS.test(antes)) return `${antes.toUpperCase()} ${nombre}`;
  }
  // «TODOPRESIONTALAVERA» y todopresion@gmail.com → TODOPRESION TALAVERA
  for (const p of filas.flat()) {
    const cuenta = /([a-z0-9]{5,})@/i.exec(p.t.replace(/^.*:/, ''))?.[1];
    const [uno, ...mas] = nombre.split(/(?=,|\s)/);
    if (
      cuenta &&
      uno.length >= cuenta.length + 4 &&
      igualar(uno).startsWith(igualar(cuenta))
    )
      return `${uno.slice(0, cuenta.length)} ${uno.slice(cuenta.length)}${mas.join('')}`;
  }
  return nombre;
}

/** El dígito de control de un CIF de empresa (los 7 primeros números dan el 8.º). */
export function cifValido(n: string) {
  let s = 0;
  for (let i = 0; i < 7; i++) {
    const d = Number(n[i]);
    const x = i % 2 === 0 ? d * 2 : d;
    s += x > 9 ? x - 9 : x;
  }
  return (10 - (s % 10)) % 10 === Number(n[7]);
}

/** CIF o NIF con su control bien: si no, es un número cualquiera o está mal leído. */
function cifReal(c: string) {
  const dni = /^(\d{8})([A-Z])$/.exec(c);
  if (dni) return 'TRWAGMYFPDXBNJZSQVHLCKE'[Number(dni[1]) % 23] === dni[2];
  return cifValido(c.slice(1));
}

/** «C.I.F. nº 45017845»: si la letra no se lee, sale del tipo de empresa (S.L. → B, S.A. → A). */
function cifSinLetra(filas: Fila[], nombre: string): string {
  const letra = /, S\.A\./.test(nombre)
    ? 'A'
    : /, S\.L\./.test(nombre)
      ? 'B'
      : '';
  for (const f of filas) {
    const t = texto(f).toUpperCase();
    // «C.I.F. nº 45017845» o, sin título, «B - 45023074» (la B a veces se lee 8)
    const m =
      /C\.?\s?[I1L]\.?\s?F\D{0,12}?(?:[A-Z8]?\s?)?(\d{8})(?!\d)/.exec(t) ??
      /(?<![A-Z0-9])[AB8] ?- ?(\d{8})(?!\d)/.exec(t);
    const suelta = /(?<![A-Z0-9])([AB8]) ?- ?\d{8}(?!\d)/.exec(t)?.[1];
    if (m && cifValido(m[1]) && `B${m[1]}` !== CIF_MALU)
      return (letra || (suelta === '8' ? 'B' : (suelta ?? ''))) + m[1];
  }
  return '';
}

/** Teléfonos y correos de la hoja (menos los del taller): sirven para reconocer al proveedor la próxima vez. */
export function marcas(hoja: Hoja): string[] {
  const out = new Set<string>();
  for (const f of enFilas(hoja.palabras)) {
    const t = texto(f);
    for (const m of t.matchAll(/[\w.-]+@([\w-]+\.[a-z.]{2,})/gi))
      out.add(m[1].toLowerCase());
    for (const m of t
      .replace(/(\d)[ .](?=\d)/g, '$1')
      .matchAll(/(?<!\d)([6789]\d{8})(?!\d)/g))
      out.add(m[1]);
  }
  for (const m of [
    '925826518',
    '925851017',
    '671509340',
    'hotmail.com',
    'gmail.com',
  ])
    out.delete(m);
  return [...out].slice(0, 30);
}

/** Para comparar palabras leídas de una foto (l, i y 1 se confunden). */
export const igualar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[l1|]/g, 'i')
    .replace(/0/g, 'o')
    .replace(/[^a-z0-9]/g, '');

const FORMA =
  /(?:^|[,.\s])(S\.?\s?L\.?(?:\s?U\.?)?|S\.?\s?A\.?(?:\s?U\.?)?|S\.?\s?C\.?(?:\s?A\.?)?|C\.?\s?B\.?|s\.\s?l\.(?:\s?u\.)?|s\.\s?a\.(?:\s?u\.)?|s\.l|s\.a|(?<=,\s?)(?:sl|sa|slu|sau))(?![A-Za-z])/;
const TITULAR =
  /^(albaran|factura|copia|original|nota|entrega|pedido|cliente|proforma|presupuesto|duplicado)/;

/**
 * El nombre del proveedor: «Empresa, S.L.» o, si no, el logo. Gana el que más veces sale en la hoja
 * (el transportista sale una vez; el proveedor, en el logo, el pie, el correo…).
 */
function nombreProveedor(filas: Fila[]): string {
  const palabras = filas.flat();
  if (!palabras.length) return '';
  const abajo = Math.max(...palabras.map((p) => p.y1));
  const altos = palabras.map(alto).sort((a, b) => a - b);
  const normal = altos[Math.floor(altos.length / 2)];
  const hoja = palabras.map((p) => igualar(p.t));
  const veces = (nombre: string) => {
    const w = nombre
      .split(/\s+/)
      .map(igualar)
      .sort((a, b) => b.length - a.length)[0];
    return w.length >= 4 ? hoja.filter((h) => h.includes(w)).length : 1;
  };
  const logos = palabras.filter(
    (p) =>
      p.y0 < abajo * 0.3 &&
      alto(p) > normal * 1.8 &&
      /[A-Za-z]{4}/.test(p.t) &&
      !TITULAR.test(limpio(p.t)),
  );
  // «Rigicol» en el logo y FRIGICOLL tres veces en el texto: vale la del texto
  const masRepetida = (logo: string) => {
    const n = new Map<string, number>();
    for (const p of palabras) {
      const w = p.t.replace(/[^A-Za-zÀ-ÿ]/g, '');
      if (igualar(w).includes(igualar(logo)) && w.length <= logo.length + 3)
        n.set(w.toUpperCase(), (n.get(w.toUpperCase()) ?? 0) + 1);
    }
    const w = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? logo.toUpperCase();
    return w.charAt(0) + w.slice(1).toLowerCase();
  };
  const candidatos: Array<{ nombre: string; puntos: number }> = [];
  for (const f of filas) {
    let trozo: Fila = [];
    const trozos: Fila[] = [];
    for (const p of f) {
      const u = trozo[trozo.length - 1];
      if (u && p.x0 - u.x1 > alto(p) * 1.5) {
        trozos.push(trozo);
        trozo = [];
      }
      trozo.push(p);
    }
    if (trozo.length) trozos.push(trozo);
    for (const t of trozos) {
      // «S.1.» es S.L. mal leído
      const s = texto(t)
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/ S\.1\.?$/, ' S.L.')
        .replace(/(?:,\s?|\s)S\.\.$/, ', S.L.')
        // «JUCARS.L.»: el tipo de empresa pegado al nombre
        .replace(/([A-ZÁÉÍÓÚÑ]{4,})(S\.\s?[LA]\.)(?=$|\s)/, '$1 $2');
      const m = FORMA.exec(s);
      // «CLIENTE: … S.L.» es para quién es la pieza, no quién la vende
      if (!m || /MALU\b|\bcliente ?:/i.test(s)) continue;
      // Hacia atrás desde la forma: solo las palabras del nombre («…contactar con TDN S A» → TDN)
      const antes = s.slice(0, m.index).split(' ').filter(Boolean);
      const nombre: string[] = [];
      while (antes.length && nombre.length < 6) {
        const w = antes[antes.length - 1];
        const enlace = /^(y|e|de|del|la|el|los)$/.test(w);
        if (!/^[A-ZÁÉÍÓÚÑ0-9&(]/.test(w) && !(enlace && nombre.length)) break;
        nombre.unshift(antes.pop()!);
      }
      while (nombre.length && /^[a-z]+$/.test(nombre[0])) nombre.shift();
      let n = nombre.join(' ').replace(/[,.\s]+$/, '');
      // «TALAVERA, S.L.» solo dice la ciudad: el nombre empieza en el renglón de encima
      if (n && n.split(' ').every((w) => GENERICAS.test(limpio(w)))) {
        const encima = palabras
          .filter(
            (p) =>
              /^[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ.]{3,}$/.test(p.t) &&
              p.y0 < t[0].y0 &&
              t[0].y0 - p.y1 < alto(t[0]) * 0.8 &&
              p.x0 < t[t.length - 1].x1 &&
              p.x1 > t[0].x0 - alto(t[0]) * 3,
          )
          .sort((a, b) => a.x0 - b.x0);
        n = [...encima.map((p) => p.t), n].join(' ');
      }
      if (!/[A-Za-zÁÉÍÓÚÑ]{3}/.test(n)) continue;
      let puntos = 3 + Math.min(4, veces(n) - 1);
      if (t[0].y0 < abajo * 0.3) puntos += 1;
      if (logos.some((l) => igualar(n).includes(igualar(l.t)))) puntos += 2;
      if (
        /contact|transport|agencia|portes|envio/.test(limpio(antes.join(' ')))
      )
        puntos -= 4;
      if (/reg\.? ?merc|inscr|registr/.test(limpio(s))) puntos -= 4;
      const forma =
        m[1]
          .replace(/[^A-Z]/gi, '')
          .toUpperCase()
          .split('')
          .join('.') + '.';
      // «FERRETERiA»: una letra suelta en minúscula es un fallo de lectura
      if (n.replace(/[^a-zà-ÿ]/g, '').length <= 1) n = n.toUpperCase();
      candidatos.push({ nombre: `${n}, ${forma}`, puntos });
    }
  }
  // Si no hay otra cosa, el nombre del correo o la web
  for (const p of palabras) {
    const correo = /([a-z0-9.-]{5,})@([a-z0-9-]{4,})\./i.exec(
      p.t.replace(/^.*:/, ''),
    );
    // «todopresion@gmail.com»: el nombre está delante de la arroba
    const d =
      correo && /^(gmail|hotmail|yahoo|outlook)$/i.test(correo[2])
        ? correo[1].toLowerCase()
        : /(?:@|www\.)([a-z0-9-]{4,})\./i.exec(p.t)?.[1]?.toLowerCase();
    if (
      !d ||
      /^(gmail|hotmail|yahoo|outlook|telefonica|aepd)$/.test(d) ||
      /malu/.test(d)
    )
      continue;
    const g = [
      'comercial',
      'recambios',
      'suministros',
      'distribuciones',
      'grupo',
      'electro',
    ].find((x) => d.startsWith(x) && d.length > x.length + 2);
    const n = g ? `${g} ${d.slice(g.length)}` : d;
    candidatos.push({ nombre: n.toUpperCase().replace(/-/g, ' '), puntos: 1 });
  }
  for (const l of logos)
    candidatos.push({
      nombre: masRepetida(l.t),
      puntos: 2 + Math.min(3, veces(l.t) - 1),
    });
  return (
    candidatos
      .filter((c) => c.puntos > 0)
      .sort((a, b) => b.puntos - a.puntos)[0]?.nombre ?? ''
  );
}

/**
 * Lo escrito a boli junto a la referencia («NO X28999974») se quita: si la mayoría de referencias
 * del albarán tienen la misma forma (8 cifras, por ejemplo), en las demás se busca esa forma.
 */
function limpiarReferencias(lineas: LineaAlbaran[]) {
  const forma = (r: string) =>
    r
      .replace(/\s/g, '')
      .replace(/\d/g, '9')
      .replace(/[A-Za-z]/g, 'A');
  for (const l of lineas) {
    // «000010 1381-90030300 PAPEL…»: la primera es la posición (SAP); la referencia es la segunda
    const [cod, ...demas] = l.descripcion.split(' ');
    if (
      /^0{2,}\d{1,3}0$/.test(l.referencia) &&
      demas.length &&
      /\d{4}/.test(cod)
    ) {
      l.referencia = cod;
      l.descripcion = demas
        .join(' ')
        .replace(/(\s+[A-Z]{2})?\s+(PCE|PCS)\.?$/, '')
        .trim();
    }
  }
  const cuenta = new Map<string, number>();
  for (const l of lineas)
    if (l.referencia)
      cuenta.set(
        forma(l.referencia),
        (cuenta.get(forma(l.referencia)) ?? 0) + 1,
      );
  const [comun, n] = [...cuenta].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  const varias = n >= 3 && n >= lineas.length / 2 && comun.length >= 5;
  const re = new RegExp(
    `${comun
      .replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')
      .replace(/9/g, '\\d')
      .replace(/A/g, '[A-Za-z]')}$`,
  );
  for (const l of lineas) {
    if (varias && forma(l.referencia) !== comun) {
      const m = re.exec(l.referencia.replace(/\s/g, ''));
      if (m) l.referencia = m[0];
    }
    // «988185 -* PUERTA…»: el nombre no repite la referencia
    const [w, ...r] = l.descripcion.split(' ');
    const pre = /^([A-Z0-9]{4,})[-*.:°]*(.*)$/i.exec(w);
    if (
      pre &&
      /\d/.test(pre[1]) &&
      r.length &&
      l.referencia.replace(/\W/g, '').includes(pre[1])
    )
      l.descripcion =
        [pre[2], ...r]
          .join(' ')
          .replace(/^[-*.:°"'\s]+/, '')
          .trim() || l.descripcion;
  }
}

function totales(filas: Fila[], desde: number, sumaLineas: number) {
  // Abono: todo va en negativo (a veces la foto pierde algún «-»). Se hacen las cuentas sin signo y se pone al final.
  const abono = sumaLineas < 0;
  const suma = Math.abs(sumaLineas);
  let base: number | null = null;
  let iva: number | null = null;
  let total: number | null = null;
  const nums = filas
    .slice(desde)
    .flat()
    .map((p) => ({ p, v: numero(p.t) }))
    .filter(
      (n): n is { p: Palabra; v: number } =>
        n.v !== null && /[.,]\d{2}/.test(n.p.t),
    )
    .map((n) => (abono ? { p: n.p, v: Math.abs(n.v) } : n));
  // Base + IVA = total: se busca el trío que cuadra (mejor si la base es la suma de las líneas)
  const sinIva = filas
    .slice(desde)
    .some((f) =>
      /(?<![\d.,])0(?:[.,]00)?\s*%\s*[i1l]?\.?v\.?a/i.test(texto(f)),
    );
  let puntos = -0.5;
  for (const b of nums)
    for (const t of nums) {
      if (b === t || t.v < b.v) continue;
      // Sin IVA solo si lo pone: «0 % I.V.A.» y la base y el total iguales
      for (const tipo of sinIva ? [21, 10, 4, 0] : [21, 10, 4]) {
        const cuota = red((b.v * tipo) / 100);
        if (b.v <= 0 || Math.abs(b.v + cuota - t.v) > 0.021) continue;
        const i = nums.find(
          (n) => n !== b && n !== t && Math.abs(n.v - cuota) <= 0.011,
        );
        const s =
          (i ? 2 : 0) +
          (Math.abs(b.v - suma) < 0.06 ? 3 : suma > 0 ? -3 : 0) +
          (tipo === 21 ? 1 : 0) +
          t.v / 1e7;
        if (s > puntos) {
          puntos = s;
          base = b.v;
          iva = i?.v ?? cuota;
          total = t.v;
        }
      }
    }
  if (base === null) {
    const b = nums.find((n) => Math.abs(n.v - suma) < 0.011);
    if (b && suma > 0) base = b.v;
  }
  // «21 % I.V.A. SOBRE 0,96»: con la base y el tipo impresos, la cuota y el total salen de la cuenta
  if (base !== null && total === null) {
    const todas = filas.slice(desde).flat();
    const sobre = todas.find(
      (p, i) =>
        /sobre/i.test(p.t) &&
        /[i1l]\.?v\.?a\.?\s?sobre/i.test(
          `${todas[i - 1]?.t ?? ''} ${p.t}`.replace(/\s+(?=sobre)/i, ''),
        ),
    );
    const tipo =
      sobre &&
      todas
        .filter(
          (p) =>
            /^(21|10|4)([.,]00)?$/.test(p.t) &&
            p.x1 < sobre.x1 &&
            Math.abs(medio(p) - medio(sobre)) < alto(sobre) * 1.5,
        )
        .map((p) => numero(p.t))[0];
    if (tipo) {
      iva = red((base * tipo) / 100);
      total = red(base + iva);
    }
  }
  if (abono && base !== null) {
    base = -base;
    if (iva !== null) iva = -iva;
    if (total !== null) total = -total;
  }
  return { base, iva, total };
}

/** Dónde empieza el nombre de la pieza en su renglón. */
function inicioNombre(f: Fila, l: LineaAlbaran): number | null {
  const w = l.descripcion.split(' ')[0];
  return w.length > 1 ? (f.find((p) => p.t === w)?.x0 ?? null) : null;
}

/** El renglón de debajo sigue el nombre: empieza justo donde él, con la misma letra y sin datos del pedido. */
function sigueNombre(f: Fila, u: { alto: number; x: number | null }): boolean {
  const t = texto(f);
  return (
    u.x !== null &&
    Math.abs(f[0].x0 - u.x) < u.alto * 0.8 &&
    alto(f[0]) > u.alto * 0.75 &&
    alto(f[0]) < u.alto * 1.3 &&
    f[f.length - 1].x1 - f[0].x0 < u.alto * 22 &&
    !/[:#]|pedido|origen|origin|albaran|lote|n\.? ?serie|entrega/i.test(
      limpio(t) + t.replace(/[^:#]/g, ''),
    )
  );
}

/** Portes, embalajes, gastos…: se pagan, pero no van al inventario. */
export const noEsPieza = (descripcion: string) =>
  /^(portes?|transportes?|envios?|gastos?|embalajes?|envases?|cargos? (de|por|en) \w+)\b|^(cargos?|total|importe) portes?\b|\bportes\b/.test(
    limpio(descripcion),
  );

/** Los importes que hay junto a «Portes» (a la derecha o debajo). */
function importesPortes(filas: Fila[], desde: number): number[] {
  const out: number[] = [];
  for (let i = desde; i < filas.length; i++) {
    const f = filas[i];
    const t = limpio(texto(f));
    if (/pagad|debid|franco|incluid/.test(t)) continue;
    const k = f.findIndex((p) => /^portes?[.:]?$/.test(limpio(p.t)));
    const otro =
      k < 0 &&
      /\b(cargo|gastos?) (de|por) (envio|transporte|embalaje)\b/.test(t);
    if (k < 0 && !otro) continue;
    const de = (ps: Palabra[]) =>
      ps
        .filter((p) => /\d[.,]\d{2}/.test(p.t) && !p.t.includes('%'))
        .map((p) => Math.abs(numero(p.t) ?? 0))
        .filter((v) => v > 0);
    const derecha = de(f.slice(Math.max(k, 0)));
    const palabra = k >= 0 ? f[k] : null;
    out.push(
      ...derecha,
      ...(palabra && !derecha.length
        ? // El importe de la casilla puede quedar algo a la derecha de su título
          de(
            [...(filas[i + 1] ?? [])]
              .map((p) => ({
                p,
                d: Math.max(p.x0 - palabra.x1, palabra.x0 - p.x1, 0),
              }))
              .filter(
                (x) => x.d < alto(palabra) * 2 && /\d[.,]\d{2}/.test(x.p.t),
              )
              .sort((x, y) => x.d - y.d)
              .slice(0, 1)
              .map((x) => x.p),
          )
        : []),
    );
  }
  return [...new Set(out)];
}

/** Totales y, si la base es la suma de las piezas más los portes, la línea de portes. */
function conPortes(
  filas: Fila[],
  desde: number,
  suma: number,
  lineas: LineaAlbaran[],
) {
  const t = totales(filas, desde, suma);
  const casa = (x: { base: number | null }, s: number) =>
    x.base !== null && Math.abs(x.base - s) < 0.06;
  if (!casa(t, suma) && suma !== 0)
    for (const v of importesPortes(filas, desde)) {
      const con = red(suma + Math.sign(suma) * v);
      const t2 = totales(filas, desde, con);
      if (!casa(t2, con)) continue;
      const porte: LineaAlbaran = {
        referencia: '',
        descripcion: 'Portes',
        cantidad: Math.sign(suma),
        precio: v,
        dto: 0,
        importe: Math.sign(suma) * v,
        cuadra: true,
      };
      return { lineas: [...lineas, porte], ...t2 };
    }
  return { lineas, ...t };
}

/**
 * Albarán de SAP (Aumovio, VDO…): «000010 2910003586700 DL4G Live Fast Package V2 LT 1 PCE 532,5 G».
 * Se reconoce por la posición y por la medida, aunque no se lean los títulos (van sobre fondo oscuro).
 */
function lineaSap(f: Fila): LineaAlbaran | null {
  if (f.length < 4 || !/^0{2,}\d{1,3}0$/.test(f[0].t)) return null;
  const referencia = f[1].t.replace(/[.,]+$/, '');
  if (!/\d{4}/.test(referencia)) return null;
  const k = f.findIndex(
    (p, i) => i > 1 && /^\d*(pce|pcs?|st|pza?s?|un|uds?)\.?$/i.test(p.t),
  );
  if (k < 0) return null;
  const pegada = /^(\d+)[a-z]/i.exec(f[k].t);
  const n = pegada ? Number(pegada[1]) : numero(f[k - 1].t);
  if (n === null || !Number.isInteger(n) || n <= 0) return null;
  const nombre = f.slice(2, pegada ? k : k - 1);
  // El país de origen va en su columna, separado
  const u = nombre[nombre.length - 1];
  if (nombre.length > 1 && /^[A-Z]{2}$/.test(u.t)) {
    const v = nombre[nombre.length - 2];
    if (u.x0 - v.x1 > alto(u) * 1.5) nombre.pop();
  }
  return {
    referencia,
    descripcion: texto(nombre).trim(),
    cantidad: n,
    precio: null,
    dto: null,
    importe: null,
    cuadra: false,
  };
}

function lineasSap(filas: Fila[]): LineaAlbaran[] {
  const out: LineaAlbaran[] = [];
  filas.forEach((f, i) => {
    const l = lineaSap(f);
    if (!l) return;
    out.push(l);
    // El nombre puede seguir justo debajo, en su columna
    const ini = f.find((p, k) => k > 1 && l.descripcion.startsWith(p.t));
    if (!ini) return;
    const debajo = filas
      .slice(i + 1, i + 3)
      .flat()
      .filter(
        (p) =>
          medio(p) - medio(ini) > alto(ini) * 0.4 &&
          medio(p) - medio(ini) < alto(ini) * 1.3,
      );
    const k = debajo.findIndex(
      (p) => Math.abs(p.x0 - ini.x0) < alto(ini) * 0.6,
    );
    if (k >= 0 && /[A-Za-z]{3}/.test(debajo[k].t))
      l.descripcion = `${l.descripcion} ${debajo[k].t}`;
  });
  return out;
}

export function parseAlbaran(hoja: Hoja): Albaran {
  const filas = enFilas(hoja.palabras);
  const cab = cabecera(filas);
  const ini = cab ? cab.i + 1 : 0;
  const lineas: LineaAlbaran[] = [];
  let fin = filas.length;
  let ultima: { y: number; alto: number; x: number | null } | null = null;
  for (let i = ini; i < filas.length; i++) {
    const f = filas[i];
    const t = limpio(texto(f));
    const l = lineaDe(f, cab?.cols ?? []);
    // «CARGO DE PORTES 1,000 18,00 18,00» es una línea más; «Portes» en el pie, no
    const porte = !!l && l.cuadra && noEsPieza(l.descripcion);
    if (FIN.test(t) && !porte && (cab || lineas.length)) {
      fin = i;
      break;
    }
    // Un hueco grande después de las líneas: se acabó la tabla
    if (ultima && medio(f[0]) - ultima.y > ultima.alto * 6) {
      fin = i;
      break;
    }
    if (l) {
      lineas.push(l);
      ultima = { y: medio(f[0]), alto: alto(f[0]), x: inicioNombre(f, l) };
    } else if (cab && ultima && lineas.length) {
      // Renglón de texto justo debajo, en la columna de la descripción: sigue el nombre
      const d = cab.cols.find((c) => c.tipo === 'desc');
      const u = lineas[lineas.length - 1];
      const cerca = medio(f[0]) - ultima.y < ultima.alto * 1.9;
      if (
        d &&
        cerca &&
        texto(f).length > 4 &&
        // Lo escrito a mano se lee mal: no se añade al nombre
        f.every((p) => p.seguro > 0.9) &&
        ((u.descripcion.length < 12 &&
          f.every((p) => columnaDe(p, cab.cols)?.tipo === 'desc')) ||
          sigueNombre(f, ultima))
      )
        u.descripcion = `${u.descripcion} ${texto(f)}`
          .replace(/\s+"$/, '"')
          .trim();
    }
  }
  // Los pesos («0,001 KG 0,001 KG») no son precios: solo los hay si se ven sus columnas
  const sap = cab?.cols.some((c) => c.tipo === 'precio' || c.tipo === 'importe')
    ? []
    : lineasSap(filas);
  if (sap.length) lineas.splice(0, lineas.length, ...sap);
  // Sin precios: si las demás llevan referencia, un renglón sin ella es texto («Custom Code: 82060000»)
  if (lineas.some((l) => /\d/.test(l.referencia) && l.importe === null)) {
    const con = lineas.filter(
      (l) => /\d/.test(l.referencia) || l.importe !== null,
    );
    lineas.splice(0, lineas.length, ...con);
  }
  // Si las cuentas salen, un renglón sin precio ni importe es texto del pie
  if (lineas.some((l) => l.cuadra)) {
    const buenas = lineas.filter(
      (l) =>
        l.cuadra ||
        ((l.precio !== null || l.importe !== null) &&
          /\d{4}/.test(l.referencia)),
    );
    lineas.splice(0, lineas.length, ...buenas);
  }
  limpiarReferencias(lineas);
  const suma = red(lineas.reduce((s, l) => s + (l.importe ?? 0), 0));
  return {
    proveedor: proveedorDe(filas),
    numero: numeroAlbaran(filas),
    fecha: fechaDe(filas),
    ...conPortes(filas, fin === filas.length ? ini : fin, suma, lineas),
  };
}
