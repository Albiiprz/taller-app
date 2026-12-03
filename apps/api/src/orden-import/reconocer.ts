// Saber qué pieza del inventario es cada línea de un albarán u orden, aunque venga con otro nombre.
// «988185 -* PUERTA CENTRAL DER. SLX» es «Puerta central derecha SLX»; «Lámpara 24 V 21 W» no es la de 24 V 4 W.

import {
  buscarEnCatalogo,
  mismaPalabra,
  palabras,
  parecido,
  type Coincidencia,
  type ProductoCatalogo,
} from './catalogo';

export type Reconocida = {
  /** Es esta, sin duda. */
  seguro: Coincidencia | null;
  /** Puede ser una de estas: se pregunta. */
  parecidas: Coincidencia[];
};

const llano = (t: string) =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

type Datos = Record<string, Set<string>>;

/** Lo que distingue una pieza de otra: voltios, vatios, medidas, lado, modelo… */
export function datosDe(texto: string): Datos {
  const t = ` ${llano(texto).replace(/,(?=\d)/g, '.')} `;
  const todos = (re: RegExp, k = 1) =>
    new Set([...t.matchAll(re)].map((m) => m[k].replace(/\s+/g, '')));
  return {
    voltios: todos(
      /[^\w.](\d{1,2}(?:\s?[/-]\s?\d{1,2})?)\s?-?v(?:olts?|oltios)?(?![a-z])/g,
    ),
    vatios: todos(/[^\w.](\d{1,3}(?:\/\d{1,2})?)\s?w(?:att?s?)?(?![a-z0-9])/g),
    amperios: todos(/[^\w.](\d{1,3})\s?a(?:mp)?(?![a-z0-9])/g),
    ah: todos(/[^\w.](\d{1,3}(?:\.\d)?)\s?ah(?![a-z])/g),
    mm: todos(/[^\w.](\d{1,3}(?:\.\d{1,2})?)\s?(?:mm|m\/m)(?![a-z])/g),
    litros: todos(/[^\w.](\d{1,3})\s?(?:l|litros?)(?![a-z0-9])/g),
    medida: todos(/(\d{1,4}(?:\.\d+)?\s?[x×]\s?\d{1,4}(?:\.\d+)?)/g),
    pulgada: todos(/[^\d/](\d{1,2}\/\d{1,2})(?=[^\d/w]|\s?ors)/g),
    lado: new Set(
      [
        /\b(der|dch|dcha|dcho|derech[ao])\b/.test(t) && 'derecha',
        /\b(izq|izqd[ao]|izquierd[ao])\b/.test(t) && 'izquierda',
      ].filter((x): x is string => !!x),
    ),
    sitio: todos(
      /\b(delanter|traser|lateral|superior|inferior|interior|exterior)/g,
    ),
    tipo: todos(/\b(macho|hembra)\b/g),
    presion: todos(/\b(alta|baja)\b/g),
    color: todos(/\b(roj[ao]|azul|amarill[ao]|verde|negr[ao]|blanc[ao])\b/g),
    lampara: todos(/\b((?:h|w|p|r|t|c)\d{1,2}(?:\/\d{1,2})?w?)\b/g),
    correa: todos(/\b((?:\d?pk|avx|spa|spz)\d{2,}(?:\s?[x×]\s?\d+)?)\b/g),
    modelo: todos(
      /\b(slxe|slxi|slx|smx|sl|sdn-?\d+|tm\s?\d{2}|qp\s?\d{2}|advancer)\b/g,
    ),
    marca: todos(
      /\b(osram|hella|valeo|varta|bosch|philips|conti|scame|spal|vignal|fae|mercedes|iveco|renault|volvo|scania|daf|man)\b/g,
    ),
  };
}

/** Los dos lo dicen y no coinciden: no puede ser la misma. */
const choca = (a: Datos, b: Datos) =>
  Object.keys(a).some(
    (k) =>
      a[k].size > 0 && b[k].size > 0 && ![...a[k]].some((x) => b[k].has(x)),
  );

const FUERTES = [
  'voltios',
  'vatios',
  'amperios',
  'ah',
  'mm',
  'medida',
  'pulgada',
  'lado',
  'tipo',
  'presion',
  'correa',
];
/** Uno dice un dato importante y el otro no: puede ser otra. */
const falta = (a: Datos, b: Datos) =>
  FUERTES.some((k) => a[k].size > 0 !== b[k].size > 0);

const codigo = (c: string | null | undefined) =>
  (c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const ABREVIADAS: Record<string, string> = {
  der: 'derecha',
  dch: 'derecha',
  dcha: 'derecha',
  derecho: 'derecha',
  izq: 'izquierda',
  izqd: 'izquierda',
  izquierdo: 'izquierda',
  inf: 'inferior',
  sup: 'superior',
  cen: 'central',
  cent: 'central',
  comp: 'compresor',
  lamp: 'lampara',
  bat: 'bateria',
  term: 'terminal',
  interr: 'interruptor',
  torn: 'tornillo',
};
/** Con las abreviaturas escritas enteras y sin los códigos sueltos de delante. */
const entero = (t: string) =>
  llano(t)
    .replace(/^[\s*]*\d{5,}\s*-?\s*\*?/, ' ')
    .replace(/(\d)\s*[x×]\s*(?=\d)/g, '$1x')
    .replace(/(\d)[.,](?=\d)/g, '$1p')
    .replace(/\br-?134-?a\b/g, 'r134a')
    .replace(/\b([hwprt])-(\d{1,2})\b/g, '$1$2')
    .replace(/(\d)(?=(?:ors|leds?|uds?|pz|volts?)\b)/g, '$1 ')
    .replace(/(\d)\s?m\/m\b/g, '$1mm')
    .replace(/(\d)\s?-\s?v\b/g, '$1v')
    .replace(/\bvolts?\b/g, 'v')
    .replace(/([a-z]{4,})(?=\d)/g, '$1 ')
    .replace(/[a-z]+/g, (w) => ABREVIADAS[w] ?? w);

/** Todas las palabras del nombre salen en el texto. */
function contenido(nombre: string, texto: string) {
  const n = palabras(nombre);
  const t = new Set(palabras(texto));
  return n.length >= 3 && n.every((w) => t.has(w));
}

/** A los dos les sobra alguna palabra: no es el mismo nombre más corto, es otro. */
function distintos(a: string, b: string) {
  const [pa, pb] = [palabras(a), palabras(b)];
  return (
    pa.some((w) => !pb.some((x) => mismaPalabra(w, x))) &&
    pb.some((w) => !pa.some((x) => mismaPalabra(w, x)))
  );
}

export function reconocer(
  catalogo: ProductoCatalogo[],
  linea: { codigo?: string; descripcion?: string },
  /** Piezas que este proveedor ya vende con otra referencia: no son la misma, aunque se llamen igual. */
  otras: Set<string> = new Set(),
): Reconocida {
  const piezas = catalogo.filter((p) => (p.kind || 'pieza') === 'pieza');
  const cod = codigo(linea.codigo);
  const hecho = (p: ProductoCatalogo): Reconocida => ({
    seguro: { id: p.id, name: p.name, puntos: 1 },
    parecidas: [],
  });
  const codigos = (p: ProductoCatalogo) =>
    [p.id, p.barcode, ...(p.alias ?? []).filter((a) => !/\s/.test(a))]
      .map(codigo)
      .filter((c) => c.length >= 3);
  if (cod.length >= 3) {
    const p = piezas.find((x) => codigos(x).includes(cod));
    if (p) return hecho(p);
  }
  const desc = linea.descripcion ?? '';
  // La referencia va metida en el nombre («KIT … - E945144»)
  const sueltos = desc
    .split(/[\s()=*]+/)
    .map(codigo)
    .filter((w) => w.length >= 5 && /\d{4}/.test(w));
  if (sueltos.length) {
    const p = piezas.find((x) => codigos(x).some((c) => sueltos.includes(c)));
    if (p && !otras.has(p.id) && !choca(datosDe(desc), datosDe(p.name)))
      return hecho(p);
  }
  const texto = entero(desc);
  const suyos = datosDe(desc);
  const cuantas = palabras(texto).length;
  if (!cuantas) return { seguro: null, parecidas: [] };
  const halladas = piezas
    .map((p) => {
      let puntos = 0;
      let entera = false;
      for (const n of [
        p.name,
        ...(p.alias ?? []).filter((a) => /\s/.test(a) || a === p.name),
      ]) {
        const d = datosDe(n);
        if (choca(suyos, d)) continue;
        const e = entero(n);
        let s = parecido(texto, e);
        if (s < 0.8 && contenido(e, texto)) s = 0.8;
        // Cada uno con una palabra que el otro no tiene («retén lateral» y «retén trasero»)
        if (s >= 0.8 && s < 0.97 && distintos(texto, e)) s = 0.75;
        if (s >= 0.8 && s < 0.97 && falta(suyos, d)) s = 0.75;
        if (s > puntos) puntos = s;
        if (s >= 0.97) entera = true;
      }
      return { p, puntos, entera };
    })
    .filter((x) => x.puntos >= 0.5)
    .sort((a, b) => b.puntos - a.puntos);
  const [uno, dos] = halladas;
  const parecidas = halladas
    .slice(0, 3)
    .filter((x) => x.puntos >= 0.55)
    .map(({ p, puntos }) => ({
      id: p.id,
      name: p.name,
      puntos: Math.round(puntos * 100) / 100,
    }));
  const claro =
    !!uno &&
    uno.puntos >= 0.8 &&
    !otras.has(uno.p.id) &&
    (!dos || dos.puntos < uno.puntos - 0.04) &&
    // «Interruptor» a secas puede ser cualquiera
    (cuantas >= 2 || (uno.entera && !cod));
  return claro
    ? {
        seguro: {
          id: uno.p.id,
          name: uno.p.name,
          puntos: Math.round(uno.puntos * 100) / 100,
        },
        parecidas: [],
      }
    : { seguro: null, parecidas };
}

/** Para las órdenes: las piezas se reconocen como en los albaranes; los servicios, como siempre. */
export const unirLinea = (
  catalogo: ProductoCatalogo[],
  linea: { codigo?: string; descripcion?: string },
  kind: 'pieza' | 'servicio',
): Coincidencia | null =>
  kind === 'pieza'
    ? reconocer(catalogo, linea).seguro
    : buscarEnCatalogo(catalogo, linea, kind);

// ── Nombre limpio para una pieza nueva ─────────────────────

const TILDES: Record<string, string> = {
  lampara: 'lámpara',
  lamparas: 'lámparas',
  bateria: 'batería',
  baterias: 'baterías',
  tacografo: 'tacógrafo',
  tacografos: 'tacógrafos',
  valvula: 'válvula',
  posicion: 'posición',
  galibo: 'gálibo',
  conexion: 'conexión',
  transmision: 'transmisión',
  expansion: 'expansión',
  boton: 'botón',
  bombin: 'bombín',
  electrico: 'eléctrico',
  electrica: 'eléctrica',
  electronico: 'electrónico',
  hidraulico: 'hidráulico',
  neumatico: 'neumático',
  torica: 'tórica',
  maletin: 'maletín',
  union: 'unión',
  sujecion: 'sujeción',
  presion: 'presión',
  aceite: 'aceite',
  calefaccion: 'calefacción',
  ventilacion: 'ventilación',
  termostato: 'termostato',
  reten: 'retén',
  adhesiva: 'adhesiva',
  plastico: 'plástico',
  metalico: 'metálico',
  cilindro: 'cilindro',
  bisagra: 'bisagra',
  relé: 'relé',
  rele: 'relé',
  piston: 'pistón',
  direccion: 'dirección',
  analogico: 'analógico',
  traccion: 'tracción',
  camion: 'camión',
  furgon: 'furgón',
  nylon: 'nailon',
};
const SIGLAS = new Set([
  'led',
  'dtco',
  'kitas',
  'mtco',
  'tco',
  'vdo',
  'dsrc',
  'gnss',
  'gps',
  'gsm',
  'adr',
  'can',
  'can-r',
  'pvc',
  'agm',
  'slx',
  'smx',
  'sdn',
  'abs',
  'ebs',
  'usb',
  'ors',
  'ip67',
  'din',
  'fae',
  'tk',
  'evo',
  'mb',
  'r134a',
  'obd',
  'ecu',
  'esi',
  'bf',
  'efb',
]);
const MARCAS = new Set([
  'osram',
  'hella',
  'valeo',
  'varta',
  'bosch',
  'philips',
  'conti',
  'continental',
  'scame',
  'spal',
  'vignal',
  'mercedes',
  'actros',
  'iveco',
  'renault',
  'volvo',
  'scania',
  'thermo',
  'king',
  'webasto',
  'dirna',
  'aumovio',
  'fiat',
  'massey',
  'ebro',
  'torx',
  'fakra',
  'temflex',
  'advancer',
  'wurth',
  'teller',
]);

const MINUSCULAS = new Set([
  'por',
  'con',
  'para',
  'del',
  'los',
  'las',
  'kit',
  'rel',
  'sin',
]);

function palabraLimpia(
  w: string,
  gritado: boolean,
  masculino: boolean,
): string {
  if (/[-/]/.test(w) && /[a-z]{2}/i.test(w) && !/^[a-z]{2,4}-\d+$/i.test(w))
    return w
      .split(/([-/])/)
      .map((x) => (/^[-/]$/.test(x) ? x : palabraLimpia(x, gritado, masculino)))
      .join('');
  const pelada = llano(w).replace(/^\(|[).,;]+$/g, '');
  if (/^slx[ie]$/.test(pelada)) return `SLX${pelada.slice(3)}`;
  if (SIGLAS.has(pelada)) return w.toUpperCase();
  if (MARCAS.has(pelada))
    return w.replace(
      /[a-z]+/i,
      (x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase(),
    );
  const largo = ABREVIADAS[pelada];
  if (largo && /^[a-z]+\.?$/i.test(w))
    return masculino ? largo.replace(/^(derech|izquierd)a$/, '$1o') : largo;
  if (/^(V|A|W|Ah|mm)$/.test(w)) return w;
  if (/^[a-z]{1,4}-?\d+[a-z]?$/i.test(pelada)) return w.toUpperCase();
  if (/\d/.test(w)) return w;
  const min =
    gritado ||
    MINUSCULAS.has(pelada) ||
    /^[A-ZÁÉÍÓÚÑ]{4,}$/.test(w) ||
    /^\(?[A-ZÁÉÍÓÚÑ][a-zñ]/.test(w)
      ? w.toLowerCase()
      : w;
  return min.replace(/[a-zñáéíóú]+/i, (x) => TILDES[llano(x)] ?? x);
}

/** «988185 -* PUERTA CENTRAL DER. SLX ( 082115 )» → «Puerta central derecha SLX» */
export function nombreLimpio(desc: string, ref = ''): string {
  const propio = /\d/.test(ref) ? codigo(ref) : '';
  let t = desc.replace(/\s+/g, ' ').trim();
  t = t
    .replace(/\(([^)]*)\)/g, (todo, d: string) =>
      /^\s*[a-z]{0,3}\.?\s?\d{3,}[a-z0-9.-]*\s*$/i.test(d) ||
      (propio && codigo(d).startsWith(propio))
        ? ' '
        : todo,
    )
    .replace(/^[\s*]*\d{5,}\s*-?\s*/, '')
    .replace(/=\s*(?:[a-z]{1,4}\s*)?[a-z0-9.-]*\d{3,}[a-z0-9.-]*/gi, ' ')
    .replace(/\bes pce\b.*$/i, ' ')
    .replace(/\*+\s*\d*/g, ' ')
    .replace(/\s+-\s+[A-Z0-9]*\d{4,}[A-Z0-9]*$/i, '');
  if (propio.length >= 5)
    t = t
      .split(' ')
      .filter((w) => codigo(w) !== propio)
      .join(' ');
  const N = '(?<![\\w.,/])(\\d+(?:[.,/]\\d+)?)';
  t = t
    .replace(/([a-zñ]{2,})\.(?=[a-z])/gi, '$1. ')
    .replace(/\)(?=\w)/g, ') ')
    .replace(/([a-z])(?=\()/gi, '$1 ')
    .replace(
      new RegExp(`${N}\\s*-?\\s*v(?:olts?)?(?![\\w])\\.?`, 'gi'),
      '$1 V ',
    )
    .replace(new RegExp(`${N}\\s*ah(?![\\w])\\.?`, 'gi'), '$1 Ah ')
    .replace(new RegExp(`${N}\\s*w(?![\\w])\\.?`, 'gi'), '$1 W ')
    .replace(/(?<![\w.,/])(\d{1,3})\s?a(?![\w.])/gi, '$1 A ')
    .replace(/(\d)\s*(?:mm|m\/m)(?![a-z0-9])/gi, '$1 mm ')
    .replace(/(\d)\s*[x×]\s*(?=\d)/gi, '$1 × ')
    .replace(/(\d)\.(?=\d+ (?:mm|V|A|W|Ah)\b)/g, '$1,')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\(\s*\)/g, ' ')
    .replace(/(\w)\s*\+\s*(?=\w)/g, '$1 + ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-.*,]+|[\s\-.*,]+$/g, '');
  if (!/[a-zñ]{3}/i.test(t)) return desc.replace(/\s+/g, ' ').trim();
  const ws = t.split(' ');
  const gritado = t === t.toUpperCase();
  // «Puerta der.» → derecha; «piloto lateral izq.» → izquierdo: manda la palabra de antes
  const masculinoEn = (i: number) => {
    for (let k = i - 1; k >= 0; k--) {
      const w = llano(ws[k]).replace(/[^a-z]/g, '');
      if (w.length < 3 || /(al|ar|ior)$/.test(w)) continue;
      return !/(as?|ion|dad)$/.test(w);
    }
    return true;
  };
  const s = ws
    .map((w, i) => palabraLimpia(w, gritado, masculinoEn(i)))
    .join(' ');
  return (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 120);
}

/** Con lo que se aprende: un nombre de al menos dos palabras y no larguísimo. */
export const seAprende = (desc: string) =>
  desc.length <= 120 && palabras(desc).length >= 2;

/** Apunta cómo llama a esta pieza el proveedor, para la próxima vez. */
export async function aprender(
  db: { query: (t: string, v?: unknown[]) => Promise<unknown> },
  productId: string,
  desc: string,
  noteId: string | null = null,
) {
  const d = desc.replace(/\s+/g, ' ').trim();
  if (!seAprende(d)) return;
  await db.query(
    `INSERT INTO product_aliases (product_id, alias, note_id) SELECT $1, $2, $3
     WHERE NOT EXISTS (SELECT 1 FROM products WHERE id = $1 AND lower(name) = lower($2))
       AND NOT EXISTS (SELECT 1 FROM product_aliases WHERE product_id = $1 AND lower(alias) = lower($2))`,
    [productId, d, noteId],
  );
}
