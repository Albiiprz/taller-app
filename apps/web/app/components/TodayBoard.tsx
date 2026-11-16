'use client';

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { listInventoryProducts, listWorkOrders, type InventoryProduct } from "../core/ordersApi";
import { empezar, getSummary, stepOf, STEP_LABEL, terminar, type OrdenStep, type OrdenSummary } from "../core/ordenApi";
import type { OtItem } from "../core/workflow";
import { useSession } from "./useSession";
import TachoRemindersCard from "./TachoRemindersCard";

// «Hoy» (oficina) y «Mis trabajos» (taller): lo de hoy y lo que sigue abierto, en 4 estados.

type Mode = "oficina" | "taller";
type Product = InventoryProduct & { kind?: string | null };

function localYmd(value?: string | null) {
  if (!value) return "";
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function hour(value?: string | null) {
  return value ? new Date(value).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "";
}

function Row({ o, right }: { o: OtItem; right?: React.ReactNode }) {
  const start = o.appointmentStart ?? o.scheduledStart;
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3">
      <Link href={`/ordenes/${o.id}`} className="min-w-0 flex-1">
        <p className="text-lg font-black tracking-wide text-slate-900">{o.plate}</p>
        <p className="truncate text-sm font-bold text-slate-700">{o.appointmentWorkType || o.title}</p>
        <p className="truncate text-xs font-semibold text-slate-500">
          {start ? `${localYmd(start) === localYmd(new Date().toISOString()) ? hour(start) : new Date(start).toLocaleDateString("es-ES")} · ` : ""}
          {o.clientName || "Sin cliente"}{o.technicianName ? ` · ${o.technicianName}` : ""}
        </p>
      </Link>
      {right}
    </div>
  );
}

export default function TodayBoard({ mode }: { mode: Mode }) {
  const { activeUser } = useSession();
  const roles = (activeUser?.roles ?? []) as string[];
  const [orders, setOrders] = useState<OtItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [running, setRunning] = useState<Record<string, OrdenSummary>>({});
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [today, setToday] = useState("");

  const load = useCallback(async () => {
    try {
      const rows = await listWorkOrders();
      setOrders(rows);
      setError("");
      if (mode === "taller") {
        const active = rows.filter((o) => stepOf(o.stage) === "en_taller");
        const sums = await Promise.all(active.map((o) => getSummary(o.id).catch(() => null)));
        setRunning(Object.fromEntries(sums.filter(Boolean).map((s) => [s!.id, s!])));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude cargar los trabajos.");
    }
  }, [mode]);

  useEffect(() => {
    setToday(localYmd(new Date().toISOString()));
    void load();
    if (mode === "oficina") listInventoryProducts().then((p) => setProducts(p as Product[])).catch(() => null);
    const t = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(t);
  }, [load, mode]);

  const groups = useMemo(() => {
    const visible = orders.filter((o) => {
      const step = stepOf(o.stage);
      if (step === "en_taller" || step === "listo") return true;
      return localYmd(o.appointmentStart ?? o.scheduledStart) === today;
    });
    const by = (s: OrdenStep) => visible
      .filter((o) => stepOf(o.stage) === s)
      .sort((a, b) => String(a.appointmentStart ?? a.scheduledStart ?? "").localeCompare(String(b.appointmentStart ?? b.scheduledStart ?? "")));
    return { citado: by("citado"), en_taller: by("en_taller"), listo: by("listo") };
  }, [orders, today]);

  const found = useMemo(() => {
    const norm = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s|-/g, "");
    const t = norm(q.trim());
    if (t.length < 3) return [];
    return orders.filter((o) => norm(`${o.plate} ${o.clientName ?? ""}`).includes(t)).slice(0, 8);
  }, [q, orders]);

  const lowStock = products.filter((p) => p.kind !== "servicio" && p.minStock > 0 && p.stock <= p.minStock);

  async function act(o: OtItem, action: "empezar" | "terminar") {
    setBusy(o.id);
    try { await (action === "empezar" ? empezar(o.id) : terminar(o.id)); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar."); }
    finally { setBusy(""); }
  }

  const workshopButtons = (o: OtItem) => {
    if (!roles.some((r) => ["Técnico", "Jefe de Taller", "Administración", "Oficina"].includes(r))) return null;
    const isRunning = running[o.id]?.running;
    return (
      <div className="flex shrink-0 flex-col gap-2">
        {!isRunning && (
          <button type="button" disabled={busy === o.id} onClick={() => void act(o, "empezar")} className="btn-tap rounded-xl bg-sky-600 px-4 py-3 text-sm font-black text-white">Empiezo</button>
        )}
        {(isRunning || stepOf(o.stage) === "en_taller") && (
          <button type="button" disabled={busy === o.id} onClick={() => void act(o, "terminar")} className="btn-tap rounded-xl bg-emerald-600 px-4 py-3 text-sm font-black text-white">Terminado</button>
        )}
      </div>
    );
  };

  const mine = (list: OtItem[]) => mode === "taller" && activeUser
    ? [...list.filter((o) => o.assignedToUserId === activeUser.id), ...list.filter((o) => o.assignedToUserId !== activeUser.id)]
    : list;

  const section = (title: string, list: OtItem[], right?: (o: OtItem) => React.ReactNode, empty?: string) => (
    <section className="space-y-2">
      <p className="text-sm font-black uppercase tracking-wide text-white/70">{title} ({list.length})</p>
      {list.length === 0 ? <p className="text-sm font-semibold text-white/50">{empty ?? "Nada."}</p> : mine(list).map((o) => (
        <Row key={o.id} o={o} right={right?.(o)} />
      ))}
    </section>
  );

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-4 pb-28 pt-4">
      <h1 className="text-2xl font-black text-white">{mode === "oficina" ? "Hoy" : "Mis trabajos"}</h1>
      {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm font-semibold text-rose-700">{error}</p>}

      {mode === "oficina" && (
        <>
          <input className="w-full rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 text-base font-semibold" placeholder="Buscar matrícula o cliente" value={q} onChange={(e) => setQ(e.target.value)} />
          {found.length > 0 && <div className="space-y-2">{found.map((o) => <Row key={o.id} o={o} right={<span className="text-xs font-extrabold text-slate-500">{STEP_LABEL[stepOf(o.stage)]}</span>} />)}</div>}
          <TachoRemindersCard role={roles.includes("Administración") ? "Administración" : roles.includes("Oficina") ? "Oficina" : ""} />
          {lowStock.length > 0 && (
            <Link href="/inventario" className="block rounded-3xl border-2 border-rose-200 bg-rose-50 p-4">
              <p className="text-sm font-extrabold text-rose-900">Hay que pedir {lowStock.length} pieza{lowStock.length > 1 ? "s" : ""}</p>
              <p className="text-xs font-semibold text-rose-800">{lowStock.slice(0, 4).map((p) => p.name).join(", ")}{lowStock.length > 4 ? "…" : ""} · Ver lista de pedido</p>
            </Link>
          )}
          {section("Llegan hoy", groups.citado, undefined, "No hay más citas para hoy.")}
          {section("En el taller", groups.en_taller)}
          {section("Listos: avisar y entregar", groups.listo)}
        </>
      )}

      {mode === "taller" && (
        <>
          {section("Ahora en el taller", groups.en_taller, workshopButtons, "Nada en marcha.")}
          {section("Llegan hoy", groups.citado, workshopButtons, "No hay más citas para hoy.")}
          {section("Terminados, esperando al cliente", groups.listo)}
        </>
      )}
    </div>
  );
}
