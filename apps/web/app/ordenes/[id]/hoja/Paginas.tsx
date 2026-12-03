'use client';

// Hojas iguales: si el contenido no cabe en una, sigue en otra con la misma base (arriba, abajo y firmas en el mismo sitio).

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Una fila de la tabla (`<tr>`). Las de título de apartado (`titulo`) no se quedan solas al final y se repiten al seguir. */
export type Fila = { key: string; nodo: ReactNode; titulo?: string; importe?: number };
export type Pagina = { n: number; total: number; ultima: boolean; suma: number };

const PX_MM = 96 / 25.4;
const ALTO = 271 * PX_MM; // A4 sin márgenes, con un poco de aire

/** Reparte las filas: en cada hoja caben `hueco` px y en la última (lleva los totales) `huecoFin`. */
export function repartir(altos: number[], titulos: boolean[], hueco: number, huecoFin: number): number[][] {
  if (altos.reduce((a, b) => a + b, 0) <= huecoFin) return [altos.map((_, i) => i)];
  const hojas: number[][] = [[]];
  let usado = 0;
  altos.forEach((h, i) => {
    const actual = hojas[hojas.length - 1];
    const conSiguiente = titulos[i] ? h + (altos[i + 1] ?? 0) : h;
    if (actual.length && usado + conSiguiente > hueco) { hojas.push([]); usado = 0; }
    const hoja = hojas[hojas.length - 1];
    // Al seguir en otra hoja se repite el título del apartado
    if (!hoja.length && hojas.length > 1 && !titulos[i]) {
      const t = titulos.lastIndexOf(true, i);
      if (t >= 0) { hoja.push(-1 - t); usado += altos[t]; }
    }
    hoja.push(i);
    usado += h;
  });
  // Si la última no deja sitio a los totales, lo que sobra pasa a otra hoja
  const alto = (h: number[]) => h.reduce((a, i) => a + (i >= 0 ? altos[i] : altos[-1 - i]), 0);
  const ultima = hojas[hojas.length - 1];
  const pasan: number[] = [];
  while (ultima.length > 1 && alto(ultima) > huecoFin) pasan.unshift(ultima.pop()!);
  if (ultima.length > 1 && titulos[ultima[ultima.length - 1]] && pasan.length) pasan.unshift(ultima.pop()!);
  if (pasan.length) {
    const t = titulos.lastIndexOf(true, pasan[0]);
    hojas.push(titulos[pasan[0]] || t < 0 ? pasan : [-1 - t, ...pasan]);
  }
  return hojas;
}

export default function Paginas({ clase = "", arriba, cabecera, filas, columnas, fin }: {
  clase?: string;
  arriba: (p: Pagina) => ReactNode;
  /** El `<tr>` con los títulos de la tabla. */
  cabecera: ReactNode;
  filas: Fila[];
  columnas: number;
  /** Lo de abajo, igual en todas: en la última, los totales; en las demás, lo que suma hasta ahí. */
  fin: (p: Pagina) => ReactNode;
}) {
  const medir = useRef<HTMLElement>(null);
  const [hojas, setHojas] = useState<number[][]>([filas.map((_, i) => i)]);
  const titulos = filas.map((f) => f.titulo !== undefined);
  const huella = JSON.stringify([titulos, filas.map((f) => f.key)]);

  useEffect(() => {
    const c = medir.current;
    if (!c) return;
    const calcular = () => {
      const alto = (s: string) => c.querySelector<HTMLElement>(s)?.getBoundingClientRect().height ?? 0;
      const altos = [...c.querySelectorAll<HTMLElement>("tbody > tr")].map((x) => x.getBoundingClientRect().height);
      const libre = ALTO - alto(".oi-arriba") - alto("thead");
      const nuevas = repartir(altos, JSON.parse(huella)[0] as boolean[], Math.max(libre - alto(".oi-media"), 60), Math.max(libre - alto(".oi-fin:not(.oi-media)"), 60));
      setHojas((v) => (JSON.stringify(v) === JSON.stringify(nuevas) ? v : nuevas));
    };
    calcular();
    // Al cargar las letras, los logos o las firmas cambian los altos
    const o = new ResizeObserver(calcular);
    c.querySelectorAll(".oi-arriba, .oi-fin, tbody").forEach((x) => o.observe(x));
    return () => o.disconnect();
  }, [huella]);

  const validas = hojas.flat().every((i) => i < filas.length) && hojas.flat().filter((i) => i >= 0).length === filas.length ? hojas : [filas.map((_, i) => i)];
  const total = validas.length;
  const sumaHasta = (n: number) => validas.slice(0, n + 1).flat().reduce((s, i) => s + (i >= 0 ? filas[i].importe ?? 0 : 0), 0);
  const muestra: Pagina = { n: 1, total: 2, ultima: true, suma: 0 };

  return (
    <div className={`oi-paginas ${clase}`}>
      {validas.map((is, n) => {
        const p: Pagina = { n: n + 1, total, ultima: n === total - 1, suma: sumaHasta(n) };
        return (
          <article key={n} className={`oi${n > 0 ? " oi-otra" : ""}`}>
            <div className="oi-arriba">{arriba(p)}</div>
            <table className="oi-table">
              <thead>{cabecera}</thead>
              <tbody>
                {is.map((i) => (i >= 0 ? <FilaDe key={filas[i].key} f={filas[i]} /> : <tr key={`r${i}`} className="oi-sec oi-repetida"><td colSpan={columnas}>{filas[-1 - i].titulo} (sigue)</td></tr>))}
              </tbody>
            </table>
            <div className="oi-fin">{fin(p)}</div>
          </article>
        );
      })}
      <article ref={medir} className="oi oi-medir" aria-hidden="true">
        <div className="oi-arriba">{arriba(muestra)}</div>
        <table className="oi-table"><thead>{cabecera}</thead><tbody>{filas.map((f) => <FilaDe key={f.key} f={f} />)}</tbody></table>
        <div className="oi-fin">{fin(muestra)}</div>
        <div className="oi-fin oi-media">{fin({ ...muestra, ultima: false })}</div>
      </article>
      <style jsx global>{`
        .oi-arriba, .oi-fin { display: flow-root; }
        .oi-paginas .oi { position: relative; }
        .oi-paginas .oi-fin { margin-top: auto; }
        .oi-paginas .oi-signs { margin-top: 0; padding-top: 12px; }
        .oi-paginas .oi-otra { margin-top: 18px; }
        .oi-hoja { font-weight: 800; color: #003172; }
        .oi-paginas .oi-medir { position: absolute; left: -9999px; top: 0; width: 183mm; max-width: none; min-height: 0; padding: 0; display: block; visibility: hidden; box-shadow: none; }
        .hoja-screen > .oi-paginas { position: relative; overflow: clip; max-width: min(210mm, calc(100% - 32px)); margin: 0 auto; }
        @media (max-width: 640px) {
          .hoja-screen > .oi-paginas { max-width: calc(100% - 24px); }
        }
        @media print {
          .hoja-screen > .oi-paginas { max-width: none; overflow: visible; }
          .oi-paginas .oi-medir { display: none !important; }
          .oi-paginas .oi { break-after: page; break-inside: avoid; }
          .oi-paginas .oi:nth-last-of-type(2) { break-after: auto; }
          .oi-paginas .oi-otra { margin-top: 0; }
        }
      `}</style>
    </div>
  );
}

function FilaDe({ f }: { f: Fila }) {
  return <>{f.nodo}</>;
}
