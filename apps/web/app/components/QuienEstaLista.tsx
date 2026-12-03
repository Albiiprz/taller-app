'use client';

import Link from "next/link";
import { useEffect, useState } from "react";
import { Empty, I } from "./ds";
import { estadoPersona, FotoPersona } from "./Fichaje";
import { useSession } from "./useSession";
import { getEquipoFichaje } from "../core/fichajeApi";
import type { PersonaEquipo } from "../core/fichajeEquipoApi";

type Grupo = "working" | "break" | "ausente" | "out";
const grupoDe = (p: PersonaEquipo): Grupo => (p.estado === "out" && p.ausencia ? "ausente" : p.estado);
const ORDEN: Record<Grupo, number> = { working: 0, break: 1, ausente: 2, out: 3 };
const TARJETAS: Array<{ g: Grupo; label: string; icon: "play" | "cup" | "umbrella" | "user"; cls: string; on: string }> = [
  { g: "working", label: "Trabajando", icon: "play", cls: "bg-green-50 text-green-800", on: "ring-green-600" },
  { g: "break", label: "En pausa", icon: "cup", cls: "bg-amber-50 text-amber-800", on: "ring-amber-500" },
  { g: "ausente", label: "Vacaciones y ausencias", icon: "umbrella", cls: "bg-sky-50 text-sky-900", on: "ring-sky-500" },
  { g: "out", label: "Fuera", icon: "user", cls: "bg-slate-100 text-slate-700", on: "ring-slate-400" },
];

/**
 * Quién está trabajando, en pausa, de vacaciones o fuera (oficina y Administración).
 * Las tarjetas de arriba filtran; en Administración, tocar una persona lleva a «Añadir fichaje» para ella.
 */
export function QuienEstaLista() {
  const { hasRole } = useSession();
  const isAdmin = hasRole("Administración");
  const [personas, setPersonas] = useState<PersonaEquipo[] | null>(null);
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState<Grupo | "todos">("todos");

  useEffect(() => {
    let alive = true;
    const load = () =>
      getEquipoFichaje()
        .then((r) => { if (alive) { setPersonas(r.activo ? (r.personas as PersonaEquipo[]) : []); setError(""); } })
        .catch((e) => { if (alive) setError(e instanceof Error ? e.message : "No pude cargar quién está."); });
    void load();
    const t = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const cuenta = (g: Grupo) => (personas ?? []).filter((p) => grupoDe(p) === g).length;
  const lista = (personas ?? [])
    .filter((p) => filtro === "todos" || grupoDe(p) === filtro)
    .sort((a, b) => ORDEN[grupoDe(a)] - ORDEN[grupoDe(b)] || a.nombre.localeCompare(b.nombre));

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5">
        {TARJETAS.map((t) => (
          <button key={t.g} type="button" onClick={() => setFiltro(filtro === t.g ? "todos" : t.g)}
            className={`flex flex-col items-start rounded-2xl px-4 py-3 text-left transition ${t.cls} ${filtro === t.g ? `ring-2 ${t.on}` : ""}`}>
            <span className="flex items-center gap-2 text-[15px] font-bold"><I name={t.icon} className="h-5 w-5" strokeWidth={2.2} />{t.label}</span>
            <span className="mt-1 text-[28px] font-extrabold leading-none tabular-nums">{personas ? cuenta(t.g) : "–"}</span>
          </button>
        ))}
      </div>

      <div className="mt-5 flex items-center justify-between">
        <p className="text-[18px] font-bold text-[#0f2a44]">
          {filtro === "todos" ? `Personas (${personas?.length ?? 0})` : `${TARJETAS.find((t) => t.g === filtro)?.label} (${lista.length})`}
        </p>
        {filtro !== "todos" && (
          <button type="button" onClick={() => setFiltro("todos")} className="text-[15px] font-bold text-[#0f2a44] underline underline-offset-4">Ver todas</button>
        )}
      </div>
      {error && <p className="mt-2 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!personas && !error && <Empty>Cargando…</Empty>}
      {personas && lista.length === 0 && <Empty>Nadie en este grupo.</Empty>}
      <div className="mt-1">
        {lista.map((p) => {
          const e = estadoPersona(p);
          const ausente = grupoDe(p) === "ausente";
          const fila = (
            <>
              <FotoPersona p={p} size="h-12 w-12" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[19px] font-bold text-[#0f2a44]">{p.nombre}</p>
                <p className="text-[15px] text-slate-500">{ausente ? "Hoy no trabaja" : e.sub}</p>
              </div>
              <span className={`rounded-lg px-3 py-1.5 text-[15px] font-bold ${ausente ? "bg-sky-50 text-sky-900" : e.pill}`}>{ausente ? p.ausencia : e.texto}</span>
            </>
          );
          const cls = "flex items-center gap-3 border-b border-slate-200 py-3.5";
          if (!isAdmin) return <div key={p.id} className={cls}>{fila}</div>;
          return (
            <Link key={p.id} href={`/fichaje/anadir?persona=${p.id}`} title="Añadir un fichaje a esta persona" className={`${cls} transition hover:bg-slate-50`}>
              {fila}
              <I name="chevron" className="h-5 w-5 shrink-0 text-slate-400" strokeWidth={2.2} />
            </Link>
          );
        })}
      </div>
    </>
  );
}
