// Lee el texto de una foto dentro del propio servidor (modelos PP-OCR con ONNX): no sale nada a internet y no cuesta nada.
// Devuelve cada palabra con su sitio en la hoja, ya enderezada.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { InferenceSession, Tensor } from 'onnxruntime-node';
import sharp from 'sharp';

export type Palabra = {
  t: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  seguro: number;
  /** Lo seguras que son sus propias letras (lo escrito a boli junto a lo impreso sale bajo). */
  propio?: number;
};
export type Hoja = {
  ancho: number;
  alto: number;
  palabras: Palabra[];
  /** Cuánto hay que girar la foto para verla derecha (0, 90, 180 o 270). */
  giro: number;
};

export type Imagen = { data: Buffer; w: number; h: number }; // RGB
type Caja = { x0: number; y0: number; x1: number; y1: number; angulo: number };

type Modelos = {
  det: InferenceSession;
  rec: InferenceSession;
  letras: string[];
};
let modelos: Promise<Modelos> | null = null;

function cargar(): Promise<Modelos> {
  modelos ??= (async () => {
    // El paquete solo exporta «./node» (ESM): de ahí se saca su carpeta.
    const dir = path.join(
      path.dirname(require.resolve('@gutenye/ocr-models/node')),
      'assets',
    );
    const opts = { intraOpNumThreads: 4 };
    const [det, rec] = await Promise.all([
      InferenceSession.create(
        path.join(dir, 'ch_PP-OCRv4_det_infer.onnx'),
        opts,
      ),
      InferenceSession.create(
        path.join(dir, 'ch_PP-OCRv4_rec_infer.onnx'),
        opts,
      ),
    ]);
    const letras = [
      ...fs
        .readFileSync(path.join(dir, 'ppocr_keys_v1.txt'), 'utf8')
        .split('\n'),
      ' ',
    ];
    return { det, rec, letras };
  })().catch((e) => {
    modelos = null; // que se pueda reintentar
    throw e;
  });
  return modelos;
}

async function aImagen(s: sharp.Sharp): Promise<Imagen> {
  const { data, info } = await s
    .flatten({ background: '#fff' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}
const deImagen = (i: Imagen) =>
  sharp(i.data, { raw: { width: i.w, height: i.h, channels: 3 } });

function tensor(i: Imagen, media: number[], desv: number[]) {
  const n = i.w * i.h;
  const f = new Float32Array(n * 3);
  for (let p = 0; p < n; p++) {
    // BGR, como se entrenaron los modelos
    f[p] = (i.data[p * 3 + 2] / 255 - media[0]) / desv[0];
    f[p + n] = (i.data[p * 3 + 1] / 255 - media[1]) / desv[1];
    f[p + 2 * n] = (i.data[p * 3] / 255 - media[2]) / desv[2];
  }
  return new Tensor('float32', f, [1, 3, i.h, i.w]);
}

/** Dónde hay texto. Las cajas salen en coordenadas de la imagen que se le pasa. */
async function detectar(
  m: Modelos,
  img: Imagen,
  ladoMax: number,
): Promise<Caja[]> {
  const k = Math.min(1, ladoMax / Math.max(img.w, img.h));
  const w = Math.max(32, Math.round((img.w * k) / 32) * 32);
  const h = Math.max(32, Math.round((img.h * k) / 32) * 32);
  const chica = await aImagen(deImagen(img).resize(w, h, { fit: 'fill' }));
  const out = await m.det.run({
    [m.det.inputNames[0]]: tensor(
      chica,
      [0.485, 0.456, 0.406],
      [0.229, 0.224, 0.225],
    ),
  });
  const prob = out[m.det.outputNames[0]].data as Float32Array;
  const visto = new Uint8Array(w * h);
  const pila: number[] = [];
  const cajas: Caja[] = [];
  const sx = img.w / w;
  const sy = img.h / h;
  for (let s = 0; s < w * h; s++) {
    if (visto[s] || prob[s] < 0.3) continue;
    let x0 = w,
      x1 = 0,
      y0 = h,
      y1 = 0,
      n = 0,
      suma = 0;
    let mx = 0,
      my = 0,
      mxx = 0,
      myy = 0,
      mxy = 0;
    pila.push(s);
    visto[s] = 1;
    while (pila.length) {
      const p = pila.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      n++;
      suma += prob[p];
      mx += x;
      my += y;
      mxx += x * x;
      myy += y * y;
      mxy += x * y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (!visto[q] && prob[q] >= 0.3) {
            visto[q] = 1;
            pila.push(q);
          }
        }
    }
    if (n < 12 || suma / n < 0.5) continue;
    const cxx = mxx / n - (mx / n) ** 2;
    const cyy = myy / n - (my / n) ** 2;
    const cxy = mxy / n - (mx / n) * (my / n);
    const angulo = (0.5 * Math.atan2(2 * cxy, cxx - cyy) * 180) / Math.PI;
    // El modelo marca solo el centro del renglón: se ensancha para coger las letras enteras.
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const d = (n * 1.6) / (2 * (bw + bh)) + 1;
    cajas.push({
      x0: Math.max(0, (x0 - d) * sx),
      x1: Math.min(img.w, (x1 + 1 + d) * sx),
      y0: Math.max(0, (y0 - d) * sy),
      y1: Math.min(img.h, (y1 + 1 + d) * sy),
      angulo,
    });
  }
  return cajas;
}

type Hueco = { x: number; largo: number };
type Leido = {
  letras: Array<{ c: string; x: number; p: number }>;
  huecos: Hueco[];
  seguro: number;
};

/** Espacios en blanco del renglón (el modelo a veces junta palabras): dónde están, de 0 a 1 a lo ancho. */
function huecosDe(r: Imagen): Hueco[] {
  const n = r.w * r.h;
  const gris = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let p = 0; p < n; p++) {
    const g =
      (r.data[p * 3] * 299 +
        r.data[p * 3 + 1] * 587 +
        r.data[p * 3 + 2] * 114) /
      1000;
    gris[p] = g;
    hist[gris[p]]++;
  }
  // Otsu: separa tinta y papel
  let total = 0;
  for (let i = 0; i < 256; i++) total += i * hist[i];
  let w0 = 0,
    s0 = 0,
    mejor = 0,
    corte = 128;
  for (let i = 0; i < 256; i++) {
    w0 += hist[i];
    s0 += i * hist[i];
    if (!w0 || w0 === n) continue;
    const d = s0 / w0 - (total - s0) / (n - w0);
    const v = w0 * (n - w0) * d * d;
    if (v > mejor) {
      mejor = v;
      corte = i;
    }
  }
  const tinta: boolean[] = [];
  for (let x = 0; x < r.w; x++) {
    let k = 0;
    for (let y = 6; y < r.h - 6; y++) if (gris[y * r.w + x] <= corte) k++;
    tinta.push(k >= 2);
  }
  const tramos: Array<{ c: number; l: number }> = [];
  let ini = -1;
  let empezo = false;
  for (let x = 0; x < r.w; x++) {
    if (tinta[x]) {
      if (ini >= 0 && empezo)
        tramos.push({ c: (ini + x) / 2 / r.w, l: x - ini });
      ini = -1;
      empezo = true;
    } else if (ini < 0) ini = x;
  }
  return tramos.map((t) => ({ x: t.c, largo: t.l }));
}

/** Los renglones muy largos (letra pequeña de borde a borde) se leen a trozos, cortando en los espacios. */
async function enTrozos(
  img: Imagen,
  c: Caja,
  inclinados: boolean,
): Promise<Caja[]> {
  const ancho = c.x1 - c.x0;
  const alto = c.y1 - c.y0;
  // Renglón inclinado: la caja sale más alta que la letra y se lee mal. Se corta siguiendo su pendiente.
  const pend =
    Math.abs(c.angulo) < 8 ? Math.tan((c.angulo * Math.PI) / 180) : 0;
  const caida = Math.abs(pend) * ancho;
  const letra = inclinados ? Math.max(alto * 0.35, alto - caida) : alto;
  const inclinado = inclinados && caida > letra * 0.5 && ancho > letra * 16;
  if (ancho < letra * (inclinado ? 16 : 24)) return [c];
  const left = Math.max(0, Math.floor(c.x0));
  const top = Math.max(0, Math.floor(c.y0));
  const width = Math.min(img.w - left, Math.ceil(ancho));
  const height = Math.min(img.h - top, Math.ceil(alto));
  const w = Math.round((width * 48) / height);
  const r = await aImagen(
    deImagen(img)
      .extract({ left, top, width, height })
      .resize(w, 48, { fit: 'fill' }),
  );
  const huecos = huecosDe(r);
  const partes = Math.max(
    2,
    Math.ceil(ancho / (letra * (inclinado ? 10 : 16))),
  );
  const cortes: number[] = [];
  for (let i = 1; i < partes; i++) {
    const ideal = i / partes;
    const mejor = huecos
      .filter((h) => Math.abs(h.x - ideal) < 0.35 / partes)
      .sort((a, b) => b.largo - a.largo)[0];
    if (mejor) cortes.push(mejor.x);
  }
  const bordes = [0, ...cortes, 1];
  return bordes.slice(1).map((b, i) => {
    const x0 = c.x0 + bordes[i] * ancho;
    const x1 = c.x0 + b * ancho;
    if (!inclinado) return { ...c, x0, x1 };
    const centro =
      (c.y0 + c.y1) / 2 + pend * ((x0 + x1) / 2 - (c.x0 + c.x1) / 2);
    const mitad = letra / 2 + (Math.abs(pend) * (x1 - x0)) / 2;
    return {
      ...c,
      x0,
      x1,
      y0: Math.max(0, centro - mitad),
      y1: Math.min(img.h, centro + mitad),
    };
  });
}

/** Lee un renglón; cada letra lleva su posición (0–1 a lo ancho del recorte). */
async function leerCaja(
  m: Modelos,
  img: Imagen,
  c: Caja,
  girar = false,
): Promise<Leido> {
  const left = Math.max(0, Math.floor(c.x0));
  const top = Math.max(0, Math.floor(c.y0));
  const width = Math.min(img.w - left, Math.ceil(c.x1 - c.x0));
  const height = Math.min(img.h - top, Math.ceil(c.y1 - c.y0));
  if (width < 4 || height < 4) return { letras: [], huecos: [], seguro: 0 };
  const w = Math.min(3200, Math.max(16, Math.round((width * 48) / height)));
  let s = deImagen(img).extract({ left, top, width, height });
  if (girar) s = sharp(await s.png().toBuffer()).rotate(180);
  const r = await aImagen(s.resize(w, 48, { fit: 'fill' }));
  const out = await m.rec.run({
    [m.rec.inputNames[0]]: tensor(r, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]),
  });
  const o = out[m.rec.outputNames[0]];
  const [, pasos, n] = o.dims;
  const d = o.data as Float32Array;
  const letras: Leido['letras'] = [];
  let suma = 0;
  let anterior = 0;
  for (let t = 0; t < pasos; t++) {
    let mejor = 0;
    for (let k = 1; k < n; k++) if (d[t * n + k] > d[t * n + mejor]) mejor = k;
    if (mejor !== 0 && mejor !== anterior) {
      // NFKC: la coma y los dos puntos «chinos» del modelo pasan a los normales
      letras.push({
        c: (m.letras[mejor - 1] ?? '').normalize('NFKC'),
        x: (t + 0.5) / pasos,
        p: d[t * n + mejor],
      });
      suma += d[t * n + mejor];
    }
    anterior = mejor;
  }
  return {
    letras,
    huecos: huecosDe(r),
    seguro: letras.length ? suma / letras.length : 0,
  };
}

/** Letras → palabras: se parte en los espacios que ve el modelo y en los huecos en blanco de la imagen. */
function enPalabras(l: Leido, c: Caja, normal: number): Palabra[] {
  const ancho = c.x1 - c.x0;
  const alto = c.y1 - c.y0;
  const pasos = l.letras
    .slice(1)
    .map((x, i) => (x.x - l.letras[i].x) * ancho)
    .sort((a, b) => a - b);
  const paso = pasos[Math.floor(pasos.length / 2)] ?? alto * 0.5;
  const yaPartido = l.letras.some((a) => a.c === ' ');
  const corta = new Set<number>();
  for (const h of l.huecos) {
    let mejor = -1;
    let dist = 0.6 * paso;
    for (let i = 1; i < l.letras.length; i++) {
      const d = Math.abs((l.letras[i - 1].x + l.letras[i].x) / 2 - h.x) * ancho;
      if (d < dist) {
        dist = d;
        mejor = i;
      }
    }
    // Junto a una cifra el hueco tiene que ser mayor: el «1» y la coma dejan blanco a los lados.
    const pegado =
      mejor > 0 &&
      [l.letras[mejor - 1].c, l.letras[mejor].c].some((c) =>
        /[\d.,/-]/.test(c),
      );
    if (
      mejor > 0 &&
      h.largo >=
        (pegado
          ? Math.max(13, 2.8 * normal)
          : Math.max(yaPartido ? 10 : 8, 2 * normal))
    )
      corta.add(mejor);
  }
  const out: Palabra[] = [];
  let act: Leido['letras'] = [];
  const cerrar = () => {
    const t = act
      .map((a) => a.c)
      .join('')
      .trim();
    if (t)
      out.push({
        t,
        x0: c.x0 + act[0].x * ancho - paso / 2,
        x1: c.x0 + act[act.length - 1].x * ancho + paso / 2,
        y0: c.y0,
        y1: c.y1,
        seguro: l.seguro,
        propio: act.reduce((s, a) => s + a.p, 0) / act.length,
      });
    act = [];
  };
  l.letras.forEach((a, i) => {
    if (a.c === ' ') return cerrar();
    const prev = act[act.length - 1];
    if (
      corta.has(i) ||
      (prev && (a.x - prev.x) * ancho > Math.max(paso * 2.2, alto * 0.8))
    )
      cerrar();
    act.push(a);
  });
  cerrar();
  return out;
}

const mediana = (v: number[]) =>
  [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;

export async function leerFoto(foto: Buffer): Promise<Hoja> {
  return (await leerHoja(foto, true)).hoja;
}

/**
 * Lo mismo, con la imagen ya enderezada (la usan los vales, que leen casilla a casilla).
 * «inclinados»: los renglones torcidos se cortan siguiendo su pendiente; los vales no, que usan las palabras impresas de guía.
 */
export async function leerHoja(
  foto: Buffer,
  inclinados = false,
): Promise<{ hoja: Hoja; img: Imagen }> {
  const m = await cargar();
  let img = await aImagen(
    sharp(foto)
      .rotate()
      .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true }),
  );

  let giro = 0;
  // 1. ¿Está tumbada? Los renglones tienen que ser más anchos que altos.
  let cajas = await detectar(m, img, 1280);
  const largas = cajas.filter((c) => {
    const a = (c.x1 - c.x0) / (c.y1 - c.y0);
    return a > 2 || a < 0.5;
  });
  const tumbadas = largas.filter((c) => c.y1 - c.y0 > c.x1 - c.x0).length;
  if (tumbadas > largas.length / 2) {
    img = await aImagen(deImagen(img).rotate(90));
    giro = 90;
    cajas = await detectar(m, img, 1280);
  }

  // 2. ¿Está torcida unos grados?
  const angulos = cajas
    .filter((c) => c.x1 - c.x0 > 4 * (c.y1 - c.y0) && Math.abs(c.angulo) < 20)
    .map((c) => c.angulo);
  const torcida = mediana(angulos);
  if (Math.abs(torcida) > 0.3)
    img = await aImagen(deImagen(img).rotate(-torcida, { background: '#fff' }));

  // 3. Renglones de verdad y ¿está boca abajo?
  cajas = (await detectar(m, img, 2048)).filter(
    (c) => c.x1 - c.x0 >= 0.6 * (c.y1 - c.y0) && c.y1 - c.y0 < img.h * 0.08,
  );
  const muestra = [...cajas]
    .sort(
      (a, b) => (b.x1 - b.x0) / (b.y1 - b.y0) - (a.x1 - a.x0) / (a.y1 - a.y0),
    )
    .slice(2, 12);
  let derecha = 0;
  let reves = 0;
  for (const c of muestra) {
    derecha += (await leerCaja(m, img, c)).seguro;
    reves += (await leerCaja(m, img, c, true)).seguro;
  }
  if (reves > derecha) {
    img = await aImagen(deImagen(img).rotate(180));
    giro += 180;
    cajas = cajas.map((c) => ({
      ...c,
      x0: img.w - c.x1,
      x1: img.w - c.x0,
      y0: img.h - c.y1,
      y1: img.h - c.y0,
    }));
  }

  const palabras: Palabra[] = [];
  const leidos: Array<{ l: Leido; c: Caja }> = [];
  for (const larga of cajas)
    for (const c of await enTrozos(img, larga, inclinados)) {
      const l = await leerCaja(m, img, c);
      if (l.seguro >= 0.5) leidos.push({ l, c });
    }
  // Hueco normal entre dos letras en esta hoja (en letra de impresora de agujas es mucho mayor)
  const normal = mediana(
    leidos.flatMap(({ l }) => l.huecos.map((h) => h.largo)),
  );
  for (const { l, c } of leidos) palabras.push(...enPalabras(l, c, normal));
  return { hoja: { ancho: img.w, alto: img.h, palabras, giro }, img };
}
