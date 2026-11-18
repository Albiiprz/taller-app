'use client';

import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Empty, I, PageHeader, SearchBox, Shell, StepPill, Toast } from "../components/ds";
import { useSession } from "../components/useSession";
import { listWorkOrders } from "../core/ordersApi";
import { eur, listPorFacturar, marcarFacturado, stepOf, type PorFacturar } from "../core/ordenApi";
import { canAccessRoute } from "../core/routePermissions";
import type { OtItem } from "../core/workflow";

// Historial: todos los trabajos, lo que falta por facturar y las citas antiguas archivadas.

type Tab = "recientes" | "facturar" | "antiguas";

const OFFICE = ["Administración", "Oficina", "Jefe de Taller", "Contabilidad"];
const INVOICERS = ["Administración", "Oficina"];

const norm = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[\s-]/g, "");

// La otra rama añade archivedAt a OtItem; hasta entonces se lee con cuidado.
const archivedAt = (o: OtItem) => (o as { archivedAt?: string | null }).archivedAt ?? null;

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

const day = (iso: string) => new Date(iso).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

export default function HistorialPage() {
  const router = useRouter();
  const { activeUser } = useSession();
  const roles = useMemo(() => activeUser?.roles ?? [], [activeUser]);
  const canCreate = canAccessRoute(roles, "ordenes_nueva");
  const isOffice = roles.some((r) => OFFICE.includes(r));
  const canInvoice = roles.some((r) => INVOICERS.includes(r));
  const onlyTech = roles.includes("Técnico") && !isOffice;

  const [items, setItems] = useState<OtItem[]>([]);
  const [toBill, setToBill] = useState<PorFacturar[]>([]);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("recientes");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busyId, setBusyId] = useState("");

  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(""), 3000); };

  // Solo vale la última carga: si una anterior llega tarde, no pisa los datos buenos.
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const [rows, bill] = await Promise.all([listWorkOrders(), isOffice ? listPorFacturar() : Promise.resolve([])]);
      if (seq !== loadSeq.current) return;
      setItems(rows.filter((r) => r.stage !== "CERRADO"));
      setToBill(bill);
      setError("");
    } catch (e) {
      if (seq === loadSeq.current) setError(e instanceof Error ? e.message : "No se pudo cargar la lista.");
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [isOffice]);

  useEffect(() => {
    void load();
    const onFocus = () => void load();
    const onVisible = () => document.visibilityState === "visible" && void load();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const query = norm(q.trim());
  const match = useCallback((plate: string, client?: string | null) => !query || norm(plate).includes(query) || norm(client ?? "").includes(query), [query]);

  const mine = useMemo(() => (onlyTech && activeUser?.id
    ? items.filter((it) => !it.assignedToUserId || it.assignedToUserId === activeUser.id)
    : items), [items, onlyTech, activeUser?.id]);
  const old = useMemo(() => mine.filter((it) => archivedAt(it)), [mine]);

  const rows = useMemo(() => {
    const list = (tab === "antiguas" ? old : mine.filter((it) => !archivedAt(it))).filter((it) => match(it.plate, it.clientName));
    const t = (it: OtItem) => new Date(whenOf(it) ?? 0).getTime();
    return list.sort((a, b) => t(b) - t(a));
  }, [tab, mine, old, match]);

  const bills = useMemo(() => toBill.filter((b) => match(b.plate, b.clientName)), [toBill, match]);
  const billTotal = bills.reduce((s, b) => s + b.total, 0);
  const billBase = bills.reduce((s, b) => s + b.base, 0);

  const tabs: Array<{ value: Tab; label: string }> = [
    { value: "recientes", label: "Recientes" },
    ...(isOffice ? [{ value: "facturar" as Tab, label: `Por facturar (${toBill.length})` }] : []),
    { value: "antiguas", label: `Citas antiguas (${old.length})` },
  ];

  async function facturado(b: PorFacturar) {
    if (!window.confirm(`¿Marcar ${b.plate} como facturado?`)) return;
    setBusyId(b.id);
    try {
      await marcarFacturado(b.id);
      setToBill((list) => list.filter((x) => x.id !== b.id));
      say(`${b.plate} facturado.`);
    } catch (e) {
      say(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusyId("");
    }
  }

  async function copyList() {
    const lines = bills.map((b) => `${b.plate} · ${b.clientName || "Sin cliente"} · ${day(b.deliveredAt)} · ${eur(b.total)}`);
    lines.push(`Total: ${eur(Math.round(billTotal * 100) / 100)} IVA incluido (${bills.length} trabajo${bills.length === 1 ? "" : "s"})`);
    say((await copyText(lines.join("\n"))) ? "Lista copiada." : "No se pudo copiar.");
  }

  const newBtn = "items-center justify-center gap-2 rounded-xl font-bold text-[18px] px-5 py-3";

  return (
    <Shell wide>
      <PageHeader
        title="Historial"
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
        <div className="mt-4 flex justify-between gap-3 overflow-x-auto whitespace-nowrap border-b border-slate-200 sm:justify-start sm:gap-5 lg:mt-0 lg:border-0">
          {tabs.map((t) => (
            <button key={t.value} type="button" onClick={() => setTab(t.value)}
              className={`relative shrink-0 pb-3 pt-1 text-[16px] sm:text-[17px] lg:pb-1 ${tab === t.value ? "font-extrabold text-[#0f2a44]" : "text-slate-500"}`}>
              {t.label}
              {tab === t.value && <span className="absolute inset-x-0 -bottom-px h-[3px] rounded-full bg-[#0f2a44] lg:-bottom-1" />}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {loading && <Empty>Cargando…</Empty>}

      {!loading && tab === "facturar" && (
        <>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-100 px-4 py-3.5">
            <div>
              <p className="text-[15px] font-semibold text-slate-600">Por facturar · {bills.length} trabajo{bills.length === 1 ? "" : "s"}</p>
              <p className="text-[30px] font-extrabold leading-tight tabular-nums text-[#0f2a44]">{eur(Math.round(billTotal * 100) / 100)}</p>
              <p className="text-[15px] text-slate-600">IVA incluido · {eur(Math.round(billBase * 100) / 100)} sin IVA</p>
            </div>
            {bills.length > 0 && <Button kind="outline" size="sm" icon="clipboard" onClick={() => void copyList()}>Copiar lista</Button>}
          </div>

          {!error && bills.length === 0 && <Empty>{q ? "No hay trabajos con esa búsqueda." : "No queda nada por facturar."}</Empty>}

          {/* Móvil: lista */}
          <div className="mt-2 lg:hidden">
            {bills.map((b) => (
              <div key={b.id} className="flex items-center gap-3 border-b border-slate-200 py-4">
                <Link href={`/ordenes/${b.id}`} className="min-w-0 flex-1">
                  <p className="truncate text-[20px] font-extrabold tracking-tight text-[#0f2a44]">{b.plate}</p>
                  <p className="mt-0.5 truncate text-[16px] text-slate-600">{b.clientName || "Sin cliente"}</p>
                  <p className="truncate text-[15px] text-slate-500">Entregado {day(b.deliveredAt)}</p>
                </Link>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span className="text-[18px] font-extrabold tabular-nums text-[#0f2a44]">{eur(b.total)}</span>
                  {canInvoice && <Button kind="outline" size="sm" disabled={busyId === b.id} onClick={() => void facturado(b)}>Facturado</Button>}
                </div>
              </div>
            ))}
          </div>

          {/* Ordenador: tabla */}
          {bills.length > 0 && (
            <table className="mt-6 hidden w-full text-left lg:table">
              <thead>
                <tr className="border-b border-slate-300 text-[16px] text-slate-600">
                  <th className="py-3 pr-4 font-normal">Matrícula</th>
                  <th className="py-3 pr-4 font-normal">Cliente</th>
                  <th className="py-3 pr-4 font-normal">Entregado</th>
                  <th className="py-3 pr-4 text-right font-normal">Sin IVA</th>
                  <th className="py-3 pr-4 text-right font-normal">Con IVA</th>
                  <th className="py-3 font-normal" />
                </tr>
              </thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.id} onClick={() => router.push(`/ordenes/${b.id}`)} className="cursor-pointer border-b border-slate-200 text-[17px] hover:bg-slate-50">
                    <td className="py-4 pr-4">
                      <Link href={`/ordenes/${b.id}`} className="text-[18px] font-extrabold text-[#0f2a44]" onClick={(e) => e.stopPropagation()}>{b.plate}</Link>
                    </td>
                    <td className="py-4 pr-4 text-slate-700">{b.clientName || "—"}</td>
                    <td className="py-4 pr-4 tabular-nums text-slate-700">{day(b.deliveredAt)}</td>
                    <td className="py-4 pr-4 text-right tabular-nums text-slate-700">{eur(b.base)}</td>
                    <td className="py-4 pr-4 text-right font-extrabold tabular-nums text-[#0f2a44]">{eur(b.total)}</td>
                    <td className="py-4 text-right" onClick={(e) => e.stopPropagation()}>
                      {canInvoice && <Button kind="outline" size="sm" icon="check" disabled={busyId === b.id} onClick={() => void facturado(b)}>Facturado</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {!loading && tab !== "facturar" && (
        <>
          {!error && rows.length === 0 && (
            <Empty>{q ? "No hay trabajos con esa búsqueda." : tab === "antiguas" ? "No hay citas antiguas archivadas." : "No hay trabajos aquí."}</Empty>
          )}

          {/* Móvil: lista */}
          <div className="mt-2 lg:hidden">
            {rows.map((it) => (
              <Link key={it.id} href={`/ordenes/${it.id}`} className="flex items-center gap-3 border-b border-slate-200 py-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[20px] font-extrabold tracking-tight text-[#0f2a44]">{it.plate}</p>
                  <p className="mt-0.5 truncate text-[16px] text-slate-600">{it.clientName || "Sin cliente"}</p>
                  <p className="truncate text-[15px] text-slate-500">{[it.appointmentWorkType || it.title, whenLabel(it)].filter(Boolean).join(" · ")}</p>
                </div>
                <StepPill step={stepOf(it.stage)} />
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
                {rows.map((it) => (
                  <tr key={it.id} onClick={() => router.push(`/ordenes/${it.id}`)} className="cursor-pointer border-b border-slate-200 text-[17px] hover:bg-slate-50">
                    <td className="py-4 pr-4 font-extrabold tabular-nums text-[#0f2a44]">{whenLabel(it)}</td>
                    <td className="py-4 pr-4">
                      <Link href={`/ordenes/${it.id}`} className="text-[18px] font-extrabold text-[#0f2a44]" onClick={(e) => e.stopPropagation()}>{it.plate}</Link>
                    </td>
                    <td className="py-4 pr-4 text-slate-700">{it.clientName || "—"}</td>
                    <td className="py-4 pr-4 text-slate-700">{it.appointmentWorkType || it.title}</td>
                    <td className="py-4"><StepPill step={stepOf(it.stage)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {canCreate && (
        <Link href="/ordenes/nueva" className={`${newBtn} mt-6 flex w-full border border-slate-400 bg-white text-[#0f2a44] lg:hidden`}>
          <I name="plus" strokeWidth={2.2} /> Trabajo sin cita
        </Link>
      )}

      <Toast message={toast} />
    </Shell>
  );
}
