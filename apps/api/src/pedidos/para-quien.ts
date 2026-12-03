// Para quién es un pedido de material: un cliente o el taller. Se busca en la foto (matrícula o nombre de un cliente).

import { enFilas } from '../albaranes/parse-albaran';
import type { Hoja } from '../albaranes/ocr';
import { isPlaceholderClient } from '../datos/datos.helpers';

export type Para =
  | { tipo: 'cliente'; clienteId: string | null; nombre: string }
  | { tipo: 'taller' };
export type ClienteCorto = { id: string | number; name: string };

const MATRICULA = /^(R?\d{4}[A-Z]{3}|[A-Z]{1,2}\d{4}[A-Z]{1,2})$/;
const SOCIEDAD = new Set([
  'sl',
  'sa',
  'slu',
  'sau',
  'sll',
  'cb',
  'sc',
  'scl',
  'coop',
  's',
  'l',
  'a',
  'c',
  'b',
  'u',
  'y',
  'e',
]);

const palabras = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
/** Las palabras del nombre, sin «S.L.» y parecidos. */
export const nombreLimpio = (t: string) =>
  palabras(t).filter((w) => !SOCIEDAD.has(w));

/** Las matrículas que salen en la hoja («1234 BCD» o «1234-BCD»). */
export function matriculasEn(hoja: Hoja): string[] {
  const out = new Set<string>();
  for (const f of enFilas(hoja.palabras)) {
    const ws = f.map((p) => p.t.toUpperCase().replace(/[^A-Z0-9]/g, ''));
    ws.forEach((w, i) => {
      for (const x of [w, w + (ws[i + 1] ?? '')])
        if (MATRICULA.test(x)) out.add(x);
    });
  }
  return [...out];
}

/**
 * El cliente cuyo nombre sale entero en la hoja. Hacen falta al menos dos palabras (un nombre suelto puede ser
 * el de quien hizo el pedido) y que no sea el proveedor ni el propio taller.
 */
export function clienteEnHoja(
  hoja: Hoja,
  clientes: ClienteCorto[],
  proveedor: string,
): ClienteCorto | null {
  // Cada renglón por separado, para no juntar el final de uno con el principio de otro
  const texto = enFilas(hoja.palabras)
    .map((f) => ` ${nombreLimpio(f.map((p) => p.t).join(' ')).join(' ')} `)
    .join('|');
  const prov = nombreLimpio(proveedor);
  const halla = clientes
    .map((c) => ({ c, ws: nombreLimpio(c.name) }))
    .filter(
      ({ c, ws }) =>
        ws.filter((w) => w.length >= 3).length >= 2 &&
        ws.join('').length >= 9 &&
        !isPlaceholderClient(c.name) &&
        !ws.includes('malu') &&
        !(
          prov.length > 0 &&
          (prov.every((w) => ws.includes(w)) ||
            ws.every((w) => prov.includes(w)))
        ) &&
        texto.includes(` ${ws.join(' ')} `),
    )
    .sort((a, b) => b.ws.length - a.ws.length);
  if (!halla.length) return null;
  const [uno, ...resto] = halla;
  const entero = ` ${uno.ws.join(' ')} `;
  // Si salen dos clientes distintos, no se sabe cuál
  return resto.every((x) => entero.includes(` ${x.ws.join(' ')} `))
    ? uno.c
    : null;
}
