'use client';

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Empty, I, PageHeader, SearchBox, Shell, StepPill } from "../components/ds";
import { useSession } from "../components/useSession";
import { listWorkOrders } from "../core/ordersApi";
import { stepOf, type OrdenStep } from "../core/ordenApi";
import { canAccessRoute } from "../core/routePermissions";
import type { OtItem } from "../core/workflow";

type Tab = "todos" | "hoy" | "pendientes" | "listos";
const TABS: Array<{ value: Tab; label: string }> = [
  { value: "todos", label: "Todos" },
  { value: "hoy", label: "Hoy" },
  { value: "pendientes", label: "Pendientes" },
  { value: "listos", label: "Listos" },
];

const norm = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[\s-]/g, "");

function whenOf(it: OtItem): string | null {
  return it.appointmentStart ?? it.scheduledStart ?? it.createdAt ?? null;
}

function isTodayIso(iso: string | null): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

/** «09:00» si es hoy; «18 nov 09:00» si es otro día. */
function whenLabel(it: OtItem): string {
  const iso = whenOf(it);
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (isTodayIso(iso)) return time;
  return `${d.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "")} ${time}`;
}

function inTab(tab: Tab, it: OtItem, step: OrdenStep): boolean {
  if (tab === "todos") return true;
  if (tab === "hoy") return step === "en_taller" || (step !== "entregado" && isTodayIso(whenOf(it)));
  if (tab === "pendientes") return step === "citado" || step === "en_taller";
  return step === "listo";
}

export default function OrdenesPage() {
  const router = useRouter();
  const { activeUser } = useSession();
  const roles = activeUser?.roles ?? [];
  const canCreate = canAccessRoute(roles, "ordenes_nueva");
  const onlyTech = roles.includes("Técnico") && !roles.some((r) => ["Administración", "Oficina", "Jefe de Taller", "Contabilidad"].includes(r));

  const [items, setItems] = useState<OtItem[]>([]);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("todos");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const rows = await listWorkOrders();
        setItems(rows.filter((r) => r.stage !== "CERRADO"));
        setError("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo cargar la lista.");
      } finally {
        setLoading(false);
      }
    }
    void load();
    const onVisible = () => document.visibilityState === "visible" && void load();
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const rows = useMemo(() => {
    const query = norm(q.trim());
    const mine = onlyTech && activeUser?.id
      ? items.filter((it) => !it.assignedToUserId || it.assignedToUserId === activeUser.id)
      : items;
    const list = mine
      .map((it) => ({ it, step: stepOf(it.stage) }))
      .filter(({ it, step }) => inTab(tab, it, step))
      .filter(({ it }) => !query || norm(it.plate).includes(query) || norm(it.clientName ?? "").includes(query));
    const t = (it: OtItem) => new Date(whenOf(it) ?? 0).getTime();
    // Todos: lo más reciente arriba. El resto: por hora, lo primero arriba.
    return list.sort((a, b) => (tab === "todos" ? t(b.it) - t(a.it) : t(a.it) - t(b.it)));
  }, [items, q, tab, onlyTech, activeUser?.id]);

  const newBtn = "items-center justify-center gap-2 rounded-xl font-bold text-[18px] px-5 py-3";

  return (
    <Shell wide>
      <PageHeader
        title="Trabajos"
        right={canCreate ? (
          <Link href="/ordenes/nueva" className={`${newBtn} hidden bg-[#0f2a44] text-white hover:bg-[#163a5c] lg:inline-flex`}>
            <I name="plus" strokeWidth={2.2} /> Trabajo sin cita
          </Link>
        ) : undefined}
      />

      <div className="lg:flex lg:items-center lg:gap-6">
        <div className="lg:w-[420px]">
          <SearchBox value={q} onChange={setQ} placeholder="Buscar matrícula o cliente" />
        </div>
        <div className="mt-4 flex gap-6 border-b border-slate-200 lg:mt-0 lg:border-0">
          {TABS.map((t) => (
            <button key={t.value} type="button" onClick={() => setTab(t.value)}
              className={`relative pb-3 pt-1 text-[17px] lg:pb-1 ${tab === t.value ? "font-extrabold text-[#0f2a44]" : "text-slate-500"}`}>
              {t.label}
              {tab === t.value && <span className="absolute inset-x-0 -bottom-px h-[3px] rounded-full bg-[#0f2a44] lg:-bottom-1" />}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {loading && <Empty>Cargando…</Empty>}
      {!loading && !error && rows.length === 0 && <Empty>{q ? "No hay trabajos con esa búsqueda." : "No hay trabajos aquí."}</Empty>}

      {/* Móvil: lista */}
      <div className="mt-2 lg:hidden">
        {rows.map(({ it, step }) => (
          <Link key={it.id} href={`/ordenes/${it.id}`} className="flex items-center gap-3 border-b border-slate-200 py-4">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[20px] font-extrabold tracking-tight text-[#0f2a44]">{it.plate}</p>
              <p className="mt-0.5 truncate text-[16px] text-slate-600">{it.clientName || "Sin cliente"}</p>
              <p className="truncate text-[15px] text-slate-500">{[it.appointmentWorkType || it.title, whenLabel(it)].filter(Boolean).join(" · ")}</p>
            </div>
            <StepPill step={step} />
          </Link>
        ))}
      </div>

      {/* Ordenador: tabla */}
      {rows.length > 0 && (
        <table className="mt-6 hidden w-full text-left lg:table">
          <thead>
            <tr className="border-b border-slate-300 text-[16px] text-slate-600">
              <th className="py-3 pr-4 font-normal">Hora / Fecha</th>
              <th className="py-3 pr-4 font-normal">Matrícula</th>
              <th className="py-3 pr-4 font-normal">Cliente</th>
              <th className="py-3 pr-4 font-normal">Trabajo</th>
              <th className="py-3 font-normal">Estado</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ it, step }) => (
              <tr key={it.id} onClick={() => router.push(`/ordenes/${it.id}`)} className="cursor-pointer border-b border-slate-200 text-[17px] hover:bg-slate-50">
                <td className="py-4 pr-4 font-extrabold tabular-nums text-[#0f2a44]">{whenLabel(it)}</td>
                <td className="py-4 pr-4">
                  <Link href={`/ordenes/${it.id}`} className="text-[18px] font-extrabold text-[#0f2a44]" onClick={(e) => e.stopPropagation()}>{it.plate}</Link>
                </td>
                <td className="py-4 pr-4 text-slate-700">{it.clientName || "—"}</td>
                <td className="py-4 pr-4 text-slate-700">{it.appointmentWorkType || it.title}</td>
                <td className="py-4"><StepPill step={step} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {canCreate && (
        <Link href="/ordenes/nueva" className={`${newBtn} mt-6 flex w-full border border-slate-400 bg-white text-[#0f2a44] lg:hidden`}>
          <I name="plus" strokeWidth={2.2} /> Trabajo sin cita
        </Link>
      )}
    </Shell>
  );
}
