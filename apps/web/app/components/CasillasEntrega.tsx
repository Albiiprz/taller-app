'use client';

// Lo que el cliente marca al revisar la orden, antes de firmar la entrega. Luego sale marcado en su hoja.

import type { Elecciones } from "../core/ordenApi";

export type Marcadas = { piezas: Elecciones["piezas"] | null; imprevisto: Elecciones["imprevisto"] | null; autorizo: boolean };
export const SIN_MARCAR: Marcadas = { piezas: null, imprevisto: null, autorizo: false };
/** Las tres contestadas (o null si falta alguna). */
export function elegidas(m: Marcadas): Elecciones | null {
  return m.piezas && m.imprevisto && m.autorizo ? { piezas: m.piezas, imprevisto: m.imprevisto, autorizo: true } : null;
}

export default function CasillasEntrega({ valor, onChange, grande = false }: { valor: Marcadas; onChange: (m: Marcadas) => void; grande?: boolean }) {
  const t = grande ? "text-[18px]" : "text-[15px]";
  const boton = (on: boolean) => `flex flex-1 items-center justify-center rounded-xl border-2 px-3 font-bold ${grande ? "min-h-14 text-[19px]" : "min-h-11 text-[16px]"} ${on ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-300 bg-white text-[#0f2a44]"}`;
  return (
    <div className={`space-y-3 text-[#0f2a44] ${t}`}>
      <div role="radiogroup" aria-label="Piezas sustituidas">
        <p className="mb-1.5 font-semibold">¿Deseas recoger las piezas sustituidas de tu vehículo?</p>
        <div className="flex gap-3">
          <button type="button" role="radio" aria-checked={valor.piezas === "SI"} className={boton(valor.piezas === "SI")} onClick={() => onChange({ ...valor, piezas: "SI" })}>Sí</button>
          <button type="button" role="radio" aria-checked={valor.piezas === "NO"} className={boton(valor.piezas === "NO")} onClick={() => onChange({ ...valor, piezas: "NO" })}>No</button>
        </div>
      </div>
      <div role="radiogroup" aria-label="Imprevistos">
        <p className="mb-1.5 font-semibold">En el caso de surgir algún imprevisto:</p>
        <div className="flex gap-3">
          <button type="button" role="radio" aria-checked={valor.imprevisto === "AVISO"} className={boton(valor.imprevisto === "AVISO")} onClick={() => onChange({ ...valor, imprevisto: "AVISO" })}>Aviso por teléfono</button>
          <button type="button" role="radio" aria-checked={valor.imprevisto === "PROCEDER"} className={boton(valor.imprevisto === "PROCEDER")} onClick={() => onChange({ ...valor, imprevisto: "PROCEDER" })}>Proceder</button>
        </div>
      </div>
      <button type="button" role="checkbox" aria-checked={valor.autorizo} onClick={() => onChange({ ...valor, autorizo: !valor.autorizo })}
        className={`flex w-full items-center gap-3 rounded-xl border-2 px-3 py-2.5 text-left ${valor.autorizo ? "border-[#0f2a44] bg-slate-50" : "border-slate-300 bg-white"}`}>
        <span aria-hidden className={`grid shrink-0 place-items-center rounded-md border-2 font-extrabold ${grande ? "h-9 w-9 text-[22px]" : "h-7 w-7 text-[17px]"} ${valor.autorizo ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-400"}`}>{valor.autorizo ? "✓" : ""}</span>
        <span>Autorizo al taller a realizar estas operaciones y la prueba de mi vehículo fuera del taller por personal del mismo.</span>
      </button>
    </div>
  );
}
