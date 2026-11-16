'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import MobileNav from "../../components/MobileNav";
import { useSession } from "../../components/useSession";
import type { OtItem } from "../../core/workflow";
import {
  createWorkOrderNote,
  getWorkOrderAudit,
  getWorkOrderById,
  getWorkOrderNotes,
  listInventoryProducts,
  updateAppointment,
  type InventoryProduct,
  type WorkOrderAuditEvent,
  type WorkOrderNote,
} from "../../core/ordersApi";
import {
  addExtraWork,
  addPhoto,
  addSignature,
  AUTH_VIAS,
  decideExtraWork,
  deletePhoto,
  empezar,
  getBudget,
  getSummary,
  listPhotos,
  listSignatures,
  saveBudgetLines,
  STEP_LABEL,
  terminar,
  type AuthVia,
  type BudgetLine,
  type OrdenBudget,
  type OrdenPhoto,
  type OrdenSignature,
  type OrdenStep,
  type OrdenSummary,
} from "../../core/ordenApi";

// Orden de reparación sencilla: entrada (firma) → trabajo (Empiezo / Terminado) → salida (firma).

type Product = InventoryProduct & { price?: number | null; kind?: string | null };

const STEPS: OrdenStep[] = ["citado", "en_taller", "listo", "entregado"];
const STEP_STRIPE: Record<OrdenStep, string> = { citado: "#6366f1", en_taller: "#f59e0b", listo: "#10b981", entregado: "#14b8a6" };
const OFFICE = ["Administración", "Oficina", "Jefe de Taller", "Contabilidad"];
const WORKSHOP = ["Administración", "Oficina", "Jefe de Taller", "Técnico"];

const STORAGE_PHOTOS = "taller_photos_v1";
const STORAGE_BUDGET = "taller_budget_v1";

function eur(n: number) {
  return `${n.toFixed(2).replace(".", ",")} €`;
}
function hm(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}
function when(value?: string | null) {
  return value ? new Date(value).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "";
}
function waLink(phone: string | null | undefined, text: string) {
  const digits = (phone ?? "").replace(/\D+/g, "");
  if (!digits) return null;
  const full = digits.length === 9 ? `34${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}
function plain(v: string) {
  return v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

async function compressImage(file: File, maxW = 1280, quality = 0.72): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("No se pudo leer el archivo"));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("No se pudo cargar la imagen"));
    i.src = dataUrl;
  });
  const scale = Math.min(1, maxW / img.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

// Fotos y presupuestos que versiones antiguas guardaban solo en el navegador: se suben una vez.
async function migrateLocalData() {
  const photos = safeParse<Record<string, Array<{ tag?: OrdenPhoto["tag"]; dataUrl: string; createdAt?: string }>>>(localStorage.getItem(STORAGE_PHOTOS), {});
  for (const [woId, list] of Object.entries(photos)) {
    let failed = 0;
    for (const p of [...(list ?? [])].reverse()) {
      try { await addPhoto(woId, { tag: p.tag ?? "Avería", dataUrl: p.dataUrl, createdAt: p.createdAt }); } catch { failed += 1; }
    }
    if (failed === 0) delete photos[woId];
  }
  try { localStorage.setItem(STORAGE_PHOTOS, JSON.stringify(photos)); } catch { /* ignore */ }

  const budgets = safeParse<Record<string, { lines?: BudgetLine[] }>>(localStorage.getItem(STORAGE_BUDGET), {});
  for (const [woId, local] of Object.entries(budgets)) {
    try {
      const server = await getBudget(woId);
      const lines = (local?.lines ?? []).filter((l) => l.concept?.trim());
      if (!server.exists && lines.length > 0) await saveBudgetLines(woId, lines);
      delete budgets[woId];
    } catch { /* se reintenta otra vez */ }
  }
  try { localStorage.setItem(STORAGE_BUDGET, JSON.stringify(budgets)); } catch { /* ignore */ }
}

function SignaturePad({ text, defaultName, onSave, onCancel }: {
  text: string; defaultName: string; onSave: (name: string, dataUrl: string) => Promise<void>; onCancel: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#0f172a";
  }, []);

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  return (
    <div className="space-y-3 rounded-2xl border-2 border-slate-300 bg-slate-50 p-3">
      <p className="rounded-xl bg-white p-3 text-sm font-semibold text-slate-800">{text}</p>
      <input className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-base font-semibold" placeholder="Nombre de quien firma" value={name} onChange={(e) => setName(e.target.value)} />
      <canvas
        ref={canvasRef}
        className="h-44 w-full touch-none rounded-xl border border-slate-300 bg-white"
        onPointerDown={(e) => {
          drawing.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const ctx = e.currentTarget.getContext("2d")!;
          const p = point(e);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = e.currentTarget.getContext("2d")!;
          const p = point(e);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          setHasInk(true);
        }}
        onPointerUp={() => { drawing.current = false; }}
      />
      <p className="text-xs font-semibold text-slate-500">El cliente firma con el dedo dentro del recuadro.</p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!hasInk || !name.trim() || busy}
          onClick={async () => { setBusy(true); try { await onSave(name.trim(), canvasRef.current!.toDataURL("image/png")); } finally { setBusy(false); } }}
          className="btn-tap flex-1 rounded-2xl bg-emerald-600 px-4 py-4 text-base font-extrabold text-white disabled:opacity-40"
        >
          Guardar firma
        </button>
        <button type="button" onClick={onCancel} className="btn-tap rounded-2xl border border-slate-200 bg-white px-4 py-4 text-sm font-extrabold text-slate-700">Cancelar</button>
      </div>
    </div>
  );
}

function CatalogPicker({ products, onPick }: { products: Product[]; onPick: (p: Product) => void }) {
  const [q, setQ] = useState("");
  const found = useMemo(() => {
    const t = plain(q.trim());
    if (t.length < 2) return [];
    return products.filter((p) => plain(`${p.id} ${p.name} ${p.barcode ?? ""}`).includes(t)).slice(0, 6);
  }, [q, products]);
  return (
    <div className="space-y-2">
      <input className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-base font-semibold" placeholder="Buscar en el catálogo (nombre o código)" value={q} onChange={(e) => setQ(e.target.value)} />
      {found.map((p) => (
        <button key={p.id} type="button" onClick={() => { onPick(p); setQ(""); }} className="btn-tap flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-sm font-semibold">
          <span>{p.name}{p.kind !== "servicio" ? <span className="text-slate-400"> · quedan {p.stock}</span> : null}</span>
          <span className="font-extrabold">{p.price !== null && p.price !== undefined ? eur(Number(p.price)) : "sin precio"}</span>
        </button>
      ))}
    </div>
  );
}

export default function OrdenPage() {
  const params = useParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const { activeUser } = useSession();
  const roles = useMemo(() => (activeUser?.roles ?? []) as string[], [activeUser]);
  const isOffice = roles.some((r) => OFFICE.includes(r));
  const isWorkshop = roles.some((r) => WORKSHOP.includes(r));

  const [ot, setOt] = useState<OtItem | null>(null);
  const [summary, setSummary] = useState<OrdenSummary | null>(null);
  const [budget, setBudget] = useState<OrdenBudget | null>(null);
  const [signatures, setSignatures] = useState<OrdenSignature[]>([]);
  const [photos, setPhotos] = useState<OrdenPhoto[]>([]);
  const [notes, setNotes] = useState<WorkOrderNote[]>([]);
  const [audit, setAudit] = useState<WorkOrderAuditEvent[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [signing, setSigning] = useState<"ENTRADA" | "ENTREGA" | null>(null);
  const [lines, setLines] = useState<BudgetLine[]>([]);
  const [linesDirty, setLinesDirty] = useState(false);
  const [freeConcept, setFreeConcept] = useState("");
  const [freePrice, setFreePrice] = useState("");
  const [extraText, setExtraText] = useState("");
  const [extraPrice, setExtraPrice] = useState("");
  const [via, setVia] = useState<AuthVia>("Teléfono");
  const [noteText, setNoteText] = useState("");
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState({ name: "", phone: "", plate: "", model: "", work: "" });
  const fileRef = useRef<HTMLInputElement | null>(null);

  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(""), 3500); };
  const fail = (e: unknown) => say(e instanceof Error ? e.message : "No se pudo guardar.");

  const load = useCallback(async () => {
    try {
      const [o, s, b, sg, ph] = await Promise.all([getWorkOrderById(id), getSummary(id), getBudget(id), listSignatures(id), listPhotos(id)]);
      setOt(o); setSummary(s); setBudget(b); setSignatures(sg); setPhotos(ph);
      setLines(b.lines); setLinesDirty(false);
      getWorkOrderNotes(id).then(setNotes).catch(() => null);
      getWorkOrderAudit(id).then(setAudit).catch(() => null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude abrir este trabajo.");
    }
  }, [id]);

  useEffect(() => {
    void migrateLocalData().finally(() => void load());
    listInventoryProducts().then((p) => setProducts(p as Product[])).catch(() => setProducts([]));
  }, [load]);

  async function run(action: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    try { await action(); await load(); if (ok) say(ok); } catch (e) { fail(e); } finally { setBusy(false); }
  }

  if (error) return <main className="p-6 text-sm font-semibold text-rose-700">{error} <Link className="underline" href="/ordenes">Volver</Link></main>;
  if (!ot || !summary || !budget) return <main className="p-6 text-sm font-semibold text-slate-500">Cargando…</main>;

  const step = summary.step;
  const entrada = signatures.filter((s) => s.moment === "ENTRADA").at(-1);
  const salida = signatures.filter((s) => s.moment === "ENTREGA").at(-1);
  const linesTotal = lines.reduce((a, l) => a + l.qty * l.price, 0);
  const work = ot.appointmentWorkType || ot.title;
  const entradaText = lines.length > 0
    ? `Acepto el presupuesto de ${eur(linesTotal)} (sin IVA) y dejo el vehículo ${ot.plate} en el taller.`
    : `Dejo el vehículo ${ot.plate} en el taller y autorizo el diagnóstico. El presupuesto se me comunicará antes de reparar.`;
  const salidaText = `Recojo el vehículo ${ot.plate}. ${summary.garantia}`;
  const pendingExtras = budget.extras.filter((e) => e.status === "PENDIENTE");
  const wa = (text: string) => waLink(ot.clientPhone, text);

  function addLine(line: BudgetLine) {
    setLines((prev) => [...prev, line]);
    setLinesDirty(true);
  }

  return (
    <main className="min-h-screen app-bg mobile-nav-safe module-office">
      {/* ── HERO (como antes: foto del taller y franja de color del estado) ── */}
      <div
        className="relative overflow-hidden px-4 pb-6 pt-5 lg:pt-6"
        style={{
          backgroundImage: "linear-gradient(135deg, rgba(11,42,74,0.78) 0%, rgba(18,40,64,0.72) 55%, rgba(29,41,59,0.78) 100%), url('/banner-ordenes.webp')",
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      >
        <div className="absolute inset-x-0 top-0 h-1" style={{ background: STEP_STRIPE[step] }} />
        <div className="pointer-events-none absolute -top-16 right-0 h-64 w-64 rounded-full opacity-10" style={{ background: "radial-gradient(circle, #f59e0b 0%, transparent 70%)" }} />
        <div className="pointer-events-none absolute -bottom-8 left-0 h-48 w-48 rounded-full opacity-5" style={{ background: "radial-gradient(circle, #60a5fa 0%, transparent 70%)" }} />
        <div className="relative mx-auto w-full max-w-3xl">
          <Link href="/inicio" className="inline-flex items-center gap-1 text-sm font-extrabold text-white/60">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
            Volver
          </Link>
          <div className="mt-2 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-extrabold uppercase tracking-widest text-amber-400">Orden nº {ot.id}</p>
              <h1 className="mt-1 text-[2rem] font-black leading-tight tracking-wide text-white">{ot.plate}</h1>
              <p className="mt-0.5 text-base font-bold text-white/90">{work}</p>
              <p className="mt-1 text-sm font-semibold text-white/60">
                {ot.clientName || "Sin cliente"}{ot.clientPhone ? <> · <a className="underline" href={`tel:${ot.clientPhone}`}>{ot.clientPhone}</a></> : null}
                {ot.appointmentStart ? ` · ${when(ot.appointmentStart)}` : ""}
              </p>
            </div>
            <span className="shrink-0 rounded-full px-3 py-1.5 text-xs font-extrabold text-white" style={{ background: "rgba(245,158,11,0.2)", border: "1px solid rgba(245,158,11,0.4)" }}>
              {STEP_LABEL[step]}
            </span>
          </div>
          <div className="mt-4 grid grid-cols-4 gap-1.5">
            {STEPS.map((s, i) => {
              const reached = STEPS.indexOf(step) >= i;
              return (
                <div key={s} className={`rounded-xl px-1 py-2 text-center text-[11px] font-extrabold backdrop-blur-sm ${s === step ? "bg-amber-400 text-slate-900" : reached ? "bg-white/25 text-white" : "bg-white/10 text-white/40"}`}>
                  {i + 1}. {STEP_LABEL[s]}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl space-y-3 px-4 pb-24 pt-4">
        {/* Qué toca ahora */}
        <section className="rounded-3xl border-2 border-slate-200 bg-white p-4 space-y-3">
          {step === "citado" && (
            <>
              <p className="text-lg font-black text-slate-900">1. Entrada del vehículo</p>
              {isOffice ? (
                signing === "ENTRADA" ? (
                  <SignaturePad text={entradaText} defaultName={ot.clientName ?? ""} onCancel={() => setSigning(null)}
                    onSave={(name, dataUrl) => run(async () => { if (linesDirty) await saveBudgetLines(id, lines); await addSignature(id, { moment: "ENTRADA", signerName: name, dataUrl }); setSigning(null); }, "Entrada firmada.")} />
                ) : (
                  <>
                    <p className="text-sm font-semibold text-slate-600">Pon el presupuesto (abajo) si ya lo sabes y que el cliente firme. Esa firma vale de presupuesto aceptado y de resguardo.</p>
                    <button type="button" onClick={() => setSigning("ENTRADA")} className="btn-tap w-full rounded-2xl bg-emerald-600 px-4 py-4 text-lg font-extrabold text-white">Firma del cliente al dejarlo</button>
                  </>
                )
              ) : <p className="text-sm font-semibold text-slate-600">Esperando a que oficina recoja la firma de entrada.</p>}
              {isWorkshop && signing !== "ENTRADA" && (
                <button type="button" disabled={busy} onClick={() => run(() => empezar(id), "Trabajo empezado.")} className="btn-tap w-full rounded-2xl border-2 border-slate-300 bg-white px-4 py-3 text-base font-extrabold text-slate-800">
                  Empiezo sin firma de entrada
                </button>
              )}
            </>
          )}

          {step === "en_taller" && (
            <>
              <p className="text-lg font-black text-slate-900">2. Trabajo en el taller</p>
              <p className="text-sm font-semibold text-slate-600">
                {summary.running ? `En marcha desde ${when(summary.startedAt)}` : summary.seconds > 0 ? `Llevamos ${hm(summary.seconds)}` : "Todavía sin empezar"}
                {ot.technicianName ? ` · ${ot.technicianName}` : ""}
              </p>
              {isWorkshop && (
                summary.running ? (
                  <button type="button" disabled={busy} onClick={() => run(() => terminar(id), "Trabajo terminado.")} className="btn-tap w-full rounded-2xl bg-emerald-600 px-4 py-5 text-xl font-black text-white">Terminado</button>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" disabled={busy} onClick={() => run(() => empezar(id), "Trabajo empezado.")} className="btn-tap rounded-2xl bg-[#0b2a4a] px-4 py-5 text-xl font-black text-white">Empiezo</button>
                    <button type="button" disabled={busy} onClick={() => run(() => terminar(id), "Trabajo terminado.")} className="btn-tap rounded-2xl bg-emerald-600 px-4 py-5 text-xl font-black text-white">Terminado</button>
                  </div>
                )
              )}
              {!entrada && <p className="text-xs font-bold text-amber-700">Falta la firma de entrada del cliente.</p>}
            </>
          )}

          {step === "listo" && (
            <>
              <p className="text-lg font-black text-slate-900">3. Listo para entregar</p>
              {summary.seconds > 0 && <p className="text-sm font-semibold text-slate-600">Tiempo de trabajo: {hm(summary.seconds)}</p>}
              {wa(`Hola ${ot.clientName ?? ""}, su vehículo ${ot.plate} ya está listo en Talleres MALU. Importe: ${eur(budget.totalWithExtras)} (sin IVA).`) && (
                <a href={wa(`Hola ${ot.clientName ?? ""}, su vehículo ${ot.plate} ya está listo en Talleres MALU. Importe: ${eur(budget.totalWithExtras)} (sin IVA).`)!} target="_blank" rel="noreferrer" className="btn-tap block w-full rounded-2xl border-2 border-emerald-600 bg-white px-4 py-3 text-center text-base font-extrabold text-emerald-700">
                  Avisar por WhatsApp de que está listo
                </a>
              )}
              {isOffice && (signing === "ENTREGA" ? (
                <SignaturePad text={salidaText} defaultName={entrada?.signerName ?? ot.clientName ?? ""} onCancel={() => setSigning(null)}
                  onSave={(name, dataUrl) => run(async () => { await addSignature(id, { moment: "ENTREGA", signerName: name, dataUrl }); setSigning(null); }, "Vehículo entregado.")} />
              ) : (
                <button type="button" onClick={() => setSigning("ENTREGA")} className="btn-tap w-full rounded-2xl bg-emerald-600 px-4 py-4 text-lg font-extrabold text-white">Firma del cliente al recogerlo</button>
              ))}
            </>
          )}

          {step === "entregado" && (
            <>
              <p className="text-lg font-black text-emerald-700">Entregado ✓</p>
              <p className="text-sm font-semibold text-slate-600">{salida ? `Recogido por ${salida.signerName} · ${when(salida.createdAt)}` : "Entregado."}</p>
              <p className="text-xs font-semibold text-slate-500">{summary.garantia}</p>
            </>
          )}
          <Link href={`/ordenes/${id}/hoja`} className="block text-center text-sm font-extrabold text-sky-700 underline">Ver la hoja para imprimir o PDF</Link>
        </section>

        {/* Presupuesto */}
        <section className="rounded-3xl border-2 border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold uppercase tracking-widest text-slate-500">Presupuesto</p>
            <p className="text-xl font-black text-slate-900">{eur(budget.accepted ? budget.totalWithExtras : linesTotal)}</p>
          </div>
          {budget.accepted && <p className="text-xs font-bold text-emerald-700">Aceptado por {budget.authorizedBy} ({budget.authorizedVia}) · {when(budget.authorizedAt)}</p>}
          {lines.length === 0 && <p className="text-sm font-semibold text-slate-400">Sin líneas todavía.</p>}
          {lines.map((l) => (
            <div key={l.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm font-semibold">
              <span className="min-w-0 flex-1">{l.qty !== 1 ? `${l.qty} × ` : ""}{l.concept}</span>
              <span className="font-extrabold">{eur(l.qty * l.price)}</span>
              {!budget.accepted && isOffice && (
                <button type="button" onClick={() => { setLines((p) => p.filter((x) => x.id !== l.id)); setLinesDirty(true); }} className="text-xs font-extrabold text-rose-600">Quitar</button>
              )}
            </div>
          ))}
          {!budget.accepted && isOffice && (
            <>
              <CatalogPicker products={products} onPick={(p) => addLine({ id: `${Date.now()}`, concept: p.name, qty: 1, price: Number(p.price ?? 0), productId: p.id })} />
              <div className="grid grid-cols-[minmax(0,1fr)_72px_auto] gap-2">
                <input className="min-w-0 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold" placeholder="Otra cosa" value={freeConcept} onChange={(e) => setFreeConcept(e.target.value)} />
                <input className="min-w-0 rounded-xl border border-slate-200 px-2 py-2 text-sm font-semibold" placeholder="€" inputMode="decimal" value={freePrice} onChange={(e) => setFreePrice(e.target.value)} />
                <button type="button" disabled={!freeConcept.trim()} onClick={() => { addLine({ id: `${Date.now()}`, concept: freeConcept.trim(), qty: 1, price: Number(freePrice.replace(",", ".")) || 0, productId: null }); setFreeConcept(""); setFreePrice(""); }} className="btn-tap rounded-xl bg-slate-900 px-3 text-sm font-extrabold text-white disabled:opacity-40">Añadir</button>
              </div>
              {linesDirty && (
                <button type="button" disabled={busy} onClick={() => run(() => saveBudgetLines(id, lines), "Presupuesto guardado.")} className="btn-tap w-full rounded-2xl bg-slate-900 px-4 py-3 text-base font-extrabold text-white">Guardar presupuesto</button>
              )}
              {lines.length > 0 && !linesDirty && wa(`Hola ${ot.clientName ?? ""}, el presupuesto para ${ot.plate} es de ${eur(linesTotal)} (sin IVA): ${lines.map((l) => l.concept).join(", ")}. ¿Le parece bien?`) && (
                <a href={wa(`Hola ${ot.clientName ?? ""}, el presupuesto para ${ot.plate} es de ${eur(linesTotal)} (sin IVA): ${lines.map((l) => l.concept).join(", ")}. ¿Le parece bien?`)!} target="_blank" rel="noreferrer" className="block text-center text-sm font-extrabold text-emerald-700 underline">Mandar el presupuesto por WhatsApp</a>
              )}
            </>
          )}

          {/* Trabajos adicionales */}
          {(budget.accepted || budget.extras.length > 0) && (
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <p className="text-sm font-black text-slate-800">Algo más que hace falta</p>
              {budget.extras.map((e) => (
                <div key={e.id} className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
                  <div className="flex justify-between font-semibold"><span>{e.description}</span><span className="font-extrabold">{e.amount !== null ? eur(e.amount) : ""}</span></div>
                  {e.status === "PENDIENTE" ? (
                    isOffice ? (
                      <div className="mt-2 space-y-2">
                        <div className="flex flex-wrap gap-1">
                          {AUTH_VIAS.map((v) => <button key={v} type="button" onClick={() => setVia(v)} className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${via === v ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600"}`}>{v}</button>)}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button type="button" onClick={() => run(() => decideExtraWork(id, e.id, { status: "AUTORIZADO", authorizedVia: via }), "Apuntado: lo acepta.")} className="btn-tap rounded-xl bg-emerald-600 px-3 py-2 text-sm font-extrabold text-white">El cliente acepta</button>
                          <button type="button" onClick={() => run(() => decideExtraWork(id, e.id, { status: "RECHAZADO", authorizedVia: via }), "Apuntado: no lo acepta.")} className="btn-tap rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-extrabold text-slate-700">No lo acepta</button>
                        </div>
                        {wa(`Hola ${ot.clientName ?? ""}, en ${ot.plate} hace falta también: ${e.description}${e.amount !== null ? ` (${eur(e.amount)} sin IVA)` : ""}. ¿Lo hacemos?`) && (
                          <a href={wa(`Hola ${ot.clientName ?? ""}, en ${ot.plate} hace falta también: ${e.description}${e.amount !== null ? ` (${eur(e.amount)} sin IVA)` : ""}. ¿Lo hacemos?`)!} target="_blank" rel="noreferrer" className="block text-xs font-extrabold text-emerald-700 underline">Preguntar por WhatsApp</a>
                        )}
                      </div>
                    ) : <p className="text-xs font-bold text-amber-700">Pendiente de que el cliente lo acepte (oficina le pregunta).</p>
                  ) : (
                    <p className={`text-xs font-bold ${e.status === "AUTORIZADO" ? "text-emerald-700" : "text-rose-700"}`}>
                      {e.status === "AUTORIZADO" ? "Aceptado" : "No aceptado"} · {e.authorizedBy} · {e.authorizedVia} · {when(e.authorizedAt)}
                    </p>
                  )}
                </div>
              ))}
              {step !== "entregado" && isWorkshop && (
                <>
                  <CatalogPicker products={products} onPick={(p) => run(() => addExtraWork(id, { productId: p.id }), "Añadido. Oficina lo consulta con el cliente.")} />
                  <div className="grid grid-cols-[minmax(0,1fr)_72px_auto] gap-2">
                    <input className="min-w-0 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold" placeholder="Qué más hace falta" value={extraText} onChange={(e) => setExtraText(e.target.value)} />
                    <input className="min-w-0 rounded-xl border border-slate-200 px-2 py-2 text-sm font-semibold" placeholder="€" inputMode="decimal" value={extraPrice} onChange={(e) => setExtraPrice(e.target.value)} />
                    <button type="button" disabled={!extraText.trim()} onClick={() => run(async () => { await addExtraWork(id, { description: extraText, amount: extraPrice }); setExtraText(""); setExtraPrice(""); }, "Añadido. Oficina lo consulta con el cliente.")} className="btn-tap rounded-xl bg-slate-900 px-3 text-sm font-extrabold text-white disabled:opacity-40">Añadir</button>
                  </div>
                </>
              )}
              {pendingExtras.length > 0 && <p className="text-xs font-semibold text-slate-500">No se hace nada extra sin que el cliente diga que sí.</p>}
            </div>
          )}
        </section>

        {/* Fotos y nota (opcionales) */}
        <section className="rounded-3xl border-2 border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold uppercase tracking-widest text-slate-500">Fotos y notas <span className="normal-case tracking-normal font-semibold text-slate-400">(si hacen falta)</span></p>
            <button type="button" onClick={() => fileRef.current?.click()} className="btn-tap rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-extrabold text-slate-800">+ Foto</button>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void run(async () => addPhoto(id, { tag: step === "citado" ? "Recepción" : step === "entregado" || step === "listo" ? "Entrega" : "Reparación", dataUrl: await compressImage(f) }), "Foto guardada.");
            }} />
          </div>
          {photos.length > 0 && (
            <div className="flex gap-2 overflow-x-auto">
              {photos.map((p) => (
                <div key={p.id} className="relative shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.dataUrl} alt={`Foto ${p.tag}`} className="h-24 w-24 rounded-xl object-cover" />
                  <button type="button" onClick={() => { if (window.confirm("¿Borrar esta foto?")) void run(() => deletePhoto(id, p.id)); }} className="absolute right-1 top-1 rounded-full bg-slate-900/70 px-1.5 text-xs font-black text-white">×</button>
                </div>
              ))}
            </div>
          )}
          {notes.map((n) => <p key={n.id} className="rounded-xl bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">{n.text} <span className="text-xs text-slate-400">· {n.actorName} · {when(n.createdAt)}</span></p>)}
          <div className="flex gap-2">
            <input className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold" placeholder="Escribe una nota" value={noteText} onChange={(e) => setNoteText(e.target.value)} />
            <button type="button" disabled={!noteText.trim()} onClick={() => run(async () => { await createWorkOrderNote({ id, text: noteText.trim(), actorName: activeUser?.name }); setNoteText(""); }, "Nota guardada.")} className="btn-tap rounded-xl bg-slate-900 px-3 text-sm font-extrabold text-white disabled:opacity-40">Guardar</button>
          </div>
        </section>

        {/* Corregir datos e historial */}
        <details className="rounded-3xl border-2 border-slate-200 bg-white p-4">
          <summary className="cursor-pointer text-sm font-extrabold text-slate-600">Corregir datos · Historial</summary>
          <div className="mt-3 space-y-3">
            {isOffice && ot.appointmentId && (
              editing ? (
                <div className="space-y-2">
                  {([["name", "Cliente"], ["phone", "Teléfono"], ["plate", "Matrícula"], ["model", "Marca y modelo"], ["work", "Trabajo"]] as const).map(([k, label]) => (
                    <input key={k} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold" placeholder={label} value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
                  ))}
                  <div className="flex gap-2">
                    <button type="button" onClick={() => run(async () => {
                      await updateAppointment({ id: ot.appointmentId!, client: { name: edit.name || undefined, phone: edit.phone || undefined }, vehicle: { plate: edit.plate || undefined, model: edit.model || undefined }, workType: edit.work || undefined });
                      setEditing(false);
                    }, "Datos corregidos.")} className="btn-tap flex-1 rounded-xl bg-slate-900 px-3 py-2 text-sm font-extrabold text-white">Guardar</button>
                    <button type="button" onClick={() => setEditing(false)} className="btn-tap rounded-xl border border-slate-200 px-3 py-2 text-sm font-extrabold">Cancelar</button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => { setEdit({ name: ot.clientName ?? "", phone: ot.clientPhone ?? "", plate: ot.plate ?? "", model: ot.vehicleModel ?? "", work: work ?? "" }); setEditing(true); }} className="btn-tap rounded-xl border border-slate-200 px-3 py-2 text-sm font-extrabold text-slate-800">Corregir cliente, matrícula o trabajo</button>
              )
            )}
            <ul className="space-y-1">
              {audit.map((a) => (
                <li key={a.id} className="text-xs font-semibold text-slate-600">{when(a.createdAt)} · {a.message}{a.actorName ? ` · ${a.actorName}` : ""}</li>
              ))}
            </ul>
          </div>
        </details>
      </div>

      {toast && <div className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md rounded-2xl bg-slate-900 px-4 py-3 text-center text-sm font-extrabold text-white shadow-xl">{toast}</div>}
      <MobileNav />
    </main>
  );
}
