'use client';

import { useEffect, useState } from "react";
import { Empty, PageHeader, Shell } from "../../components/ds";
import { estadoPersona } from "../../components/Fichaje";
import { getEquipoFichaje, type EstadoFichaje, type PersonaFichaje } from "../../core/fichajeApi";

type Filtro = "todos" | EstadoFichaje;
const FILTROS: Array<{ v: Filtro; label: string; badge: string }> = [
  { v: "todos", label: "Todos", badge: "bg-white/20 text-current" },
  { v: "working", label: "Trabajando", badge: "bg-green-600 text-white" },
  { v: "break", label: "Pausa", badge: "bg-amber-500 text-white" },
  { v: "out", label: "Fuera", badge: "bg-slate-400 text-white" },
];
const ORDEN: Record<EstadoFichaje, number> = { working: 0, break: 1, out: 2 };

/** Quién está trabajando, en pausa o fuera ahora mismo (oficina y Administración). */
export default function QuienEstaPage() {
  const [personas, setPersonas] = useState<PersonaFichaje[] | null>(null);
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");

  useEffect(() => {
    let alive = true;
    const load = () =>
      getEquipoFichaje()
        .then((r) => { if (alive) { setPersonas(r.activo ? r.personas : []); setError(""); } })
        .catch((e) => { if (alive) setError(e instanceof Error ? e.message : "No pude cargar quién está."); });
    void load();
    const t = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const cuenta = (f: Filtro) => (personas ?? []).filter((p) => f === "todos" || p.estado === f).length;
  const lista = (personas ?? [])
    .filter((p) => filtro === "todos" || p.estado === filtro)
    .sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || a.nombre.localeCompare(b.nombre));

  return (
    <Shell back="/">
      <PageHeader title="Quién está" />
      <div className="mb-3 flex flex-wrap gap-2">
        {FILTROS.map((f) => {
          const on = filtro === f.v;
          return (
            <button key={f.v} type="button" onClick={() => setFiltro(f.v)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-2 text-[15px] font-bold transition ${on ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-200 bg-slate-50 text-[#0f2a44]"}`}>
              {f.label}
              <span className={`min-w-5 rounded-full px-1.5 text-center text-[13px] leading-5 ${on && f.v === "todos" ? "bg-white text-[#0f2a44]" : f.v === "todos" ? "bg-[#0f2a44] text-white" : f.badge}`}>{cuenta(f.v)}</span>
            </button>
          );
        })}
      </div>
      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!personas && !error && <Empty>Cargando…</Empty>}
      {personas && lista.length === 0 && <Empty>Nadie en este grupo.</Empty>}
      <div>
        {lista.map((p) => {
          const e = estadoPersona(p);
          return (
            <div key={p.id} className="flex items-center gap-3 border-b border-slate-200 py-3.5">
              <span className={`h-3.5 w-3.5 shrink-0 rounded-full ${e.punto}`} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[19px] font-bold text-[#0f2a44]">{p.nombre}</p>
                <p className="text-[15px] text-slate-500">{e.sub}</p>
              </div>
              <span className={`rounded-lg px-3 py-1.5 text-[15px] font-bold ${e.pill}`}>{e.texto}</span>
            </div>
          );
        })}
      </div>
    </Shell>
  );
}
