// Une los servicios y recambios de la orden importada con el inventario de la app, sin duplicar:
// «VERIFICACIÓN Y PRECINTAJE DE TACÓGRAFO ANALOGICO.» y «Verificacion precintaje tacografo analógico» son lo mismo.

export type ProductoCatalogo = {
  id: string;
  name: string;
  kind: string;
  barcode: string | null;
  price: string | number | null;
  /** Nombres y referencias que tuvo antes: con ellos se sigue reconociendo. */
  alias?: string[];
};
export const CATALOGO_SQL =
  'SELECT p.id, p.name, p.kind, p.barcode, p.price, ARRAY(SELECT a.alias FROM product_aliases a WHERE a.product_id = p.id) AS alias FROM products p';
const seLlama = (p: ProductoCatalogo, nombre: string) =>
  p.name === nombre || !!p.alias?.includes(nombre);
export type Coincidencia = { id: string; name: string; puntos: number };

const VACIAS = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'y',
  'e',
  'en',
  'a',
  'al',
  'para',
  'con',
  'por',
  'un',
  'una',
  'o',
  'u',
  'x',
]);
const ABREV: Record<string, string> = {
  rev: 'revision',
  revis: 'revision',
  verif: 'verificacion',
  verific: 'verificacion',
  tacog: 'tacografo',
  taco: 'tacografo',
  tac: 'tacografo',
  precint: 'precintaje',
  precinto: 'precintaje',
  precintado: 'precintaje',
  analog: 'analogico',
  digit: 'digital',
  sust: 'sustitucion',
  sustit: 'sustitucion',
  cambio: 'sustitucion',
  reparac: 'reparacion',
  rep: 'reparacion',
  instal: 'instalacion',
  inst: 'instalacion',
  mo: 'mano',
  mano: 'mano',
  h: 'hora',
  hr: 'hora',
  hrs: 'hora',
  horas: 'hora',
  aa: 'aire',
  climatizacion: 'aire',
  diag: 'diagnosis',
  diagnostico: 'diagnosis',
  calib: 'calibracion',
  ud: 'unidad',
  uds: 'unidad',
};

/** Texto → palabras limpias: sin acentos, sin signos, sin palabras de relleno, abreviaturas y plurales unificados. */
export function palabras(v: string | null | undefined): string[] {
  const base = (v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\ba\s*\/\s*a\b|\ba\.\s*a\./g, ' aire acondicionado ')
    .replace(/(\d)\s+(v|w|a|ah|mm|ud)\b/g, '$1$2') // «24 V» es lo mismo que «24v»
    .replace(/\s+-\s+[a-z0-9]{4,}$/i, '') // «KIT … - E945144»: el código del final no cuenta en el nombre
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const out: string[] = [];
  for (let w of base.split(' ')) {
    if (!w || VACIAS.has(w)) continue;
    w = ABREV[w] ?? w;
    if (w.length > 4 && w.endsWith('es') && !w.endsWith('ces'))
      w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith('s')) w = w.slice(0, -1);
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

function distancia(a: string, b: string) {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(
        prev[j] + 1,
        prev[j - 1] + 1,
        diag + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Dos palabras son la misma si son iguales, una empieza por la otra (≥5 letras) o solo cambia una letra (erratas). */
export function mismaPalabra(a: string, b: string) {
  if (a === b) return true;
  if (/^\d+$/.test(a) || /^\d+$/.test(b)) return false;
  const [c, l] = a.length <= b.length ? [a, b] : [b, a];
  if (c.length >= 5 && l.startsWith(c)) return true;
  return l.length >= 5 && distancia(a, b) <= (l.length >= 9 ? 2 : 1);
}

/** Parecido entre 0 y 1 (Dice sobre palabras, admitiendo erratas). */
export function parecido(a: string, b: string) {
  const pa = palabras(a);
  const pb = palabras(b);
  if (!pa.length || !pb.length) return 0;
  let comunes = 0;
  const usadas = new Set<number>();
  for (const w of pa) {
    const k = pb.findIndex((x, i) => !usadas.has(i) && mismaPalabra(w, x));
    if (k >= 0) {
      usadas.add(k);
      comunes++;
    }
  }
  return (2 * comunes) / (pa.length + pb.length);
}

/**
 * Servicios genéricos: en el PDF llevan detrás el detalle de cada coche («TRABAJO ELEC. EN GENERAL cambiar lámparas»).
 * En el inventario es un solo servicio; el detalle se queda en la orden.
 */
const GENERICOS = [
  {
    nombre: 'Trabajo elec. en general',
    empieza: /^trabajos? elec[a-z]* en general\b/,
  },
  {
    nombre: 'Mano de obra de tacógrafos',
    empieza: /^mano de obra de tacografos?\b/,
  },
];

export function servicioGenerico(
  descripcion: string | undefined,
): string | null {
  const t = (descripcion ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return GENERICOS.find((g) => g.empieza.test(t))?.nombre ?? null;
}

export const hayGenerico = (
  catalogo: ProductoCatalogo[],
  kind: string,
  generico: string,
) => catalogo.some((p) => p.kind === kind && seLlama(p, generico));

const codigoLimpio = (c: string | null | undefined) =>
  (c ?? '').trim().toUpperCase().replace(/\s+/g, '');

/**
 * Busca en el inventario el servicio o recambio de una línea de la orden.
 * Primero por código (referencia o código de barras); si no, por nombre parecido (≥ 0,8) del mismo tipo.
 */
export function buscarEnCatalogo(
  catalogo: ProductoCatalogo[],
  linea: { codigo?: string; descripcion?: string },
  kind: 'pieza' | 'servicio',
): Coincidencia | null {
  const cod = codigoLimpio(linea.codigo);
  if (kind === 'pieza' && cod.length >= 3) {
    const porCodigo = catalogo.find(
      (p) =>
        p.id.toUpperCase() === cod ||
        codigoLimpio(p.barcode) === cod ||
        p.alias?.some((a) => codigoLimpio(a) === cod),
    );
    if (porCodigo) return { id: porCodigo.id, name: porCodigo.name, puntos: 1 };
  }
  const generico =
    kind === 'servicio' ? servicioGenerico(linea.descripcion) : null;
  if (generico) {
    const p = catalogo.find((x) => x.kind === kind && seLlama(x, generico));
    if (p) return { id: p.id, name: p.name, puntos: 1 };
    return null;
  }
  let mejor: Coincidencia | null = null;
  for (const p of catalogo) {
    if ((p.kind || 'pieza') !== kind) continue;
    const s = Math.max(
      ...[p.name, ...(p.alias ?? [])].map((n) =>
        parecido(linea.descripcion ?? '', n),
      ),
    );
    if (s >= 0.8 && (!mejor || s > mejor.puntos))
      mejor = { id: p.id, name: p.name, puntos: Math.round(s * 100) / 100 };
  }
  return mejor;
}

export const tipoDeLinea = (seccion: string): 'pieza' | 'servicio' =>
  /recambio|material|pieza/i.test(seccion) ? 'pieza' : 'servicio';

/** Nombre bonito para el inventario: «VERIFICACIÓN Y PRECINTAJE DE TACÓGRAFO ANALOGICO.» → «Verificación y precintaje de tacógrafo analogico» */
export function nombreCatalogo(desc: string) {
  const t = desc
    .replace(/\s+/g, ' ')
    .replace(/[.\s]+$/, '')
    .trim();
  if (!t) return t;
  const mayus = t === t.toUpperCase();
  return mayus ? t.charAt(0) + t.slice(1).toLowerCase() : t;
}

/** Código (SKU) nuevo y libre: la referencia del recambio si la hay; si no, SERV-/PZ- + palabras. */
export function nuevoId(
  existentes: Set<string>,
  kind: 'pieza' | 'servicio',
  codigo: string,
  nombre: string,
) {
  const cod = codigoLimpio(codigo).replace(/[^A-Z0-9-]/g, '');
  const pref = kind === 'servicio' ? 'SERV' : 'PZ';
  const slug =
    palabras(nombre)
      .slice(0, 3)
      .map((w) => w.slice(0, 6).toUpperCase())
      .join('-') || 'ITEM';
  const base =
    kind === 'pieza' && cod.length >= 3 ? cod : `${pref}-${slug}`.slice(0, 32);
  let id = base;
  for (let i = 2; existentes.has(id); i++) id = `${base}-${i}`;
  existentes.add(id);
  return id;
}
