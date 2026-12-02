// Tiempo de mano de obra de cada servicio, sacado de las órdenes importadas.
//
// En el programa del taller, las «unidades» de la mano de obra por horas son horas
// (0,5 × 37 €/h). Los trabajos de precio cerrado (una verificación) ponen 1, y eso no es una hora:
// ahí no se inventa el tiempo, se escribe al revisar o en el inventario.

import { tipoDeLinea } from './catalogo';
import type { OrdenImportada } from './parse-orden';

type Linea = OrdenImportada['lineas'][number];

/** Tarifas por hora conocidas; a estas se suman las que aparezcan con unidades partidas (0,75, 3,5…). */
const TARIFAS_HORA = [37, 42];

const partida = (n: number) => Math.abs(n - Math.round(n)) > 0.001;
const manoDeObra = (l: Linea) => tipoDeLinea(l.seccion) === 'servicio';

export function tarifasPorHora(lineas: Linea[]) {
  const t = new Set<number>(TARIFAS_HORA);
  for (const l of lineas)
    if (manoDeObra(l) && partida(Number(l.unidades)) && Number(l.precio) > 0)
      t.add(Number(l.precio));
  return t;
}

/** Horas de una línea de mano de obra, o null si es de precio cerrado. */
export function horasDeLinea(l: Linea, tarifas: Set<number>): number | null {
  const ud = Number(l.unidades);
  if (!manoDeObra(l) || !(ud > 0)) return null;
  return partida(ud) || tarifas.has(Number(l.precio)) ? ud : null;
}

/** Minutos que se guardan: lo que se puso al revisar; si no viene, lo que dice el PDF. */
export function minutosDeLinea(l: Linea, tarifas: Set<number>): number | null {
  if (!manoDeObra(l)) return null;
  const h = l.horas === undefined ? horasDeLinea(l, tarifas) : l.horas;
  const min = Math.round(Number(h ?? 0) * 60);
  return min > 0 && min <= 100 * 60 ? min : null;
}
