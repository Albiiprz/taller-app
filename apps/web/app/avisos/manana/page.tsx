'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { I, PageHeader, Shell } from "../../components/ds";
import { citasManana, marcarRecordatorio, type CitaManana } from "../../core/avisosApi";

export default function CitasMananaPage() {
  const [data, setData] = useState<{ label: string; fecha: string; items: CitaManana[] } | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    citasManana().then(setData).catch(() => setError(true));
  }, []);

  async function marcar(c: CitaManana, enviado: boolean) {
    setData((d) => d && { ...d, items: d.items.map((x) => (x.id === c.id ? { ...x, enviado } : x)) });
    await marcarRecordatorio(c.id, enviado).catch(() => undefined);
  }

  const pendientes = data?.items.filter((c) => c.whatsappUrl && !c.enviado).length ?? 0;

  return (
    <Shell back="/avisos">
      <PageHeader
        title={data ? `Citas de ${data.label === "mañana" ? "mañana" : "el lunes"}` : "Citas de mañana"}
        subtitle={data ? `${data.fecha.charAt(0).toUpperCase()}${data.fecha.slice(1)} · ${data.items.length} cita${data.items.length === 1 ? "" : "s"}${pendientes ? ` · ${pendientes} sin avisar` : ""}` : undefined}
      />
      <p className="-mt-2 mb-4 text-[16px] text-slate-600">Pulsa WhatsApp: se abre con el recordatorio ya escrito. Al volver queda marcada como avisada.</p>
      {error && <p className="py-6 text-[17px] text-red-600">No se pudieron cargar las citas.</p>}
      {!data && !error && <p className="py-6 text-[17px] text-slate-500">Cargando…</p>}
      {data?.items.length === 0 && <p className="py-6 text-[17px] text-slate-500">No hay citas ese día.</p>}
      <ul>
        {data?.items.map((c) => (
          <li key={c.id} className={`flex items-center gap-4 border-b border-slate-200 py-4 ${c.enviado ? "opacity-60" : ""}`}>
            <span className="w-14 shrink-0 text-[18px] font-extrabold tabular-nums text-[#0f2a44]">{c.hora}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[17px] font-bold text-[#0f2a44]">
                {c.workOrderId ? <Link href={`/ordenes/${c.workOrderId}`} className="hover:underline">{c.cliente ?? c.trabajo}</Link> : (c.cliente ?? c.trabajo)}
              </span>
              <span className="block truncate text-[15px] text-slate-600">
                {[c.matricula, c.cliente ? c.trabajo : null, c.tecnico].filter(Boolean).join(" · ") || "Sin más datos"}
              </span>
              {!c.telefono && <span className="block text-[14px] font-semibold text-amber-700">Sin móvil: avísale por teléfono</span>}
            </span>
            {c.enviado ? (
              <button type="button" onClick={() => void marcar(c, false)} className="flex shrink-0 items-center gap-1 text-[15px] font-semibold text-green-700" aria-label="Marcar como no avisada">
                <I name="check" className="h-5 w-5" /> Avisada
              </button>
            ) : c.whatsappUrl ? (
              <a href={c.whatsappUrl} target="_blank" rel="noreferrer" onClick={() => void marcar(c, true)}
                className="flex shrink-0 items-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-[16px] font-bold text-white">
                <I name="whatsapp" className="h-5 w-5" /> WhatsApp
              </a>
            ) : (
              <button type="button" onClick={() => void marcar(c, true)} className="shrink-0 rounded-xl border border-slate-300 px-3 py-2 text-[15px] font-semibold text-slate-600">
                Ya avisado
              </button>
            )}
          </li>
        ))}
      </ul>
    </Shell>
  );
}
