'use client';

import { FichajeCard, useJornada } from "./Fichaje";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { hasNoPlate, listDrafts, listInventoryProducts, listWorkOrders, updateWorkOrderStatus, vehicleText, type AppRole, type InventoryProduct } from "../core/ordersApi";
import {
  addSignature,
  empezar,
  getBudget,
  getSummary,
  listTachoReminders,
  markTachoReminderDone,
  stepOf,
  terminar,
  type OrdenBudget,
  type OrdenSummary,
  type TachoReminder,
} from "../core/ordenApi";
import SignaturePad from "./SignaturePad";
import FirmarEnOtraPantalla from "./FirmarEnOtraPantalla";
import SinAbrir from "./SinAbrir";
import ContactoCliente, { useContacto } from "./ContactoCliente";
import { decirFirma } from "../core/pantallaCliente";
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
  Sheet,
  StepPill,
  TextLink,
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
// Si la cita no trae matrícula, se nombra por el cliente o el trabajo.
function carName(o: OtItem) {
  return hasNoPlate(o.plate) ? (o.clientName || o.appointmentWorkType || o.title) : o.plate;
}
function carSub(o: OtItem) {
  return hasNoPlate(o.plate) ? `Sin matrícula · ${o.appointmentWorkType || o.title}` : `${o.clientName || "Sin cliente"} · ${o.appointmentWorkType || o.title}`;
}

// Cursos, vacaciones y ausencias que vienen de Google como citas: no son trabajos.
function noEsTrabajo(o: OtItem) {
  return hasNoPlate(o.plate)
    && /\b(curso|cursos|formaci[oó]n|vacaciones|fiesta|festivo|baja|m[eé]dico|libre|ausencia|permiso)\b/i.test(`${carName(o)} ${work(o)} ${o.clientName ?? ""}`);
}
function sumarDias(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** «Jue 3» */
function diaCorto(ymd: string) {
  const t = new Date(`${ymd}T12:00:00`).toLocaleDateString("es-ES", { weekday: "short", day: "numeric" }).replace(",", "").replace(".", "");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const IVA = 0.21;
function eur(n: number) {
  return `${n.toFixed(2).replace(".", ",")} €`;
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

/** El fichaje está en su apartado («Fichaje»); en «Hoy» solo queda la pregunta «¿Fichas la entrada?» al abrir. */
function PreguntaFichar() {
  const j = useJornada(true);
  return <>{j.dialogos}</>;
}

export default function TodayBoard({ mode }: { mode: Mode }) {
  const { activeUser } = useSession();
  const roles = (activeUser?.roles ?? []) as string[];
  const isOffice = roles.some((r) => ["Administración", "Oficina"].includes(r));
  const [orders, setOrders] = useState<OtItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [tacho, setTacho] = useState<TachoReminder[]>([]);
  const [borradores, setBorradores] = useState(0);
  const [sums, setSums] = useState<Record<string, OrdenSummary>>({});
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [today, setToday] = useState("");
  /** Día que se mira en «Llegan» (oficina): hoy, mañana u otro. */
  const [dia, setDia] = useState("");
  const [loading, setLoading] = useState(true);
  const [showAvisos, setShowAvisos] = useState(false);
  const [showOthers, setShowOthers] = useState(false);
  const [dragId, setDragId] = useState("");
  const [over, setOver] = useState<Zone | "">("");
  const [toast, setToast] = useState("");
  const [arrival, setArrival] = useState<OtItem | null>(null);
  const [arrivalBudget, setArrivalBudget] = useState<OrdenBudget | null>(null);
  const contacto = useContacto(arrival?.id ?? null);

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
    setDia(localYmd(new Date().toISOString()));
    setShowAvisos(typeof window !== "undefined" && window.location.hash === "#avisos");
    void load();
    const t = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (mode !== "oficina") return;
    listInventoryProducts().then((p) => setProducts(p as Product[])).catch(() => null);
    if (isOffice) listTachoReminders(31).then(setTacho).catch(() => null);
    if (isOffice) listDrafts().then((d) => setBorradores(d.length)).catch(() => null);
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
  async function moveTo(o: OtItem, zone: Zone, opts?: { sinFirma?: boolean }) {
    const from = stepOf(o.stage);
    const target: Record<Zone, string> = { llegan: "citado", taller: "en_taller", listos: "listo" };
    if (target[zone] === from) return;
    // Al llegar, lo primero es la firma del cliente (vale de presupuesto aceptado y de resguardo).
    if (zone === "taller" && from === "citado" && !opts?.sinFirma && isOffice) {
      setDragId(""); setOver("");
      openArrival(o);
      return;
    }
    setBusy(o.id);
    try {
      const role = (roles[0] ?? "Oficina") as AppRole;
      if (zone === "listos") {
        await terminar(o.id);
        say(`${carName(o)}: listo para entregar.`);
      } else if (zone === "taller") {
        await updateWorkOrderStatus({ id: o.id, toStatus: "RECEPCION", actorRole: role, actorName: activeUser?.name, reason: "Ha llegado (movido en Hoy)", force: true });
        say(from === "citado" ? `${carName(o)}: ya en el taller, sin firma. Recógela desde su ficha.` : `${carName(o)}: vuelve al taller.`);
      } else {
        await updateWorkOrderStatus({ id: o.id, toStatus: "PROGRAMADA", actorRole: role, actorName: activeUser?.name, reason: "Vuelve a citado (movido en Hoy)", force: true });
        say(`${carName(o)}: vuelve a «Llegan hoy».`);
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

  function openArrival(o: OtItem) {
    setArrival(o);
    setArrivalBudget(null);
    getBudget(o.id).then(setArrivalBudget).catch(() => setArrivalBudget(null));
  }

  async function signArrival(name: string, dataUrl: string) {
    if (!arrival) return;
    try {
      await contacto.guardar();
      await addSignature(arrival.id, { moment: "ENTRADA", signerName: name, dataUrl });
      decirFirma({ tipo: "quitar", id: arrival.id });
      say(`${carName(arrival)}: ya en el taller. Entrada firmada.`);
      setArrival(null);
      await load();
    } catch (e) {
      say(e instanceof Error ? e.message : "No se pudo guardar la firma.");
    }
  }

  // Recordatorios de mañana: la lista con WhatsApp está en Avisos › Citas de mañana (compartida por toda la oficina).
  const tomorrow = useMemo(() => {
    if (!today) return "";
    const d = new Date(`${today}T12:00:00`);
    d.setDate(d.getDate() + 1);
    return localYmd(d.toISOString());
  }, [today]);
  const esHoy = !dia || dia === today;
  const delDia = useMemo(() => orders
    .filter((o) => stepOf(o.stage) === "citado" && localYmd(startOf(o)) === (dia || today))
    .sort((a, b) => String(startOf(a) ?? "").localeCompare(String(startOf(b) ?? ""))), [orders, dia, today]);
  const llegan = delDia.filter((o) => !noEsTrabajo(o));
  const ausencias = delDia.filter(noEsTrabajo);
  const lleganHoyCount = groups.llegan.filter((o) => !noEsTrabajo(o)).length;
  const tituloDia = esHoy ? "Llegan hoy" : dia === tomorrow ? "Llegan mañana" : `Llegan el ${diaCorto(dia).toLowerCase()}`;
  const manana = useMemo(() => orders.filter((o) => stepOf(o.stage) === "citado" && localYmd(startOf(o)) === tomorrow), [orders, tomorrow]);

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
    const avisos = [...groups.taller, ...groups.llegan].filter((o) => mineOrFree(o) && noEsTrabajo(o));
    const yaEnTaller = groups.taller.filter((o) => mineOrFree(o) && !sums[o.id]?.running && !noEsTrabajo(o));
    const lleganHoy = groups.llegan.filter((o) => mineOrFree(o) && !noEsTrabajo(o));
    const pendientes = [...yaEnTaller, ...lleganHoy];
    const otros = [...groups.taller, ...groups.llegan].filter((o) => !mineOrFree(o));
    const firstName = (activeUser?.name ?? "").split(" ")[0];
    return (
      <Shell title="Mis trabajos">
        <p className="border-b border-slate-200 pb-4 text-[18px] text-slate-600">{firstName ? `${firstName} · ` : ""}Hoy, {todayLong().split(", ")[1] ?? todayLong()}</p>
        <FichajeCard preguntarAlEntrar />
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
                        <span className="block text-[36px] font-extrabold leading-none tracking-tight text-[#0f2a44]">{carName(o)}</span>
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
            {pendientes.length === 0 ? (
              <>
                <Eyebrow>Pendientes</Eyebrow>
                <Empty>No tienes nada pendiente.</Empty>
              </>
            ) : (
              // Primero lo que ya está en el taller y después lo que llega hoy, cada grupo por hora.
              ([["Ya en el taller", yaEnTaller], ["Llegan hoy", lleganHoy]] as const).filter(([, list]) => list.length > 0).map(([label, list]) => (
                <div key={label}>
                  <Eyebrow>{label}</Eyebrow>
                  {list.map((o) => (
                    <Row key={o.id} lead={when(o, today)} title={carName(o)} sub={hasNoPlate(o.plate) ? `Sin matrícula · ${work(o)}` : work(o)} href={undefined}
                      right={<Button size="sm" disabled={busy === o.id} onClick={() => void act(o, "empezar")}>Empiezo</Button>} />
                  ))}
                </div>
              ))
            )}
            {avisos.length > 0 && (
              <>
                <Eyebrow>Hoy en el calendario</Eyebrow>
                {avisos.map((o) => <Row key={o.id} lead={when(o, today)} title={carName(o)} sub="Curso, vacaciones o ausencia · no es un trabajo" href={undefined} />)}
              </>
            )}
            {otros.length > 0 && (
              <>
                <button type="button" onClick={() => setShowOthers((v) => !v)} className="flex w-full items-center justify-between border-b border-slate-200 py-5 text-[20px] font-extrabold text-[#0f2a44]">
                  Ver trabajos de compañeros <I name="chevron" className={`h-6 w-6 text-slate-600 transition-transform ${showOthers ? "rotate-90" : ""}`} />
                </button>
                {showOthers && otros.map((o) => (
                  <Row key={o.id} lead={when(o, today)} title={carName(o)} sub={`${work(o)}${o.technicianName ? ` · ${o.technicianName}` : ""}`} href={`/ordenes/${o.id}`} right={<StepPill step={stepOf(o.stage)} />} />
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
      {found.map((o) => <Row key={o.id} title={carName(o)} sub={carSub(o)} href={`/ordenes/${o.id}`} right={<StepPill step={stepOf(o.stage)} />} />)}
    </div>
  );

  const kpis = (
    <Kpis items={[
      { value: lleganHoyCount, label: "Llegan", tone: "slate", href: "#llegan" },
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
          <p className="mt-2 text-right"><TextLink href="/ordenes">Ver todo el historial</TextLink></p>
          <div className="mt-5">{kpis}</div>
          <PreguntaFichar />
          {avisosText && <AlertBar onClick={() => setShowAvisos((v) => !v)}>{avisosText}</AlertBar>}
          {isOffice && manana.length > 0 && (
            <Link href="/avisos/manana" className="mt-3 flex w-full items-center gap-3 rounded-xl border border-slate-300 px-4 py-3 text-left text-[17px] font-semibold text-[#0f2a44]">
              <I name="whatsapp" className="h-6 w-6 shrink-0 text-green-700" />
              <span className="flex-1">Recordar citas de mañana</span>
              <span className="text-[15px] font-normal text-slate-500">{plural(manana.length, "cita", "citas")}</span>
              <I name="chevron" className="h-5 w-5 text-slate-400" />
            </Link>
          )}
          {isOffice && <SinAbrir />}
          {isOffice && borradores > 0 && (
            <Link href="/citas/borradores" className="mt-3 flex w-full items-center gap-3 rounded-xl border border-slate-300 px-4 py-3 text-left text-[17px] font-semibold text-[#0f2a44]">
              <I name="calendar" className="h-6 w-6 shrink-0 text-slate-500" />
              <span className="flex-1">Borradores, citas sin hora</span>
              <span className="text-[15px] font-normal text-slate-500">{borradores}</span>
              <I name="chevron" className="h-5 w-5 text-slate-400" />
            </Link>
          )}
          {avisos}

          <div {...dropZone("llegan")}>
          <SectionHeader id="llegan" title={tituloDia} right={plural(llegan.length, "vehículo", "vehículos")} />
          {/* Hoy, mañana, pasado mañana u otro día */}
          <div className="mt-3 flex flex-wrap gap-1.5 sm:gap-2">
            {today && [today, tomorrow, sumarDias(today, 2)].map((d, i) => (
              <button key={d} type="button" onClick={() => setDia(d)}
                className={`shrink-0 rounded-xl border px-3 py-2 text-[15px] font-bold transition sm:px-4 sm:text-[16px] ${dia === d ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-200 bg-slate-50 text-[#0f2a44] hover:bg-slate-100"}`}>
                {i === 0 ? "Hoy" : i === 1 ? "Mañana" : diaCorto(d)}
              </button>
            ))}
            {(() => {
              const otro = Boolean(dia && today && ![today, tomorrow, sumarDias(today, 2)].includes(dia));
              return (
                <label className={`relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-[15px] font-bold transition sm:px-4 sm:text-[16px] ${otro ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-200 bg-slate-50 text-[#0f2a44] hover:bg-slate-100"}`}>
                  <I name="calendar" className="h-5 w-5" strokeWidth={2} />{otro ? diaCorto(dia) : "Otro día"}
                  <input type="date" aria-label="Elegir otro día" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)}
                    onClick={(e) => { try { (e.currentTarget as HTMLInputElement).showPicker?.(); } catch { /* sin selector */ } }}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
                </label>
              );
            })()}
          </div>
          <p className="mt-2 hidden text-[15px] text-slate-500 lg:block">Arrastra un coche a «En taller» cuando llegue, o a «Listos» cuando esté terminado.</p>
          {ausencias.length > 0 && (
            <p className="mt-3 flex flex-wrap items-center gap-2 text-[15px] text-slate-600">
              <span className="font-semibold">Cursos y ausencias:</span>
              {ausencias.map((o) => (
                <span key={o.id} className="rounded-lg bg-sky-50 px-2.5 py-1 font-semibold text-sky-900">{hour(startOf(o))} · {carName(o)}</span>
              ))}
            </p>
          )}
          {loading ? <Empty>Cargando…</Empty> : llegan.length === 0 ? <Empty>{esHoy ? "No hay más citas para hoy." : "No hay citas ese día."}</Empty> : (
            <>
              <div className="lg:hidden">
                {llegan.map((o) => <Row key={o.id} lead={when(o, dia || today)} title={carName(o)} sub={carSub(o)} href={`/ordenes/${o.id}`}
                  right={<MoveButton label="Ha llegado" kind="outline" disabled={busy === o.id} onClick={() => void moveTo(o, "taller")} />} />)}
              </div>
              <table className="hidden w-full text-left lg:table">
                <thead>
                  <tr className="border-b border-slate-300 text-[16px] text-slate-600">
                    <th className="py-3 pr-6 font-normal">Hora</th><th className="py-3 pr-6 font-normal">Matrícula</th><th className="py-3 pr-4 font-normal">Cliente y trabajo</th><th className="py-3" />
                  </tr>
                </thead>
                <tbody>
                  {llegan.map((o) => (
                    <tr key={o.id} {...dragProps(o)} className={`cursor-grab border-b border-slate-200 text-[17px] hover:bg-slate-50 ${dragId === o.id ? "opacity-40" : ""}`} onClick={() => { window.location.href = `/ordenes/${o.id}`; }}>
                      <td className="whitespace-nowrap py-4 pr-6 align-top font-extrabold tabular-nums text-[#0f2a44]">{when(o, dia || today)}</td>
                      <td className={`whitespace-nowrap py-4 pr-6 align-top ${hasNoPlate(o.plate) ? "text-slate-400" : "font-extrabold text-[#0f2a44]"}`}>{o.plate}</td>
                      <td className="py-4 pr-4 align-top">
                        <span className="block font-semibold text-[#0f2a44]">{o.clientName || "Sin cliente"}</span>
                        <span className="mt-0.5 block text-[16px] text-slate-600">{work(o)}</span>
                      </td>
                      <td className="whitespace-nowrap py-3 text-right align-top">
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
              <Row key={o.id} title={carName(o)} sub={`${carSub(o)}${o.technicianName ? ` · ${o.technicianName}` : ""}`} href={`/ordenes/${o.id}`}
                right={<MoveButton label="Está listo" kind="success" disabled={busy === o.id} onClick={() => void moveTo(o, "listos")} />} />
            ))}
            <SectionHeader id="listos" title="Listos para entregar" right={plural(groups.listos.length, "vehículo", "vehículos")} />
            {groups.listos.length === 0 ? <Empty>Nada pendiente de entregar.</Empty> : groups.listos.map((o) => (
              <Row key={o.id} title={carName(o)} sub={carSub(o)} href={`/ordenes/${o.id}`} right={<StepPill step="listo" />} />
            ))}
          </div>
        </div>

        {/* Fija a la derecha al bajar; si hay muchos coches, se desplaza por dentro. */}
        <aside className="hidden border-l border-slate-200 pl-10 lg:sticky lg:top-[96px] lg:block lg:max-h-[calc(100vh-112px)] lg:self-start lg:overflow-y-auto">
          <h2 className="mt-2 text-[30px] font-extrabold tracking-tight text-[#0f2a44]">En taller y listos</h2>
          <div {...dropZone("taller")} >
          <p className="mt-6 rounded-lg bg-amber-50 px-4 py-2 text-[18px] font-bold text-amber-700">En taller</p>
          {groups.taller.length === 0 ? <Empty>Nada en el taller.</Empty> : groups.taller.map((o) => (
            <Link key={o.id} href={`/ordenes/${o.id}`} {...dragProps(o)} className={`flex cursor-grab items-center gap-3 border-b border-slate-200 px-1 py-3.5 text-[17px] hover:bg-slate-50 ${dragId === o.id ? "opacity-40" : ""}`}>
              <span className="min-w-0 flex-1">
                <b className="block truncate text-[#0f2a44]">{carName(o)}</b>
                <span className="block truncate text-[15px] text-slate-600">{carSub(o)}</span>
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
                <b className="block truncate text-[#0f2a44]">{carName(o)}</b>
                <span className="block truncate text-[15px] text-slate-600">{carSub(o)}</span>
              </span>
              <I name="chevron" className="h-5 w-5 shrink-0 text-slate-400" />
            </Link>
          ))}
          </div>
          <p className="mt-6 text-[14px] text-slate-500">Para entregar, abre el coche y recoge la firma del cliente.</p>
        </aside>
      </div>
      <Sheet open={!!arrival} title={arrival ? `Ha llegado · ${carName(arrival)}` : ""} onClose={() => setArrival(null)}>
        {arrival && (() => {
          const total = arrivalBudget ? arrivalBudget.lines.reduce((a, l) => a + l.qty * l.price, 0) : 0;
          const text = arrivalBudget && arrivalBudget.lines.length > 0
            ? `Acepto el presupuesto de ${eur(total * (1 + IVA))} IVA incluido y dejo ${vehicleText(arrival.plate)} en el taller.`
            : `Dejo ${vehicleText(arrival.plate)} en el taller y autorizo el diagnóstico. El presupuesto se me comunicará antes de reparar.`;
          return (
            <div className="space-y-4">
              <p className="text-[17px] text-slate-700">{arrival.clientName || "Sin cliente"} · {work(arrival)}</p>
              {arrivalBudget && arrivalBudget.lines.length > 0 && (
                <div className="rounded-xl border border-slate-200 px-4">
                  {arrivalBudget.lines.map((l) => (
                    <div key={l.id} className="flex justify-between border-b border-slate-100 py-2 text-[16px] text-slate-700"><span>{l.concept}</span><span>{eur(l.qty * l.price)}</span></div>
                  ))}
                  <div className="flex justify-between py-2 text-[17px] font-extrabold text-[#0f2a44]"><span>Total con IVA</span><span>{eur(total * (1 + IVA))}</span></div>
                </div>
              )}
              <FirmarEnOtraPantalla id={arrival.id} momento="ENTRADA" onFirmado={() => { say(`${carName(arrival)}: ya en el taller. Entrada firmada.`); setArrival(null); void load(); }} />
              <ContactoCliente contacto={contacto} />
              <SignaturePad orden={arrival.id} text={text} defaultName={arrival.clientName ?? ""} confirmLabel="Firmar y pasar a En taller" onSave={signArrival} />
              <p className="text-center">
                <TextLink onClick={() => { const o = arrival; setArrival(null); void moveTo(o, "taller", { sinFirma: true }); }}>Ha llegado, pero firma luego</TextLink>
              </p>
              <p className="text-center"><TextLink href={`/ordenes/${arrival.id}`}>Abrir la orden para cambiar el presupuesto</TextLink></p>
            </div>
          );
        })()}
      </Sheet>

      <Toast message={toast} />
    </Shell>
  );
}
