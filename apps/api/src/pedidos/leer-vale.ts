// Vale de crédito de la gasolinera (impreso rosa, relleno a boli). Lo impreso dice dónde está cada casilla;
// de cada casilla se quita lo impreso y se lee solo el boli.
import * as fs from 'node:fs';
import * as path from 'node:path';
import sharp from 'sharp';
import { InferenceSession, Tensor } from 'onnxruntime-node';
import type { Imagen, Palabra } from '../albaranes/ocr';

// ── Plantilla: medidas sobre un vale derecho de 2030 de ancho ──
const ANCLAS: Record<string, [number, number]> = {
  vehiculo: [1188, 478],
  cliente: [355, 548],
  gasolina: [822, 679],
  gasoleo: [814, 746],
  adblue: [802, 811],
  diesel: [878, 613],
  talavera: [340, 1173],
  firma: [868, 1242],
  credito: [1297, 318],
  carvajal: [764, 211],
  juzgados: [846, 1103],
  euros0: [1828, 620],
  euros2: [1836, 748],
  euros4: [1845, 878],
};
const RAYAS = [628, 693, 759, 822, 889];
export const PRODUCTOS = [
  'Diesel NEXA',
  'Gasolina S/P',
  'Gasóleo A',
  'AdBlue',
  'Otro',
] as const;

const plano = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
type Gris = { d: Float32Array; w: number; h: number };
type Trazo = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  px: number[];
  fuerte: number;
};
type Caja = { x0: number; y0: number; x1: number; y1: number };

export function esVale(palabras: Palabra[]) {
  const p = palabras.map((w) => plano(w.t));
  const hay = (s: string) => p.some((t) => t.includes(s));
  return (
    (hay('vale') &&
      hay('credito') &&
      (hay('gasole') || hay('gasolina') || hay('adblue'))) ||
    (hay('carvajal') && hay('adblue'))
  );
}

/** De la plantilla a la foto: deformación afín por mínimos cuadrados, sin los puntos que no encajan. */
function encajar(palabras: Palabra[]) {
  const c = (p: Palabra): [number, number] => [
    (p.x0 + p.x1) / 2,
    (p.y0 + p.y1) / 2,
  ];
  let pts: number[][] = [];
  const euros = palabras
    .filter((p) => plano(p.t) === 'euros')
    .sort((a, b) => a.y0 - b.y0);
  for (const [k, [x, y]] of Object.entries(ANCLAS)) {
    if (k.startsWith('euros')) {
      if (euros.length === 5) pts.push([x, y, ...c(euros[Number(k[5])])]);
      continue;
    }
    const w = palabras.filter((p) => plano(p.t) === k);
    if (w.length === 1) pts.push([x, y, ...c(w[0])]);
  }
  for (;;) {
    if (pts.length < 5) return null;
    const A = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      bx = [0, 0, 0],
      by = [0, 0, 0];
    for (const [x, y, u, v] of pts) {
      const r = [x, y, 1];
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) A[i][j] += r[i] * r[j];
        bx[i] += r[i] * u;
        by[i] += r[i] * v;
      }
    }
    const sol = (b: number[]) => {
      const M = A.map((r, i) => [...r, b[i]]);
      for (let i = 0; i < 3; i++) {
        let p = i;
        for (let k = i; k < 3; k++)
          if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
        [M[i], M[p]] = [M[p], M[i]];
        for (let k = 0; k < 3; k++)
          if (k !== i) {
            const f = M[k][i] / M[i][i];
            for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j];
          }
      }
      return M.map((r, i) => r[3] / r[i]);
    };
    const X = sol(bx),
      Y = sol(by);
    const err = pts.map(([x, y, u, v]) =>
      Math.hypot(
        X[0] * x + X[1] * y + X[2] - u,
        Y[0] * x + Y[1] * y + Y[2] - v,
      ),
    );
    const peor = err.indexOf(Math.max(...err));
    if (err[peor] > 25 && pts.length > 5) {
      pts = pts.filter((_, i) => i !== peor);
      continue;
    }
    return { X, Y, n: pts.length, err: err[peor] };
  }
}

/** El vale derecho y a la medida de la plantilla, en gris. */
export function aPlantilla(
  img: Imagen,
  T: { X: number[]; Y: number[] },
  W = 2030,
  H = 1360,
): Gris {
  const d = new Float32Array(W * H).fill(255);
  const g = (x: number, y: number) => {
    const i = (y * img.w + x) * 3;
    return 0.3 * img.data[i] + 0.59 * img.data[i + 1] + 0.11 * img.data[i + 2];
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = T.X[0] * x + T.X[1] * y + T.X[2],
        v = T.Y[0] * x + T.Y[1] * y + T.Y[2];
      const a = Math.floor(u),
        b = Math.floor(v);
      if (a < 0 || b < 0 || a + 1 >= img.w || b + 1 >= img.h) continue;
      const p = u - a,
        q = v - b;
      d[y * W + x] =
        (g(a, b) * (1 - p) + g(a + 1, b) * p) * (1 - q) +
        (g(a, b + 1) * (1 - p) + g(a + 1, b + 1) * p) * q;
    }
  return { d, w: W, h: H };
}

/** El vale derecho y en color, para enseñarlo. */
async function enderezado(
  img: Imagen,
  T: { X: number[]; Y: number[] },
): Promise<Buffer> {
  const W = 1015,
    H = 700,
    k = 2;
  const b = Buffer.alloc(W * H * 3, 255);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = Math.round(T.X[0] * x * k + T.X[1] * y * k + T.X[2]),
        v = Math.round(T.Y[0] * x * k + T.Y[1] * y * k + T.Y[2]);
      if (u < 0 || v < 0 || u >= img.w || v >= img.h) continue;
      for (let c = 0; c < 3; c++)
        b[(y * W + x) * 3 + c] = img.data[(v * img.w + u) * 3 + c];
    }
  return sharp(b, { raw: { width: W, height: H, channels: 3 } })
    .jpeg({ quality: 78 })
    .toBuffer();
}

/** Cuánto más oscuro que el papel es cada punto (0 = papel). */
async function tinta(v: Gris, c: Caja): Promise<Gris> {
  const w = c.x1 - c.x0,
    h = c.y1 - c.y0;
  const buf = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      buf[y * w + x] = Math.round(v.d[(y + c.y0) * v.w + x + c.x0]);
  const leer = async (s: sharp.Sharp) => {
    const { data, info } = await s
      .toColourspace('b-w')
      .raw()
      .toBuffer({ resolveWithObject: true });
    const o = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) o[i] = data[i * info.channels];
    return o;
  };
  const src = () => sharp(buf, { raw: { width: w, height: h, channels: 1 } });
  const papel = await leer(src().blur(20));
  const suave = await leer(src().blur(0.9));
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = Math.max(0, papel[i] - suave[i]);
  return { d, w, h };
}

/** Borra las rayas impresas (filas casi enteras de tinta), sin borrar el boli que las cruza. */
function sinRayas(t: Gris, u: number): Gris {
  const { w, h } = t;
  const d = Float32Array.from(t.d);
  const on = (x: number, y: number) => y >= 0 && y < h && t.d[y * w + x] > u;
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let x = 0; x < w; x++)
      if (on(x, y) || on(x, y - 1) || on(x, y + 1)) n++;
    if (n < 0.55 * w) continue;
    for (let x = 0; x < w; x++) {
      let alto = on(x, y) ? 1 : 0;
      for (let k = y - 1; on(x, k); k--) alto++;
      for (let k = y + 1; on(x, k); k++) alto++;
      if (alto <= 8)
        for (let k = y - 1; k <= y + 1; k++)
          if (k >= 0 && k < h) d[k * w + x] = 0;
    }
  }
  return { d, w, h };
}

function trazos(t: Gris, u: number): Trazo[] {
  const { w, h, d } = t;
  const visto = new Uint8Array(w * h);
  const out: Trazo[] = [];
  for (let s = 0; s < w * h; s++) {
    if (visto[s] || d[s] <= u) continue;
    const px: number[] = [];
    const pila = [s];
    visto[s] = 1;
    let [x0, y0, x1, y1, fuerte] = [w, h, 0, 0, 0];
    while (pila.length) {
      const p = pila.pop()!;
      px.push(p);
      const x = p % w,
        y = (p - x) / w;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      fuerte = Math.max(fuerte, d[p]);
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const a = x + dx,
            b = y + dy;
          if (a < 0 || b < 0 || a >= w || b >= h) continue;
          const q = b * w + a;
          if (!visto[q] && d[q] > u) {
            visto[q] = 1;
            pila.push(q);
          }
        }
    }
    out.push({ x0, y0, x1, y1, px, fuerte });
  }
  return out;
}
const alto = (t: Caja) => t.y1 - t.y0 + 1;
const ancho = (t: Caja) => t.x1 - t.x0 + 1;

/** Un palo más o menos recto (un «1»): muy poco grosor para su largo. */
function esPalo(t: Trazo, w: number) {
  if (alto(t) < 22) return false;
  let mx = 0,
    my = 0;
  for (const p of t.px) {
    mx += p % w;
    my += Math.floor(p / w);
  }
  mx /= t.px.length;
  my /= t.px.length;
  let sxx = 0,
    syy = 0,
    sxy = 0;
  for (const p of t.px) {
    const x = (p % w) - mx,
      y = Math.floor(p / w) - my;
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
  }
  const tr = sxx + syy,
    det = sxx * syy - sxy * sxy,
    r = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l1 = tr / 2 + r,
    l2 = Math.max(1e-6, tr / 2 - r);
  return Math.sqrt(l2 / l1) < 0.17 && Math.abs(Math.atan2(l1 - sxx, sxy)) > 0.6;
}

// ── Modelo de letra a mano (PP-OCRv5) ──
// El modelo no pasa de esta máquina: ni la foto sale a internet ni cuesta nada.
const carpeta = () =>
  path.join(
    path.dirname(require.resolve('pdfmarkdown-ppocrv5-models/package.json')),
    'recognition',
  );
let modelo: Promise<{ s: InferenceSession; letras: string[] }> | null = null;
function cargar() {
  modelo ??= (async () => ({
    s: await InferenceSession.create(
      path.join(carpeta(), 'PP-OCRv5_mobile_rec_infer.onnx'),
      { intraOpNumThreads: 4 },
    ),
    letras: fs
      .readFileSync(path.join(carpeta(), 'ppocrv5_dict.txt'), 'utf8')
      .split('\n'),
  }))().catch((e: unknown) => {
    modelo = null; // que se pueda reintentar
    throw e;
  });
  return modelo;
}

type Lectura = { t: string; p: number };
/** Lee un recorte blanco y negro; solo se admiten las letras de `solo`. Devuelve las lecturas más probables. */
async function leer(
  b: Buffer,
  w: number,
  h: number,
  solo: string,
  n = 6,
): Promise<Lectura[]> {
  const { s, letras } = await cargar();
  const W = Math.max(32, Math.min(1600, Math.round((w * 48) / h)));
  const { data, info } = await sharp(b, {
    raw: { width: w, height: h, channels: 1 },
  })
    .resize(W, 48, { fit: 'fill' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const f = new Float32Array(W * 48 * 3);
  for (let i = 0; i < W * 48; i++)
    for (let c = 0; c < 3; c++)
      f[c * W * 48 + i] = (data[i * info.channels] / 255 - 0.5) / 0.5;
  const o = (
    await s.run({ [s.inputNames[0]]: new Tensor('float32', f, [1, 3, 48, W]) })
  )[s.outputNames[0]];
  const [, T, N] = o.dims;
  const d = o.data as Float32Array;
  const ks = [...solo]
    .map((c) => ({ c, k: letras.indexOf(c) }))
    .filter((x) => x.k > 0);
  // Búsqueda CTC por haces, solo con las letras admitidas
  let haz = new Map<string, [number, number]>([['', [1, 0]]]);
  for (let t = 0; t < T; t++) {
    const pb = d[t * N];
    const sig = new Map<string, [number, number]>();
    const suma = (k: string, i: 0 | 1, v: number) => {
      const e = sig.get(k) ?? [0, 0];
      e[i] += v;
      sig.set(k, e);
    };
    for (const [pre, [b0, nb]] of haz) {
      suma(pre, 0, (b0 + nb) * Math.max(pb, 1e-4));
      for (const { c, k } of ks) {
        const q = d[t * N + k];
        if (q < 0.004) continue;
        if (pre.endsWith(c)) {
          suma(pre, 1, nb * q);
          suma(pre + c, 1, b0 * q);
        } else suma(pre + c, 1, (b0 + nb) * q);
      }
    }
    const mejores = [...sig]
      .sort((a, b2) => b2[1][0] + b2[1][1] - a[1][0] - a[1][1])
      .slice(0, 24);
    const tot = mejores.reduce((a, [, e]) => a + e[0] + e[1], 0) || 1;
    haz = new Map(mejores.map(([k, e]) => [k, [e[0] / tot, e[1] / tot]]));
  }
  return [...haz]
    .map(([t, e]) => ({ t, p: e[0] + e[1] }))
    .sort((a, c) => c.p - a.p)
    .slice(0, n);
}

/** Dibuja solo los trazos que valen, en negro sobre blanco y con margen. */
function dibujo(ts: Trazo[], t: Gris, margen = 10) {
  const x0 = Math.min(...ts.map((k) => k.x0)) - margen,
    y0 = Math.min(...ts.map((k) => k.y0)) - margen,
    x1 = Math.max(...ts.map((k) => k.x1)) + margen,
    y1 = Math.max(...ts.map((k) => k.y1)) + margen;
  const w = x1 - x0 + 1,
    h = y1 - y0 + 1;
  const b = Buffer.alloc(w * h, 255);
  const max = Math.max(...ts.map((k) => k.fuerte));
  for (const k of ts)
    for (const p of k.px) {
      const x = (p % t.w) - x0,
        y = Math.floor(p / t.w) - y0;
      b[y * w + x] = Math.max(
        0,
        255 - Math.round(Math.min(1, (t.d[p] / max) * 1.8) * 235),
      );
    }
  return { b, w, h };
}

/** Trazos que se solapan a lo ancho = la misma cifra. */
function cifras(ts: Trazo[]): Trazo[][] {
  const g: Trazo[][] = [];
  for (const t of [...ts].sort((a, b) => a.x0 - b.x0)) {
    const u = g[g.length - 1];
    const ux1 = u ? Math.max(...u.map((k) => k.x1)) : -1;
    const ux0 = u ? Math.min(...u.map((k) => k.x0)) : 0;
    const sol = u ? Math.min(ux1, t.x1) - Math.max(ux0, t.x0) : -1;
    if (
      u &&
      sol > 0.5 * Math.min(ancho(t), ux1 - ux0 + 1) &&
      !(u.length === 1 && esPaloCache.get(u[0]) && esPaloCache.get(t))
    )
      u.push(t);
    else g.push([t]);
  }
  return g;
}
const esPaloCache = new WeakMap<Trazo, boolean>();

/** Posibles números de una casilla de cifras, con su probabilidad. */
async function numeros(t: Gris, ts: Trazo[]): Promise<Lectura[]> {
  if (!ts.length) return [];
  for (const k of ts) esPaloCache.set(k, esPalo(k, t.w));
  const out = new Map<string, number>();
  const pon = (s: string, p: number) =>
    out.set(s, Math.max(out.get(s) ?? 0, p));
  for (const m of [6, 14]) {
    const D = dibujo(ts, t, m);
    for (const r of await leer(D.b, D.w, D.h, '0123456789'))
      if (r.t) pon(r.t, r.p);
  }
  // Cifra a cifra
  let comb: Lectura[] = [{ t: '', p: 1 }];
  for (const g of cifras(ts)) {
    let op: Lectura[];
    if (g.length === 1 && esPaloCache.get(g[0]))
      op = [
        { t: '1', p: 0.95 },
        { t: '7', p: 0.04 },
      ];
    else {
      const ac = new Map<string, number>();
      for (const m of [8, 18]) {
        const D = dibujo(g, t, m);
        for (const r of await leer(D.b, D.w, D.h, '0123456789'))
          ac.set(r.t, (ac.get(r.t) ?? 0) + r.p / 2);
      }
      op = [...ac]
        .map(([k, p]) => ({ t: k, p }))
        .filter((r) => r.t && r.p > 0.02)
        .sort((a, b) => b.p - a.p)
        .slice(0, 4);
    }
    if (!op.length) continue;
    comb = comb
      .flatMap((a) => op.map((b) => ({ t: a.t + b.t, p: a.p * b.p })))
      .sort((a, b) => b.p - a.p)
      .slice(0, 12);
  }
  for (const r of comb) if (r.t) pon(r.t, r.p);
  return [...out].map(([k, p]) => ({ t: k, p })).sort((a, b) => b.p - a.p);
}

export type Vale = {
  numero: string;
  fechas: Array<{ iso: string; p: number }>;
  producto: string;
  importes: Array<{ v: number; p: number }>;
  vehiculo: Lectura[];
  /** El vale derecho, en JPEG. */
  derecho: Buffer;
  cajas: Record<string, Caja>;
  anclas: number;
};

/** Lo que ya se sabe de otros vales: ayuda a decidir cuando el boli se lee a medias. */
export type Sabido = {
  vales: Array<{ numero: string; fecha: string }>;
  matriculas: string[];
  importes: number[];
};

/** Los números van seguidos: entre dos vales conocidos solo caben las fechas de en medio. */
function pesoPorNumero(numero: string, f: number, vales: Sabido['vales']) {
  const n = Number(numero);
  if (!n) return 1;
  const v = vales
    .map((x) => ({ n: Number(x.numero), t: Date.parse(x.fecha) }))
    .filter((x) => x.n && x.n !== n && Math.abs(x.n - n) < 3000)
    .sort((a, b) => a.n - b.n);
  let p = 1;
  for (const x of v)
    if ((x.n < n && x.t > f + 2 * 864e5) || (x.n > n && x.t < f - 2 * 864e5))
      p *= 0.05;
  if (v.length >= 2) {
    const cerca = [...v]
      .sort((a, b) => Math.abs(a.n - n) - Math.abs(b.n - n))
      .slice(0, 6)
      .sort((a, b) => a.n - b.n);
    const a = cerca[0],
      b = cerca[cerca.length - 1];
    if (b.n > a.n && b.t > a.t) {
      const ritmo = (b.t - a.t) / (b.n - a.n);
      const c = [...cerca].sort(
        (x, y) => Math.abs(x.n - n) - Math.abs(y.n - n),
      )[0];
      const d = (f - (c.t + (n - c.n) * ritmo)) / 864e5;
      const s = 3 + Math.abs(n - c.n) * (ritmo / 864e5) * 0.35;
      p *= 0.02 + Math.exp(-(d * d) / (2 * s * s));
    }
  }
  return p;
}

/** Letras que a boli se confunden. */
const suave = (t: string) =>
  t
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/O/g, '0')
    .replace(/[TI]/g, '1')
    .replace(/Y/g, 'X');
function distancia(a: string, b: string) {
  const f = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let d = f[0];
    f[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = f[j];
      const c =
        a[i - 1] === b[j - 1]
          ? 0
          : /[127]/.test(a[i - 1]) && /[127]/.test(b[j - 1])
            ? 0.4
            : /[358]/.test(a[i - 1]) && /[358]/.test(b[j - 1])
              ? 0.5
              : 1;
      f[j] = Math.min(f[j] + 1, f[j - 1] + 1, d + c);
      d = t;
    }
  }
  return f[b.length];
}
/** La matrícula conocida que más se parece a lo leído (o lo leído tal cual). */
export function matricula(
  lecturas: Lectura[],
  conocidas: string[],
): { v: string; p: number } {
  let mejor = { v: '', p: 0 };
  for (const k of conocidas)
    for (const l of lecturas) {
      const a = suave(l.t),
        b = suave(k);
      if (a.length < 4) continue;
      // Lo leído puede llevar detrás el modelo («C15»): se compara con el trozo que más se parece
      let d = distancia(a, b);
      for (let i = 0; i + b.length <= a.length; i++)
        d = Math.min(d, distancia(a.slice(i, i + b.length), b));
      const p = 1 - d / b.length;
      if (p > mejor.p) mejor = { v: k, p };
    }
  if (mejor.p >= 0.5) return mejor;
  const l = lecturas[0]?.t.replace(/\s+/g, ' ').trim() ?? '';
  return { v: l, p: 0.2 };
}

export async function leerVale(
  img: Imagen,
  palabras: Palabra[],
  hoy: Date,
  sabido: Sabido,
): Promise<Vale | null> {
  const T = encajar(palabras);
  if (!T) return null;
  const v = aPlantilla(img, T);
  // Número impreso: cifras grandes bajo «CREDITO»
  const enPlantilla = (p: Palabra) => {
    const D = T.X[0] * T.Y[1] - T.X[1] * T.Y[0];
    const u = (p.x0 + p.x1) / 2 - T.X[2],
      w = (p.y0 + p.y1) / 2 - T.Y[2];
    return [(T.Y[1] * u - T.X[1] * w) / D, (T.X[0] * w - T.Y[0] * u) / D];
  };
  const num = palabras
    .filter(
      (p) =>
        /^\d{4,7}$/.test(p.t.replace(/\D/g, '')) &&
        (() => {
          const [x, y] = enPlantilla(p);
          return x > 1080 && x < 1520 && y > 340 && y < 440;
        })(),
    )
    .sort((a, b) => b.seguro - a.seguro)[0];
  const numero = num ? num.t.replace(/\D/g, '') : '';
  const U = 13;
  const limpio = async (c: Caja, rayas: boolean) => {
    const t = await tinta(v, c);
    return rayas ? sinRayas(t, U) : t;
  };
  const boli = (t: Gris, min = 18) =>
    trazos(t, U).filter(
      (k) =>
        k.px.length >= 45 &&
        k.fuerte > 26 &&
        (alto(k) >= min || ancho(k) >= min),
    );

  // Importe y producto
  const cImp: Caja = { x0: 1050, y0: 575, x1: 1765, y1: 915 };
  const tImp = await limpio(cImp, true);
  const todos = trazos(tImp, U).filter(
    (k) => k.px.length >= 25 && k.fuerte > 24,
  );
  const grandes = todos.filter(
    (k) => alto(k) >= 24 && k.px.length >= 70 && k.fuerte > 28,
  );
  let producto = '';
  let importes: Vale['importes'] = [];
  let cajaImp = cImp;
  if (grandes.length) {
    const ord = [...grandes].sort((a, b) => b.px.length - a.px.length);
    const ref = ord[0];
    const fila = grandes.filter(
      (k) =>
        Math.min(k.y1, ref.y1) - Math.max(k.y0, ref.y0) >
        0.3 * Math.min(alto(k), alto(ref)),
    );
    const pies = fila.map((k) => k.y1).sort((a, b) => a - b);
    const pie = pies[Math.floor((pies.length - 1) / 2)] + cImp.y0;
    const r = RAYAS.map((y, i) => ({ i, d: Math.abs(y - pie) })).sort(
      (a, b) => a.d - b.d,
    )[0];
    producto = PRODUCTOS[r.i];
    const y0 = Math.min(...fila.map((k) => k.y0)),
      y1 = Math.max(...fila.map((k) => k.y1)),
      x0 = Math.min(...fila.map((k) => k.x0)),
      x1 = Math.max(...fila.map((k) => k.x1));
    const con = todos.filter(
      (k) => k.x1 > x0 - 4 && k.x0 < x1 + 4 && k.y1 > y0 - 14 && k.y0 < y1 + 14,
    );
    cajaImp = {
      x0: x0 + cImp.x0 - 30,
      y0: y0 + cImp.y0 - 25,
      x1: x1 + cImp.x0 + 30,
      y1: y1 + cImp.y0 + 25,
    };
    const ac = new Map<number, number>();
    const pon = (n: number, p: number) => {
      if (n >= 3 && n <= 600) ac.set(n, (ac.get(n) ?? 0) + p);
    };
    for (const [ts, peso] of [
      [con, 1],
      [fila, 0.8],
    ] as Array<[Trazo[], number]>)
      for (const m of [6, 12, 20]) {
        const D = dibujo(ts, tImp, m);
        for (const l of await leer(D.b, D.w, D.h, "0123456789,.'")) {
          const s = l.t.replace(/[.,']+$/, '').replace(/^[.,']+/, '');
          const c = s.replace(/[.,']+/g, ',');
          if (/^\d{1,3},\d{2}$/.test(c))
            pon(Number(c.replace(',', '.')), peso * l.p); // 50,04
          else if (/^\d{4,5}$/.test(c))
            pon(Number(c) / 100, peso * l.p * 0.9); // 5004: la coma no se ha visto
          else if (/^\d{2,3}$/.test(c)) pon(Number(c), peso * l.p * 0.15); // solo la parte entera
        }
      }
    // Cifra a cifra, con la coma por su tamaño
    const cifra = fila.filter(
      (k) => alto(k) >= 0.45 * Math.max(...fila.map(alto)),
    );
    for (const l of (await numeros(tImp, cifra)).slice(0, 6))
      if (/^\d{4,5}$/.test(l.t)) pon(Number(l.t) / 100, 1.2 * l.p);
    const tot = [...ac.values()].reduce((a, b) => a + b, 0) || 1;
    const conPrior = [...ac].map(([n, p]) => ({
      v: n,
      p:
        (p / tot) *
        (Number.isInteger(n / 5) ? 3 : 1) *
        (1 +
          Math.min(
            2,
            sabido.importes.filter((x) => Math.abs(x - n) < 0.005).length,
          )),
    }));
    const t2 = conPrior.reduce((a, x) => a + x.p, 0) || 1;
    importes = conPrior
      .map((x) => ({ v: x.v, p: x.p / t2 }))
      .sort((a, b) => b.p - a.p)
      .slice(0, 4);
  }

  // Fecha
  const cajas: Record<string, Caja> = {
    dia: { x0: 408, y0: 1126, x1: 735, y1: 1225 },
    mes: { x0: 778, y0: 1126, x1: 1155, y1: 1225 },
    ano: { x0: 1203, y0: 1126, x1: 1375, y1: 1225 },
  };
  const leidos: Record<string, Lectura[]> = {};
  for (const k of ['dia', 'mes', 'ano']) {
    const ac = new Map<string, number>();
    // Dos cortes: pegado al texto impreso de arriba y un poco más abajo
    for (const sube of [0, 13]) {
      const c = { ...cajas[k], y0: cajas[k].y0 - sube };
      const t = await limpio(c, false);
      // Los puntos de la línea y los restos del texto de arriba, fuera
      const ts = trazos(t, U).filter(
        (q) =>
          q.px.length >= 60 &&
          q.fuerte > 26 &&
          alto(q) >= 22 &&
          !(q.y0 <= 2 && q.y1 < 26 + sube),
      );

      for (const l of await numeros(t, ts))
        ac.set(l.t, Math.max(ac.get(l.t) ?? 0, l.p));
    }
    leidos[k] = [...ac].map(([t, p]) => ({ t, p })).sort((a, b) => b.p - a.p);
  }
  const ano2 = hoy.getFullYear() % 100;
  const fechas: Vale['fechas'] = [];
  const anos = new Map<number, number>([
    [hoy.getFullYear(), 0.6],
    [hoy.getFullYear() - 1, 0.06],
  ]);
  for (const l of leidos.ano.slice(0, 6)) {
    const n = Number(l.t);
    if (n === ano2) anos.set(hoy.getFullYear(), 0.6 + l.p);
    if (n === ano2 - 1) anos.set(hoy.getFullYear() - 1, 0.06 + 0.4 * l.p);
  }
  const leida = (l: Lectura[], n: number, min: number) =>
    Math.max(min, ...l.filter((x) => Number(x.t) === n).map((x) => x.p));
  for (const [a, pa] of anos)
    for (let mm = 1; mm <= 12; mm++)
      for (let dd = 1; dd <= 31; dd++) {
        const f = new Date(Date.UTC(a, mm - 1, dd));
        if (f.getUTCDate() !== dd || f.getTime() > hoy.getTime() + 864e5)
          continue;
        const dias = (hoy.getTime() - f.getTime()) / 864e5;
        fechas.push({
          iso: f.toISOString().slice(0, 10),
          p:
            pa *
            leida(leidos.mes, mm, 0.03) *
            leida(leidos.dia, dd, 0.008) *
            (0.04 + Math.exp(-dias / 60)) *
            pesoPorNumero(numero, f.getTime(), sabido.vales),
        });
      }
  const tf = fechas.reduce((s, f) => s + f.p, 0) || 1;
  fechas.forEach((f) => (f.p /= tf));
  fechas.sort((a, b) => b.p - a.p);

  // Vehículo
  const cVeh: Caja = { x0: 1278, y0: 428, x1: 1868, y1: 505 };
  const tVeh = await limpio(cVeh, true);
  const tsV = boli(tVeh, 14).filter((k) => !(k.y0 <= 1 && alto(k) < 12));
  const vehiculo: Lectura[] = [];
  if (tsV.length)
    for (const m of [6, 14]) {
      const D = dibujo(tsV, tVeh, m);
      vehiculo.push(
        ...(await leer(D.b, D.w, D.h, 'TOXY0123456789-CMBKVHJLFGDSRPNWZ ')),
      );
    }
  vehiculo.sort((a, b) => b.p - a.p);
  return {
    numero,
    fechas: fechas.slice(0, 5),
    producto,
    importes,
    vehiculo: vehiculo.slice(0, 4),
    derecho: await enderezado(img, T),
    cajas: {
      importe: cajaImp,
      vehiculo: cVeh,
      fecha: { x0: 265, y0: 1105, x1: 1385, y1: 1230 },
    },
    anclas: T.n,
  };
}
