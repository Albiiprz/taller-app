'use client';

// En Hoy (oficina): hojas enviadas hace más de un día que el cliente no ha abierto, para llamarle.

import Link from "next/link";
import { useEffect, useState } from "react";
import { getSinAbrir, quitarSinAbrir, type SinAbrir as Envio } from "../core/hojaEnvioApi";

export default function SinAbrir() {
  const [lista, setLista] = useState<Envio[]>([]);
  useEffect(() => { getSinAbrir().then(setLista, () => undefined); }, []);
  if (!lista.length) return null;
  return (
    <details className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
      <summary className="cursor-pointer text-[17px] font-bold text-amber-900">{lista.length === 1 ? "1 hoja enviada sin abrir" : `${lista.length} hojas enviadas sin abrir`}</summary>
      <ul className="mt-2 divide-y divide-amber-200">
        {lista.map((e) => (
          <li key={e.id} className="flex items-center justify-between gap-3 py-2 text-[16px] text-slate-800">
            <Link href={`/ordenes/${e.orden}${e.documento === "Presupuesto" ? "/presupuesto" : "/hoja"}`} className="min-w-0">
              <b>{e.matricula || `Orden ${e.numero}`}</b>{e.cliente ? ` · ${e.cliente}` : ""}
              <span className="block text-[14px] text-slate-600">{e.documento} · {e.canal === "EMAIL" ? "email" : "WhatsApp"} a {e.para} · {new Date(e.cuando).toLocaleDateString("es-ES", { day: "numeric", month: "short" })}</span>
            </Link>
            <button type="button" onClick={() => void quitarSinAbrir(e.id).then(setLista, () => undefined)} className="shrink-0 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-[15px] font-semibold">Hecho</button>
          </li>
        ))}
      </ul>
    </details>
  );
}
