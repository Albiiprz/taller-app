'use client';

// En la orden: abre la hoja de presupuesto (número, envío y respuesta del cliente). Con el trabajo empezado, solo para verla e imprimirla.

import Link from "next/link";
import { useEffect, useState } from "react";
import { getHojaPresupuesto, type HojaPresupuesto } from "../core/presupuestoApi";
import { I } from "./ds";

export default function EnlacePresupuesto({ id }: { id: string }) {
  const [h, setH] = useState<HojaPresupuesto | null>(null);
  useEffect(() => {
    let vivo = true;
    getHojaPresupuesto(id).then((x) => { if (vivo) setH(x); }, () => undefined);
    return () => { vivo = false; };
  }, [id]);
  if (!h) return null;
  const copia = !!h.cerrado && !(h.numero && h.estado === "ACEPTADO");
  const estado = !h.numero || copia ? "" : h.estado === "ACEPTADO" ? "aceptado" : h.estado === "NO_ACEPTADO" ? "no aceptado" : h.caducado ? "caducado" : "esperando respuesta";
  return (
    <Link href={`/ordenes/${id}/presupuesto`} className="mt-4 flex items-center gap-3 rounded-xl border border-slate-300 px-4 py-3 text-[17px] font-bold text-[#0f2a44] hover:bg-slate-50">
      <I name="doc" className="h-6 w-6 shrink-0" />
      <span className="min-w-0 flex-1">Hoja de presupuesto{copia ? ` (copia de la orden ${h.orden})` : h.numero ? ` ${h.numero}` : ""}</span>
      {estado && <span className={`shrink-0 text-[15px] font-semibold ${h.estado === "ACEPTADO" ? "text-green-700" : h.estado === "NO_ACEPTADO" ? "text-red-700" : "text-amber-700"}`}>{estado}</span>}
    </Link>
  );
}
