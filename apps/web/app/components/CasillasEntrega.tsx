'use client';

// Lo que el cliente puede cambiar al revisar la orden, antes de firmar la entrega. Sale marcado en su hoja.

import type { Elecciones } from "../core/ordenApi";

/** Si no toca nada: no recoge las piezas y, si surge algo, se procede. */
export const POR_DEFECTO: Elecciones = { piezas: "NO", imprevisto: "PROCEDER" };

export default function CasillasEntrega({ valor, onChange, grande = false }: { valor: Elecciones; onChange: (m: Elecciones) => void; grande?: boolean }) {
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
    </div>
  );
}
