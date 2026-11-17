'use client';

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { listInventoryProducts, listWorkOrders, updateWorkOrderStatus, type AppRole, type InventoryProduct } from "../core/ordersApi";
import {
  empezar,
  getSummary,
  listTachoReminders,
  markTachoReminderDone,
  stepOf,
  terminar,
  type OrdenSummary,
  type TachoReminder,
} from "../core/ordenApi";
import type { OtItem } from "../core/workflow";
import { useSession } from "./useSession";
import {
  AlertBar,
  Button,
  Empty,
  Eyebrow,
  I,
  Kpis,
  PageHeader,
  Row,
  SearchBox,
  SectionHeader,
  Shell,
  StepPill,
  Toast,
  setAlertsDot,
} from "./ds";

// «Hoy» (oficina) y «Mis trabajos» (taller), con el diseño claro.

type Mode = "oficina" | "taller";
type Zone = "llegan" | "taller" | "listos";
type Product = InventoryProduct & { kind?: string | null };

function localYmd(value?: string | null) {
  if (!value) return "";
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function hour(value?: string | null) {
  return value ? new Date(value).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "";
}
function todayLong() {
  const s = new Date().toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function startOf(o: OtItem) {
  return o.appointmentStart ?? o.scheduledStart ?? null;
}
function when(o: OtItem, today: string) {
  const s = startOf(o);
  if (!s) return "—";
  return localYmd(s) === today ? hour(s) : new Date(s).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit" });
}
function work(o: OtItem) {
  return o.appointmentWorkType || o.title;
}
function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function MoveButton({ label, kind, disabled, onClick }: { label: string; kind: "outline" | "success"; disabled?: boolean; onClick: () => void }) {
  return (
    <Button size="sm" kind={kind} disabled={disabled} className="shrink-0"
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick(); }}>
      {label}
    </Button>
  );
}

export default function TodayBoard({ mode }: { mode: Mode }) {
  const { activeUser } = useSession();
  const roles = (activeUser?.roles ?? []) as string[];
  const isOffice = roles.some((r) => ["Administración", "Oficina"].includes(r));
  const [orders, setOrders] = useState<OtItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [tacho, setTacho] = useState<TachoReminder[]>([]);
  const [sums, setSums] = useState<Record<string, OrdenSummary>>({});
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [today, setToday] = useState("");
  const [loading, setLoading] = useState(true);
  const [showAvisos, setShowAvisos] = useState(false);
  const [showOthers, setShowOthers] = useState(false);
  const [dragId, setDragId] = useState("");
  const [over, setOver] = useState<Zone | "">("");
  const [toast, setToast] = useState("");

  const load = useCallback(async () => {
    try {
      const rows = await listWorkOrders();
      setOrders(rows);
      setError("");
      const active = rows.filter((o) => stepOf(o.stage) === "en_taller");
      const list = await Promise.all(active.map((o) => getSummary(o.id).catch(() => null)));
      setSums(Object.fromEntries(list.filter(Boolean).map((s) => [s!.id, s!])));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude cargar los trabajos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setToday(localYmd(new Date().toISOString()));
    setShowAvisos(typeof window !== "undefined" && window.location.hash === "#avisos");
    void load();
    const t = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (mode !== "oficina") return;
    listInventoryProducts().then((p) => setProducts(p as Product[])).catch(() => null);
    if (isOffice) listTachoReminders(31).then(setTacho).catch(() => null);
  }, [mode, isOffice]);

  const lowStock = products.filter((p) => p.kind !== "servicio" && p.minStock > 0 && p.stock <= p.minStock);
  useEffect(() => {
    if (mode === "oficina") setAlertsDot(lowStock.length + tacho.length > 0);
  }, [mode, lowStock.length, tacho.length]);

  const groups = useMemo(() => {
    const by = (pred: (o: OtItem) => boolean) => orders.filter(pred).sort((a, b) => String(startOf(a) ?? "").localeCompare(String(startOf(b) ?? "")));
    return {
      llegan: by((o) => stepOf(o.stage) === "citado" && localYmd(startOf(o)) === today),
      taller: by((o) => stepOf(o.stage) === "en_taller"),
      listos: by((o) => stepOf(o.stage) === "listo"),
    };
  }, [orders, today]);

  const found = useMemo(() => {
    const norm = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s|-/g, "");
    const t = norm(q.trim());
    if (t.length < 3) return [];
    return orders.filter((o) => norm(`${o.plate} ${o.clientName ?? ""}`).includes(t)).slice(0, 8);
  }, [q, orders]);

  // Mover un coche entre «Llegan hoy», «En taller» y «Listos» (arrastrando o con su botón).
  async function moveTo(o: OtItem, zone: Zone) {
    const from = stepOf(o.stage);
    const target: Record<Zone, string> = { llegan: "citado", taller: "en_taller", listos: "listo" };
    if (target[zone] === from) return;
    setBusy(o.id);
    try {
      const role = (roles[0] ?? "Oficina") as AppRole;
      if (zone === "listos") {
        await terminar(o.id);
        say(`${o.plate} está listo para entregar.`);
      } else if (zone === "taller") {
        await updateWorkOrderStatus({ id: o.id, toStatus: "RECEPCION", actorRole: role, actorName: activeUser?.name, reason: "Ha llegado (movido en Hoy)", force: true });
        say(from === "citado" ? `${o.plate} ya está en el taller. Recuerda la firma de entrada.` : `${o.plate} vuelve al taller.`);
      } else {
        await updateWorkOrderStatus({ id: o.id, toStatus: "PROGRAMADA", actorRole: role, actorName: activeUser?.name, reason: "Vuelve a citado (movido en Hoy)", force: true });
        say(`${o.plate} vuelve a «Llegan hoy».`);
      }
      await load();
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      say(zone === "llegan" && /permit|rol|forbidden|no tienes/i.test(m) ? "Solo Administración puede devolver un coche a «Llegan hoy»." : m || "No se pudo mover.");
    } finally {
      setBusy("");
      setDragId("");
      setOver("");
    }
  }

  function say(m: string) {
    setToast(m);
    window.setTimeout(() => setToast(""), 3500);
  }

  // Zona donde se puede soltar un coche (solo con ratón; en el móvil van los botones).
  function dropZone(zone: Zone) {
    return {
      onDragOver: (e: React.DragEvent) => { if (!dragId) return; e.preventDefault(); if (over !== zone) setOver(zone); },
      onDragLeave: (e: React.DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver(""); },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        // En los enlaces el navegador mete la dirección como texto: se usa primero el coche que se está arrastrando.
        const o = orders.find((x) => x.id === dragId) ?? orders.find((x) => x.id === e.dataTransfer.getData("application/x-ot-id"));
        if (o) void moveTo(o, zone); else { setDragId(""); setOver(""); }
      },
      className: `rounded-xl transition ${over === zone ? "bg-sky-50 ring-2 ring-sky-400 ring-offset-4" : ""}`,
    };
  }

  function dragProps(o: OtItem) {
    return {
      draggable: true,
      onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData("application/x-ot-id", o.id); e.dataTransfer.setData("text/plain", o.plate); e.dataTransfer.effectAllowed = "move"; setDragId(o.id); },
      onDragEnd: () => { setDragId(""); setOver(""); },
    };
  }

  async function act(o: OtItem, action: "empezar" | "terminar") {
    setBusy(o.id);
    try { await (action === "empezar" ? empezar(o.id) : terminar(o.id)); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar."); }
    finally { setBusy(""); }
  }

  const errorBox = error && <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] text-red-700">{error}</p>;

  // ── Mis trabajos (taller) ──────────────────────────────
  if (mode === "taller") {
    const me = activeUser?.id;
    const mineOrFree = (o: OtItem) => !o.assignedToUserId || o.assignedToUserId === me;
    const enCurso = groups.taller.filter((o) => mineOrFree(o) && sums[o.id]?.running);
    const pendientes = [...groups.taller.filter((o) => mineOrFree(o) && !sums[o.id]?.running), ...groups.llegan.filter(mineOrFree)];
    const otros = [...groups.taller, ...groups.llegan].filter((o) => !mineOrFree(o));
    const firstName = (activeUser?.name ?? "").split(" ")[0];
    return (
      <Shell title="Mis trabajos">
        <p className="border-b border-slate-200 pb-4 text-[18px] text-slate-600">{firstName ? `${firstName} · ` : ""}Hoy, {todayLong().split(", ")[1] ?? todayLong()}</p>
        {errorBox}
        {loading ? <Empty>Cargando…</Empty> : (
          <>
            {enCurso.length > 0 && (
              <>
                <Eyebrow>En curso</Eyebrow>
                {enCurso.map((o) => (
                  <div key={o.id} className="border-b border-slate-200 pb-6">
                    <Link href={`/ordenes/${o.id}`} className="flex gap-4">
                      <span className="w-1.5 shrink-0 rounded-full bg-green-600" />
                      <span className="min-w-0">
                        <span className="block text-[44px] font-extrabold leading-none tracking-tight text-[#0f2a44]">{o.plate}</span>
                        <span className="mt-2 block text-[20px] font-extrabold text-[#0f2a44]">{o.clientName || "Sin cliente"}</span>
                        <span className="block text-[19px] text-slate-700">{work(o)}</span>
                        <span className="mt-1 block text-[17px] text-slate-500">En marcha desde las <b className="font-semibold text-slate-700">{hour(sums[o.id]?.startedAt)}</b></span>
                      </span>
                    </Link>
                    <Button kind="success" size="lg" full className="mt-5" disabled={busy === o.id} onClick={() => void act(o, "terminar")}>Terminado</Button>
                    <div className="mt-4 flex items-center justify-center gap-4 text-[17px] text-[#0f2a44]">
                      <Link href={`/ordenes/${o.id}#extra`} className="flex items-center gap-2"><I name="plus" className="h-6 w-6" />Añadir extra</Link>
                      <span className="text-slate-400">·</span>
                      <Link href={`/ordenes/${o.id}#fotos`} className="flex items-center gap-2"><I name="camera" className="h-6 w-6" />Foto</Link>
                      <span className="text-slate-400">·</span>
                      <Link href={`/ordenes/${o.id}#fotos`} className="flex items-center gap-2"><I name="note" className="h-6 w-6" />Nota</Link>
                    </div>
                  </div>
                ))}
              </>
            )}
            <Eyebrow>Pendientes</Eyebrow>
            {pendientes.length === 0 ? <Empty>No tienes nada pendiente.</Empty> : pendientes.map((o) => (
              <Row key={o.id} lead={when(o, today)} title={o.plate} sub={work(o)} href={undefined}
                right={<Button size="sm" disabled={busy === o.id} onClick={() => void act(o, "empezar")}>Empiezo</Button>} />
            ))}
            {otros.length > 0 && (
              <>
                <button type="button" onClick={() => setShowOthers((v) => !v)} className="flex w-full items-center justify-between border-b border-slate-200 py-5 text-[20px] font-extrabold text-[#0f2a44]">
                  Ver trabajos de compañeros <I name="chevron" className={`h-6 w-6 text-slate-600 transition-transform ${showOthers ? "rotate-90" : ""}`} />
                </button>
                {showOthers && otros.map((o) => (
                  <Row key={o.id} lead={when(o, today)} title={o.plate} sub={`${work(o)}${o.technicianName ? ` · ${o.technicianName}` : ""}`} href={`/ordenes/${o.id}`} right={<StepPill step={stepOf(o.stage)} />} />
                ))}
              </>
            )}
          </>
        )}
      </Shell>
    );
  }

  // ── Hoy (oficina) ──────────────────────────────────────
  const avisosText = [
    tacho.length ? plural(tacho.length, "revisión próxima", "revisiones próximas") : "",
    lowStock.length ? plural(lowStock.length, "pieza por pedir", "piezas por pedir") : "",
  ].filter(Boolean).join(" · ");

  const avisos = showAvisos && (tacho.length > 0 || lowStock.length > 0) && (
    <div id="avisos" className="mt-3 rounded-xl border border-red-100 px-4">
      {tacho.map((t) => (
        <Row key={t.vehicleId} title={t.plate}
          sub={<>{t.clientCompany || t.clientName || "Sin cliente"} · Revisión tacógrafo {t.overdue ? "caducada el" : "el"} {new Date(`${t.nextRevision}T12:00:00`).toLocaleDateString("es-ES")}{t.clientPhone ? <> · <a className="underline" href={`tel:${t.clientPhone}`}>{t.clientPhone}</a></> : null}</>}
          right={<Button kind="outline" size="sm" onClick={async () => { try { await markTachoReminderDone(t.vehicleId); setTacho((p) => p.filter((x) => x.vehicleId !== t.vehicleId)); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar."); } }}>Ya avisado</Button>} />
      ))}
      {lowStock.length > 0 && (
        <Row title="Piezas por pedir" sub={lowStock.map((p) => p.name).join(", ")} href="/inventario" right={<I name="chevron" className="h-6 w-6 text-slate-500" />} />
      )}
    </div>
  );

  const search = found.length > 0 && (
    <div className="mt-3">
      {found.map((o) => <Row key={o.id} title={o.plate} sub={`${o.clientName || "Sin cliente"} · ${work(o)}`} href={`/ordenes/${o.id}`} right={<StepPill step={stepOf(o.stage)} />} />)}
    </div>
  );

  const kpis = (
    <Kpis items={[
      { value: groups.llegan.length, label: "Llegan", tone: "slate", href: "#llegan" },
      { value: groups.taller.length, label: "En taller", tone: "amber", href: "#taller" },
      { value: groups.listos.length, label: groups.listos.length === 1 ? "Listo" : "Listos", tone: "green", href: "#listos" },
    ]} />
  );

  return (
    <Shell wide>
      {errorBox}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10">
        <div>
          <PageHeader title="Hoy" subtitle={todayLong()} right={isOffice ? (
            <Link href="/citas/nueva" className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#0f2a44] px-4 py-3 text-[17px] font-bold text-white">
              <I name="plus" className="h-5 w-5" strokeWidth={2.4} />Nueva cita
            </Link>
          ) : undefined} />
          <SearchBox value={q} onChange={setQ} placeholder="Buscar matrícula o cliente" />
          {search}
          <div className="mt-5">{kpis}</div>
          {avisosText && <AlertBar onClick={() => setShowAvisos((v) => !v)}>{avisosText}</AlertBar>}
          {avisos}

          <div {...dropZone("llegan")}>
          <SectionHeader id="llegan" title="Llegan hoy" right={plural(groups.llegan.length, "vehículo", "vehículos")} />
          <p className="mt-2 hidden text-[15px] text-slate-500 lg:block">Arrastra un coche a «En taller» cuando llegue, o a «Listos» cuando esté terminado.</p>
          {loading ? <Empty>Cargando…</Empty> : groups.llegan.length === 0 ? <Empty>No hay más citas para hoy.</Empty> : (
            <>
              <div className="lg:hidden">
                {groups.llegan.map((o) => <Row key={o.id} lead={when(o, today)} title={o.plate} sub={`${o.clientName || "Sin cliente"} · ${work(o)}`} href={`/ordenes/${o.id}`}
                  right={<MoveButton label="Ha llegado" kind="outline" disabled={busy === o.id} onClick={() => void moveTo(o, "taller")} />} />)}
              </div>
              <table className="hidden w-full text-left lg:table">
                <thead>
                  <tr className="border-b border-slate-300 text-[16px] text-slate-600">
                    <th className="py-3 font-normal">Hora</th><th className="py-3 font-normal">Matrícula</th><th className="py-3 font-normal">Cliente</th><th className="py-3 font-normal">Trabajo</th><th className="py-3" />
                  </tr>
                </thead>
                <tbody>
                  {groups.llegan.map((o) => (
                    <tr key={o.id} {...dragProps(o)} className={`cursor-grab border-b border-slate-200 text-[17px] hover:bg-slate-50 ${dragId === o.id ? "opacity-40" : ""}`} onClick={() => { window.location.href = `/ordenes/${o.id}`; }}>
                      <td className="py-4 font-extrabold tabular-nums text-[#0f2a44]">{when(o, today)}</td>
                      <td className="py-4 font-extrabold text-[#0f2a44]">{o.plate}</td>
                      <td className="py-4 text-slate-700">{o.clientName || "—"}</td>
                      <td className="py-4 text-slate-700">{work(o)}</td>
                      <td className="py-4 text-right">
                        {o.appointmentId && (
                          <Link href={`/citas/${o.appointmentId}?volver=/inicio`} onClick={(e) => e.stopPropagation()} title="Editar cita" className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[15px] text-slate-600 hover:bg-slate-100 hover:text-[#0f2a44]">
                            <I name="pencil" className="h-5 w-5" />Editar
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          </div>

          {/* En el móvil, debajo; en el ordenador, columna derecha */}
          <div className="lg:hidden">
            <SectionHeader id="taller" title="En taller" right={plural(groups.taller.length, "vehículo", "vehículos")} />
            {groups.taller.length === 0 ? <Empty>Nada en el taller ahora.</Empty> : groups.taller.map((o) => (
              <Row key={o.id} title={o.plate} sub={`${o.clientName || "Sin cliente"} · ${work(o)}${o.technicianName ? ` · ${o.technicianName}` : ""}`} href={`/ordenes/${o.id}`}
                right={<MoveButton label="Está listo" kind="success" disabled={busy === o.id} onClick={() => void moveTo(o, "listos")} />} />
            ))}
            <SectionHeader id="listos" title="Listos para entregar" right={plural(groups.listos.length, "vehículo", "vehículos")} />
            {groups.listos.length === 0 ? <Empty>Nada pendiente de entregar.</Empty> : groups.listos.map((o) => (
              <Row key={o.id} title={o.plate} sub={`${o.clientName || "Sin cliente"} · ${work(o)}`} href={`/ordenes/${o.id}`} right={<StepPill step="listo" />} />
            ))}
          </div>
        </div>

        <aside className="hidden border-l border-slate-200 pl-10 lg:block">
          <h2 className="mt-2 text-[30px] font-extrabold tracking-tight text-[#0f2a44]">En taller y listos</h2>
          <div {...dropZone("taller")} >
          <p className="mt-6 rounded-lg bg-amber-50 px-4 py-2 text-[18px] font-bold text-amber-700">En taller</p>
          {groups.taller.length === 0 ? <Empty>Nada en el taller.</Empty> : groups.taller.map((o) => (
            <Link key={o.id} href={`/ordenes/${o.id}`} {...dragProps(o)} className={`flex cursor-grab items-center gap-3 border-b border-slate-200 px-1 py-3.5 text-[17px] hover:bg-slate-50 ${dragId === o.id ? "opacity-40" : ""}`}>
              <span className="min-w-0 flex-1">
                <b className="block text-[#0f2a44]">{o.plate}</b>
                <span className="block truncate text-[15px] text-slate-600">{o.clientName || "Sin cliente"} · {work(o)}</span>
              </span>
              <span className="shrink-0 text-[15px] text-slate-600">{sums[o.id]?.running ? `desde ${hour(sums[o.id]?.startedAt)}` : "parado"}</span>
            </Link>
          ))}
          </div>
          <div {...dropZone("listos")} >
          <p className="mt-8 rounded-lg bg-green-50 px-4 py-2 text-[18px] font-bold text-green-700">Listos</p>
          {groups.listos.length === 0 ? <Empty>Nada por entregar.</Empty> : groups.listos.map((o) => (
            <Link key={o.id} href={`/ordenes/${o.id}`} {...dragProps(o)} className={`flex cursor-grab items-center gap-3 border-b border-slate-200 px-1 py-3.5 text-[17px] hover:bg-slate-50 ${dragId === o.id ? "opacity-40" : ""}`}>
              <span className="min-w-0 flex-1">
                <b className="block text-[#0f2a44]">{o.plate}</b>
                <span className="block truncate text-[15px] text-slate-600">{o.clientName || "Sin cliente"} · {work(o)}</span>
              </span>
              <I name="chevron" className="h-5 w-5 shrink-0 text-slate-400" />
            </Link>
          ))}
          </div>
          <p className="mt-6 text-[14px] text-slate-500">Para entregar, abre el coche y recoge la firma del cliente.</p>
        </aside>
      </div>
      <Toast message={toast} />
    </Shell>
  );
}
