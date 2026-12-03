'use client';

// En la pantalla del cliente: ve el presupuesto y lo acepta con su firma.

import { useEffect, useState } from "react";
import SignaturePad from "../components/SignaturePad";
import { conIva, eur, getBudget, type OrdenBudget } from "../core/ordenApi";
import { decidirPresupuesto, getHojaPresupuesto, textoAcepto, type HojaPresupuesto } from "../core/presupuestoApi";

export default function FirmarPresupuesto({ id, onFin }: { id: string; onFin: (firmado: boolean) => void }) {
  const [hoja, setHoja] = useState<HojaPresupuesto | null>(null);
  const [lineas, setLineas] = useState<OrdenBudget["lines"]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let vivo = true;
    Promise.all([getHojaPresupuesto(id), getBudget(id)])
      .then(([h, b]) => { if (!vivo) return; setHoja(h); setLineas(b.lines); })
      .catch(() => { if (vivo) setError("No se ha podido cargar. Avisa a la oficina."); });
    return () => { vivo = false; };
  }, [id]);

  if (!hoja) return <p className="text-center text-[22px] text-slate-500">{error || "Un momento…"}</p>;
  if (hoja.cerrado || hoja.estado === "ACEPTADO") return <p className="text-center text-[26px] text-slate-500">{hoja.estado === "ACEPTADO" ? "Este presupuesto ya está aceptado." : "Bienvenido"}</p>;

  const base = lineas.reduce((a, l) => a + l.qty * l.price, 0);
  const t = conIva(base);

  async function firmar(nombre: string, firma: string) {
    setError("");
    try {
      await decidirPresupuesto(id, { acepta: true, via: "Firma", nombre, firma, total: t.base });
      onFin(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se ha podido guardar la firma. Avisa a la oficina.");
    }
  }

  return (
    <>
      <h1 className="text-[32px] font-extrabold tracking-tight">Presupuesto {hoja.numero}</h1>
      <p className="mb-4 text-[20px] text-slate-600">{[hoja.vehiculo.matricula, hoja.cliente.nombre].filter(Boolean).join(" · ")}</p>
      <div className="mb-4 max-h-[34vh] overflow-y-auto rounded-xl border border-slate-200 px-4">
        {lineas.map((l) => (
          <div key={l.id} className="flex justify-between gap-4 border-b border-slate-100 py-2 text-[18px] text-slate-700"><span>{l.qty !== 1 ? `${l.qty} × ` : ""}{l.concept}</span><span className="shrink-0 tabular-nums">{eur(l.qty * l.price)}</span></div>
        ))}
        <div className="flex justify-between py-1.5 text-[17px] text-slate-600"><span>Base {eur(t.base)} + IVA {eur(t.iva)}</span></div>
      </div>
      <div className="mb-4 flex justify-between rounded-xl bg-slate-100 px-4 py-3 text-[24px] font-extrabold"><span>Total con IVA</span><span className="tabular-nums">{eur(t.total)}</span></div>
      <SignaturePad grande orden={id} text={textoAcepto(hoja.vehiculo.matricula, eur(t.total))} defaultName={hoja.cliente.nombre} onSave={firmar} />
      {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[18px] font-semibold text-red-600">{error}</p>}
    </>
  );
}
