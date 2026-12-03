// Escáner de hojas, en el propio móvil (la foto no sale a ningún sitio): busca los bordes del papel, lo recorta,
// lo endereza y quita las sombras. También dice si la foto ha salido movida, oscura o de lejos.

type Punto = { x: number; y: number };
export type Escaneo = {
  /** La foto lista para leer (hay que soltarla con URL.revokeObjectURL). */
  url: string;
  recortada: boolean;
  /** Por qué conviene repetirla (vacío = está bien). */
  avisos: string[];
};

const LADO = 2400;

function lienzo(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function abrir(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, mal) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => mal(new Error("No se pudo abrir la foto"));
    i.src = url;
  });
}

function pixeles(img: CanvasImageSource, w: number, h: number) {
  const c = lienzo(w, h);
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.imageSmoothingQuality = "high";
  x.drawImage(img, 0, 0, c.width, c.height);
  return x.getImageData(0, 0, c.width, c.height);
}

function grises(d: ImageData) {
  const g = new Float32Array(d.width * d.height);
  for (let i = 0, p = 0; p < g.length; i += 4, p++) g[p] = d.data[i] * 0.299 + d.data[i + 1] * 0.587 + d.data[i + 2] * 0.114;
  return g;
}

function suavizar(g: Float32Array, w: number, h: number) {
  const o = new Float32Array(g.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      s += g[Y * w + X];
      n++;
    }
    o[y * w + x] = s / n;
  }
  return o;
}

/** Corte entre papel (claro) y mesa (oscura): Otsu. */
function corte(g: Float32Array) {
  const hist = new Float64Array(256);
  for (const v of g) hist[Math.max(0, Math.min(255, Math.round(v)))]++;
  let total = 0;
  for (let i = 0; i < 256; i++) total += i * hist[i];
  let w0 = 0, s0 = 0, mejor = -1, t = 128;
  for (let i = 0; i < 256; i++) {
    w0 += hist[i];
    s0 += i * hist[i];
    const w1 = g.length - w0;
    if (!w0 || !w1) continue;
    const d = s0 / w0 - (total - s0) / w1;
    const v = w0 * w1 * d * d;
    if (v > mejor) { mejor = v; t = i; }
  }
  return t;
}

const area = (q: Punto[]) => Math.abs(q.reduce((s, p, i) => { const r = q[(i + 1) % q.length]; return s + p.x * r.y - r.x * p.y; }, 0)) / 2;
const lejos = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y);

function envolvente(ps: Punto[]): Punto[] {
  const s = [...ps].sort((a, b) => a.x - b.x || a.y - b.y);
  const cruz = (o: Punto, a: Punto, b: Punto) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const media = (l: Punto[]) => {
    const r: Punto[] = [];
    for (const p of l) {
      while (r.length >= 2 && cruz(r[r.length - 2], r[r.length - 1], p) <= 0) r.pop();
      r.push(p);
    }
    r.pop();
    return r;
  };
  return [...media(s), ...media([...s].reverse())];
}

/** La mancha clara más grande (el papel), abierta para soltar lo que la toque. */
function mancha(g: Float32Array, w: number, h: number, t: number) {
  let m = new Uint8Array(g.length);
  for (let i = 0; i < g.length; i++) m[i] = g[i] > t ? 1 : 0;
  const pasar = (quita: boolean) => {
    const o = new Uint8Array(m.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = quita ? 1 : 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = Math.min(w - 1, Math.max(0, x + dx)), Y = Math.min(h - 1, Math.max(0, y + dy));
        if (quita ? !m[Y * w + X] : m[Y * w + X]) v = quita ? 0 : 1;
      }
      o[y * w + x] = v;
    }
    m = o;
  };
  // Primero se tapan las letras y luego se sueltan los hilos
  pasar(false); pasar(false); pasar(true); pasar(true); pasar(true); pasar(true); pasar(false); pasar(false);
  const visto = new Uint8Array(m.length);
  let mejor: number[] = [];
  const pila: number[] = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || visto[s]) continue;
    const c: number[] = [];
    pila.push(s);
    visto[s] = 1;
    while (pila.length) {
      const p = pila.pop()!;
      c.push(p);
      const x = p % w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
        if (q >= 0 && q < m.length && m[q] && !visto[q]) { visto[q] = 1; pila.push(q); }
    }
    if (c.length > mejor.length) mejor = c;
  }
  return mejor;
}

/** Cuatro esquinas de la hoja (en píxeles de la miniatura), o null si no se ve claro. */
function esquinas(g: Float32Array, w: number, h: number): Punto[] | null {
  const t0 = corte(g);
  // En logaritmos, media hoja en sombra sigue siendo más clara que la mesa
  const log = g.map((v) => (255 * Math.log(1 + v)) / Math.log(256));
  const l0 = corte(log);
  let mejor: { q: Punto[]; nota: number } | null = null;
  for (const [gris, t] of [[g, t0], [g, t0 * 0.85], [g, t0 * 1.12], [log, l0], [log, l0 * 0.92], [log, l0 * 1.06]] as Array<[Float32Array, number]>) {
    const m = mancha(gris, w, h, t);
    if (m.length < w * h * 0.15) continue;
    // Contorno: primer y último punto de cada fila y columna
    const fx = new Map<number, [number, number]>(), fy = new Map<number, [number, number]>();
    for (const p of m) {
      const x = p % w, y = (p - x) / w;
      const a = fx.get(y); if (!a) fx.set(y, [x, x]); else { a[0] = Math.min(a[0], x); a[1] = Math.max(a[1], x); }
      const b = fy.get(x); if (!b) fy.set(x, [y, y]); else { b[0] = Math.min(b[0], y); b[1] = Math.max(b[1], y); }
    }
    const bordes: Punto[] = [];
    for (const [y, [a, b]] of fx) bordes.push({ x: a, y }, { x: b + 1, y });
    for (const [x, [a, b]] of fy) bordes.push({ x, y: a }, { x, y: b + 1 });
    let hull = envolvente(bordes);
    const total = area(hull);
    // Se quitan los vértices que menos cuentan hasta dejar unos pocos, y de ellos los 4 que más hoja abarcan
    let pocos = hull;
    while (pocos.length > 10) {
      let i0 = 0, a0 = Infinity;
      pocos.forEach((p, i) => {
        const a = area([pocos[(i + pocos.length - 1) % pocos.length], p, pocos[(i + 1) % pocos.length]]);
        if (a < a0) { a0 = a; i0 = i; }
      });
      pocos = pocos.filter((_, i) => i !== i0);
    }
    if (pocos.length < 4) continue;
    let q: Punto[] = [], qa = 0;
    const n = pocos.length;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) {
      const v = [pocos[a], pocos[b], pocos[c], pocos[d]];
      const s = area(v);
      if (s > qa) { qa = s; q = v; }
    }
    if (qa < total * 0.9 || m.length < qa * 0.8) continue;
    // Cada lado se empuja hacia fuera hasta que no deja papel sin coger
    const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4;
    const lados = q.map((p, i) => {
      const r = q[(i + 1) % 4];
      const l = lejos(p, r) || 1;
      let nx = (r.y - p.y) / l, ny = -(r.x - p.x) / l;
      if (nx * (p.x - cx) + ny * (p.y - cy) < 0) { nx = -nx; ny = -ny; }
      const d = Math.max(0, ...hull.map((v) => nx * (v.x - p.x) + ny * (v.y - p.y)));
      return { nx, ny, c: nx * p.x + ny * p.y + d, d };
    });
    if (lados.some((l) => l.d > Math.max(w, h) * 0.06)) continue;
    const fin = lados.map((l, i) => {
      const a = lados[(i + 3) % 4];
      const det = a.nx * l.ny - a.ny * l.nx;
      return det ? { x: (a.c * l.ny - a.ny * l.c) / det, y: (a.nx * l.c - a.c * l.nx) / det } : q[i];
    });
    const angulos = fin.map((p, i) => {
      const a = fin[(i + 3) % 4], b = fin[(i + 1) % 4];
      const cos = ((a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)) / (lejos(a, p) * lejos(b, p) || 1);
      return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
    });
    if (angulos.some((a) => a < 60 || a > 120)) continue;
    if (fin.some((p) => p.x < -w * 0.06 || p.x > w * 1.06 || p.y < -h * 0.06 || p.y > h * 1.06)) continue;
    const nota = m.length / area(fin) + qa / total;
    if (!mejor || nota > mejor.nota) mejor = { q: fin, nota };
    hull = [];
  }
  if (!mejor) return null;
  // Arriba-izquierda, arriba-derecha, abajo-derecha, abajo-izquierda
  const q = mejor.q;
  const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4;
  const orden = [...q].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  const i = orden.reduce((m, p, k) => (p.x + p.y < orden[m].x + orden[m].y ? k : m), 0);
  return [0, 1, 2, 3].map((k) => orden[(i + k) % 4]);
}

/** Matriz que lleva el rectángulo w×h a las cuatro esquinas. */
function matriz(q: Punto[], w: number, h: number) {
  const r = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  const A: number[][] = [];
  r.forEach((p, i) => {
    A.push([p.x, p.y, 1, 0, 0, 0, -p.x * q[i].x, -p.y * q[i].x, q[i].x]);
    A.push([0, 0, 0, p.x, p.y, 1, -p.x * q[i].y, -p.y * q[i].y, q[i].y]);
  });
  for (let c = 0; c < 8; c++) {
    let f = c;
    for (let k = c + 1; k < 8; k++) if (Math.abs(A[k][c]) > Math.abs(A[f][c])) f = k;
    [A[c], A[f]] = [A[f], A[c]];
    for (let k = 0; k < 8; k++) {
      if (k === c || !A[c][c]) continue;
      const z = A[k][c] / A[c][c];
      for (let j = c; j < 9; j++) A[k][j] -= z * A[c][j];
    }
  }
  return A.map((f, i) => f[8] / f[i]);
}

function enderezar(d: ImageData, q: Punto[]) {
  const W0 = Math.max(lejos(q[0], q[1]), lejos(q[3], q[2])), H0 = Math.max(lejos(q[0], q[3]), lejos(q[1], q[2]));
  const k = Math.min(1, LADO / Math.max(W0, H0));
  const w = Math.round(W0 * k), h = Math.round(H0 * k);
  const m = matriz(q, w, h);
  const o = new ImageData(w, h);
  const W = d.width, H = d.height, s = d.data;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const z = m[6] * x + m[7] * y + 1;
    const sx = (m[0] * x + m[1] * y + m[2]) / z, sy = (m[3] * x + m[4] * y + m[5]) / z;
    const x0 = Math.floor(sx), y0 = Math.floor(sy);
    o.data[i + 3] = 255;
    if (x0 < 0 || y0 < 0 || x0 >= W - 1 || y0 >= H - 1) { o.data[i] = o.data[i + 1] = o.data[i + 2] = 255; continue; }
    const fx = sx - x0, fy = sy - y0, p = (y0 * W + x0) * 4;
    for (let c = 0; c < 3; c++)
      o.data[i + c] = (s[p + c] * (1 - fx) + s[p + 4 + c] * fx) * (1 - fy) + (s[p + W * 4 + c] * (1 - fx) + s[p + W * 4 + 4 + c] * fx) * fy;
  }
  return o;
}

/** Quita sombras: cada zona se aclara según lo oscuro que tiene el papel. Devuelve cómo de claro era (0–255). */
function quitarSombras(d: ImageData) {
  const CELDA = 24;
  const gw = Math.ceil(d.width / CELDA), gh = Math.ceil(d.height / CELDA);
  let f = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const v: number[] = [];
    for (let y = gy * CELDA; y < Math.min(d.height, (gy + 1) * CELDA); y += 3) for (let x = gx * CELDA; x < Math.min(d.width, (gx + 1) * CELDA); x += 3) {
      const p = (y * d.width + x) * 4;
      v.push(d.data[p] * 0.299 + d.data[p + 1] * 0.587 + d.data[p + 2] * 0.114);
    }
    v.sort((a, b) => a - b);
    f[gy * gw + gx] = v[Math.floor(v.length * 0.85)] ?? 255;
  }
  // Los recuadros oscuros impresos no son sombra: manda lo claro de alrededor
  const vecinos = (r: number, que: (v: number[]) => number) => {
    const o = new Float32Array(f.length);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const v: number[] = [];
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const X = x + dx, Y = y + dy;
        if (X >= 0 && Y >= 0 && X < gw && Y < gh) v.push(f[Y * gw + X]);
      }
      o[y * gw + x] = que(v);
    }
    f = o;
  };
  vecinos(2, (v) => v.sort((a, b) => a - b)[Math.floor(v.length * 0.8)]);
  vecinos(2, (v) => v.reduce((a, b) => a + b, 0) / v.length);
  const papel = [...f].sort((a, b) => a - b)[Math.floor(f.length / 2)];
  for (let y = 0, i = 0; y < d.height; y++) {
    const gy = Math.min(gh - 1, Math.max(0, y / CELDA - 0.5)), y0 = Math.floor(gy), y1 = Math.min(gh - 1, y0 + 1), fy = gy - y0;
    for (let x = 0; x < d.width; x++, i += 4) {
      const gx = Math.min(gw - 1, Math.max(0, x / CELDA - 0.5)), x0 = Math.floor(gx), x1 = Math.min(gw - 1, x0 + 1), fx = gx - x0;
      const b = (f[y0 * gw + x0] * (1 - fx) + f[y0 * gw + x1] * fx) * (1 - fy) + (f[y1 * gw + x0] * (1 - fx) + f[y1 * gw + x1] * fx) * fy;
      const k = Math.min(3, Math.max(1, 238 / Math.max(40, b)));
      d.data[i] *= k;
      d.data[i + 1] *= k;
      d.data[i + 2] *= k;
    }
  }
  return papel;
}

/** Cómo de movida está, de 0 (nítida) a 1: lo poco que cambia al emborronarla más. */
export function movida(d: ImageData) {
  const g = grises(d);
  const { width: w, height: h } = d;
  const b = new Float32Array(g.length);
  let dif = 0, pierde = 0;
  for (let y = 0; y < h; y++) for (let x = 4; x < w - 4; x++) {
    let s = 0;
    for (let k = -4; k <= 4; k++) s += g[y * w + x + k];
    b[y * w + x] = s / 9;
  }
  for (let y = 0; y < h; y++) for (let x = 5; x < w - 4; x++) {
    const p = y * w + x;
    const a = Math.abs(g[p] - g[p - 1]);
    if (a < 4) continue; // solo los bordes de las letras
    dif += a;
    pierde += Math.max(0, a - Math.abs(b[p] - b[p - 1]));
  }
  return dif ? 1 - pierde / dif : 1;
}

/** Deja la foto como escaneada. Si no se ven los bordes de la hoja, se queda entera (pero sin sombras). */
export async function escanear(foto: Blob, entera = false): Promise<Escaneo> {
  const url = URL.createObjectURL(foto);
  try {
    const img = await abrir(url);
    const avisos: string[] = [];
    const mk = 480 / Math.max(img.width, img.height);
    const mini = pixeles(img, img.width * mk, img.height * mk);
    const q = entera ? null : esquinas(suavizar(suavizar(grises(mini), mini.width, mini.height), mini.width, mini.height), mini.width, mini.height);
    const nq = q?.map((p) => ({ x: p.x / mini.width, y: p.y / mini.height })) ?? null;
    const largo = nq
      ? Math.max(
        Math.hypot((nq[1].x - nq[0].x) * img.width, (nq[1].y - nq[0].y) * img.height),
        Math.hypot((nq[3].x - nq[0].x) * img.width, (nq[3].y - nq[0].y) * img.height),
      )
      : Math.max(img.width, img.height);
    // La foto, al tamaño justo para que la hoja quede a 2400
    const k = Math.min(1, LADO / largo, 3600 / Math.max(img.width, img.height));
    const grande = pixeles(img, img.width * k, img.height * k);
    const d = nq ? enderezar(grande, nq.map((p) => ({ x: p.x * grande.width, y: p.y * grande.height }))) : grande;
    const borrosa = movida(d);
    const papel = quitarSombras(d);
    if (largo < 1300) avisos.push("La hoja sale pequeña: acércate más.");
    if (papel < 70) avisos.push("Hay poca luz: pon la hoja donde se vea mejor.");
    if (borrosa > 0.5) avisos.push("La foto ha salido movida: sujeta el móvil y repítela.");
    const c = lienzo(d.width, d.height);
    c.getContext("2d")!.putImageData(d, 0, 0);
    const lista = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.92));
    if (!lista) throw new Error("No se pudo preparar la foto");
    return { url: URL.createObjectURL(lista), recortada: !!nq, avisos };
  } finally {
    URL.revokeObjectURL(url);
  }
}
