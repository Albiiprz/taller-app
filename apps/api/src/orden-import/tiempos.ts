// Tiempo de mano de obra de cada servicio, sacado de las órdenes importadas.
// En el programa del taller, 1 unidad de mano de obra es 1 hora (0,5 = media hora).

import { tipoDeLinea } from './catalogo';
import type { OrdenImportada } from './parse-orden';

type Linea = OrdenImportada['lineas'][number];

/** Horas de una línea de mano de obra; null si no lleva unidades. */
export function horasDeLinea(l: Linea): number | null {
  const ud = Number(l.unidades);
  return tipoDeLinea(l.seccion) === 'servicio' && ud > 0 ? ud : null;
}

/** Minutos que se guardan: lo que se puso al revisar; si no viene, lo que dice el PDF. */
export function minutosDeLinea(l: Linea): number | null {
  if (tipoDeLinea(l.seccion) !== 'servicio') return null;
  const h = l.horas === undefined ? horasDeLinea(l) : l.horas;
  const min = Math.round(Number(h ?? 0) * 60);
  return min > 0 && min <= 100 * 60 ? min : null;
}
