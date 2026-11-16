'use client';

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { listInventoryProducts, listWorkOrders, type InventoryProduct } from "../core/ordersApi";
import { empezar, getSummary, stepOf, STEP_LABEL, terminar, type OrdenStep, type OrdenSummary } from "../core/ordenApi";
import type { OtItem } from "../core/workflow";
import { Icon } from "./ui/Icon";
import { useSession } from "./useSession";
import TachoRemindersCard from "./TachoRemindersCard";

// «Hoy» (oficina) y «Mis trabajos» (taller): lo de hoy y lo que sigue abierto, en 4 estados.

type Mode = "oficina" | "taller";
type Product = InventoryProduct & { kind?: string | null };

const STEP_STYLE: Record<OrdenStep, { card: string; stripe: string; badge: string }> = {
  citado: { card: "bg-white border-slate-200", stripe: "bg-slate-300", badge: "bg-indigo-100 text-indigo-700" },
  en_taller: { card: "bg-blue-50 border-blue-200", stripe: "bg-blue-500", badge: "bg-orange-100 text-orange-700" },
  listo: { card: "bg-emerald-50 border-emerald-300", stripe: "bg-emerald-500", badge: "bg-green-100 text-green-700" },
  entregado: { card: "bg-white border-slate-200", stripe: "bg-teal-500", badge: "bg-teal-100 text-teal-700" },
};

function localYmd(value?: string | null) {
  if (!value) return "";
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function hour(value?: string | null) {
  return value ? new Date(value).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "";
}
function greeting() {
  const h = new Date().getHours();
  return h < 13 ? "Buenos días" : h < 21 ? "Buenas tardes" : "Buenas noches";
}
function todayLong() {
  return new Date().toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
}

function SectionLabel({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <div id={id} className="flex scroll-mt-4 items-center gap-2 px-1">
      <span className="h-4 w-1 shrink-0 rounded-full bg-amber-400" />
      <p className="text-xs font-extrabold uppercase tracking-widest text-slate-400">{children}</p>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 p-5 text-center">
      <p className="text-sm font-extrabold text-slate-500">{text}</p>
    </div>
  );
}

function CarCard({ o, children }: { o: OtItem; children?: React.ReactNode }) {
  const step = stepOf(o.stage);
  const st = STEP_STYLE[step];
  const start = o.appointmentStart ?? o.scheduledStart;
  const isToday = localYmd(start) === localYmd(new Date().toISOString());
  return (
    <div className={`relative overflow-hidden rounded-2xl border-2 ${st.card}`}>
      <span className={`absolute inset-x-0 top-0 h-1 ${st.stripe}`} />
      <div className="flex items-center gap-3 p-4 pt-5">
        <Link href={`/ordenes/${o.id}`} className="btn-tap min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            {start && <p className="text-base font-black tabular-nums text-slate-900">{isToday ? hour(start) : new Date(start).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit" })}</p>}
            <p className="text-lg font-black tracking-wide text-slate-900">{o.plate}</p>
          </div>
          <p className="mt-0.5 truncate text-sm font-extrabold text-slate-800">{o.clientName || "Sin cliente"}</p>
          <p className="truncate text-xs font-semibold text-slate-600">{o.appointmentWorkType || o.title}{o.technicianName ? ` · ${o.technicianName}` : ""}</p>
          <span className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-[10px] font-extrabold ${st.badge}`}>{STEP_LABEL[step]}</span>
        </Link>
        {children}
      </div>
    </div>
  );
}

function Alert({ href, tone, icon, title, sub }: { href: string; tone: "amber" | "rose"; icon: "alert" | "inventory" | "bell"; title: string; sub: string }) {
  const c = tone === "rose"
    ? { box: "border-rose-300 bg-rose-50", iconBox: "bg-rose-100", icon: "text-rose-700", title: "text-rose-900", sub: "text-rose-700", chev: "text-rose-400" }
    : { box: "border-amber-300 bg-amber-50", iconBox: "bg-amber-100", icon: "text-amber-700", title: "text-amber-900", sub: "text-amber-700", chev: "text-amber-400" };
  return (
    <Link href={href} className={`btn-tap flex items-center gap-3 rounded-2xl border p-4 ${c.box}`}>
      <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${c.iconBox}`}>
        <Icon name={icon} className={`h-5 w-5 ${c.icon}`} />
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-extrabold ${c.title}`}>{title}</p>
        <p className={`mt-0.5 truncate text-xs font-semibold ${c.sub}`}>{sub}</p>
      </div>
      <svg className={`h-4 w-4 shrink-0 ${c.chev}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    </Link>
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
  const [loading, setLoading] = useState(true);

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
    } finally {
      setLoading(false);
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
    const norm = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s|-/g, "");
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

  const canWork = roles.some((r) => ["Técnico", "Jefe de Taller", "Administración", "Oficina"].includes(r));
  const workshopButtons = (o: OtItem) => {
    if (!canWork) return null;
    const isRunning = running[o.id]?.running;
    return (
      <div className="flex shrink-0 flex-col gap-2">
        {!isRunning && (
          <button type="button" disabled={busy === o.id} onClick={() => void act(o, "empezar")} className="btn-tap rounded-xl bg-[#0b2a4a] px-4 py-3 text-sm font-black text-white shadow-md disabled:opacity-50">Empiezo</button>
        )}
        {(isRunning || stepOf(o.stage) === "en_taller") && (
          <button type="button" disabled={busy === o.id} onClick={() => void act(o, "terminar")} className="btn-tap rounded-xl bg-emerald-600 px-4 py-3 text-sm font-black text-white shadow-md disabled:opacity-50">Terminado</button>
        )}
        {isRunning && <p className="text-center text-[10px] font-extrabold uppercase tracking-wide text-blue-700">En marcha</p>}
      </div>
    );
  };

  const mine = (list: OtItem[]) => mode === "taller" && activeUser
    ? [...list.filter((o) => o.assignedToUserId === activeUser.id), ...list.filter((o) => o.assignedToUserId !== activeUser.id)]
    : list;

  const kpis = mode === "oficina"
    ? [
        { id: "llegan", label: "Llegan hoy", value: groups.citado.length, note: "Con cita", bg: "bg-[#0b2a4a]" },
        { id: "taller", label: "En taller", value: groups.en_taller.length, note: "Trabajando", bg: "bg-amber-500" },
        { id: "listos", label: "Listos", value: groups.listo.length, note: "Avisar y entregar", bg: "bg-emerald-600" },
      ]
    : [
        { id: "taller", label: "En taller", value: groups.en_taller.length, note: "Abiertos", bg: "bg-amber-500" },
        { id: "llegan", label: "Llegan hoy", value: groups.citado.length, note: "Con cita", bg: "bg-[#0b2a4a]" },
        { id: "listos", label: "Terminados", value: groups.listo.length, note: "Esperan al cliente", bg: "bg-emerald-600" },
      ];

  return (
    <>
      {/* ── HERO ── */}
      <div
        className="relative overflow-hidden px-4 pb-5 pt-4 lg:pt-6"
        style={{
          backgroundImage: `linear-gradient(135deg, rgba(11,42,74,0.78) 0%, rgba(18,40,64,0.72) 55%, rgba(29,41,59,0.78) 100%), url('${mode === "oficina" ? "/banner-inicio.webp" : "/banner-taller.webp"}')`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      >
        <div className="pointer-events-none absolute -top-16 right-0 h-64 w-64 rounded-full opacity-10" style={{ background: "radial-gradient(circle, #f59e0b 0%, transparent 70%)" }} />
        <div className="pointer-events-none absolute -bottom-8 left-0 h-48 w-48 rounded-full opacity-5" style={{ background: "radial-gradient(circle, #60a5fa 0%, transparent 70%)" }} />
        <div className="relative mx-auto w-full max-w-4xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-extrabold uppercase tracking-widest text-amber-400">{greeting()}</p>
              <h1 className="mt-1 text-[2rem] font-black leading-tight text-white sm:text-3xl">{activeUser?.name ?? "—"}</h1>
              <p className="mt-1 text-sm font-semibold capitalize text-white/50">{todayLong()}</p>
            </div>
            <span className="shrink-0 rounded-full px-3 py-1.5 text-xs font-extrabold text-white" style={{ background: "rgba(245,158,11,0.2)", border: "1px solid rgba(245,158,11,0.4)" }}>
              {mode === "oficina" ? "Hoy" : "Mis trabajos"}
            </span>
          </div>
          {mode === "oficina" && (
            <div className="mt-4 flex items-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-4 py-3 backdrop-blur-sm">
              <Icon name="search" className="h-5 w-5 shrink-0 text-white/60" />
              <input className="w-full bg-transparent text-base font-semibold text-white placeholder:text-white/50 outline-none" placeholder="Buscar matrícula o cliente" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}
        </div>
      </div>

      {/* ── CONTENIDO ── */}
      <div className="mx-auto w-full max-w-4xl space-y-5 px-4 pb-28 pt-5">
        {error && <div className="rounded-2xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</div>}

        {found.length > 0 && (
          <div className="space-y-2">
            <SectionLabel>Resultados</SectionLabel>
            {found.map((o) => <CarCard key={o.id} o={o} />)}
          </div>
        )}

        <div className="grid grid-cols-3 gap-3">
          {kpis.map((k) => (
            <a key={k.id} href={`#${k.id}`} className={`btn-tap rounded-2xl p-3 text-white sm:p-4 ${k.bg}`}>
              <p className="text-[10px] font-extrabold uppercase leading-tight tracking-[0.16em] opacity-70">{k.label}</p>
              <p className="mt-1 text-4xl font-black leading-none sm:text-5xl">{k.value}</p>
              <p className="mt-1 text-[11px] font-semibold leading-tight opacity-75 sm:text-xs">{k.note}</p>
            </a>
          ))}
        </div>

        {mode === "oficina" && (
          <>
            <TachoRemindersCard role={roles.includes("Administración") ? "Administración" : roles.includes("Oficina") ? "Oficina" : ""} />
            {lowStock.length > 0 && (
              <Alert href="/inventario" tone="rose" icon="inventory" title={`Hay que pedir ${lowStock.length} pieza${lowStock.length > 1 ? "s" : ""}`}
                sub={`${lowStock.slice(0, 4).map((p) => p.name).join(", ")}${lowStock.length > 4 ? "…" : ""} · ver lista de pedido`} />
            )}
          </>
        )}

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm font-semibold text-slate-500">Cargando trabajos…</div>
        ) : mode === "oficina" ? (
          <>
            <div className="space-y-2"><SectionLabel id="llegan">Llegan hoy</SectionLabel>
              {groups.citado.length ? groups.citado.map((o) => <CarCard key={o.id} o={o} />) : <Empty text="No hay más citas para hoy." />}</div>
            <div className="space-y-2"><SectionLabel id="taller">En el taller</SectionLabel>
              {groups.en_taller.length ? groups.en_taller.map((o) => <CarCard key={o.id} o={o} />) : <Empty text="Nada en el taller ahora." />}</div>
            <div className="space-y-2"><SectionLabel id="listos">Listos: avisar y entregar</SectionLabel>
              {groups.listo.length ? groups.listo.map((o) => <CarCard key={o.id} o={o} />) : <Empty text="Nada pendiente de entregar." />}</div>
          </>
        ) : (
          <>
            <div className="space-y-2"><SectionLabel id="taller">Ahora en el taller</SectionLabel>
              {groups.en_taller.length ? mine(groups.en_taller).map((o) => <CarCard key={o.id} o={o}>{workshopButtons(o)}</CarCard>) : <Empty text="Nada en marcha." />}</div>
            <div className="space-y-2"><SectionLabel id="llegan">Llegan hoy</SectionLabel>
              {groups.citado.length ? mine(groups.citado).map((o) => <CarCard key={o.id} o={o}>{workshopButtons(o)}</CarCard>) : <Empty text="No hay más citas para hoy." />}</div>
            <div className="space-y-2"><SectionLabel id="listos">Terminados, esperando al cliente</SectionLabel>
              {groups.listo.length ? groups.listo.map((o) => <CarCard key={o.id} o={o} />) : <Empty text="Nada esperando." />}</div>
          </>
        )}
      </div>
    </>
  );
}
