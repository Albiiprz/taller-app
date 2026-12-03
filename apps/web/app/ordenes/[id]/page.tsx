'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "../../components/useSession";
import FirmarEnOtraPantalla from "../../components/FirmarEnOtraPantalla";
import ContactoCliente, { useContacto } from "../../components/ContactoCliente";
import { canalFirma, decirFirma } from "../../core/pantallaCliente";
import type { OtItem } from "../../core/workflow";
import {
  createWorkOrderNote,
  getWorkOrderAudit,
  getWorkOrderById,
  getWorkOrderNotes,
  hasNoPlate,
  listInventoryProducts,
  vehicleText,
  type InventoryProduct,
  type WorkOrderAuditEvent,
  type WorkOrderNote,
} from "../../core/ordersApi";
import {
  addExtraWork,
  addPhoto,
  addSignature,
  AUTH_VIAS,
  conIva,
  decideExtraWork,
  deletePhoto,
  empezar,
  eur,
  getBudget,
  getSummary,
  IVA_PCT,
  listPhotos,
  listSignatures,
  saveBudgetLines,
  terminar,
  type AuthVia,
  type BudgetLine,
  type OrdenBudget,
  type OrdenPhoto,
  type OrdenSignature,
  type OrdenSummary,
} from "../../core/ordenApi";
import {
  Button,
  Empty,
  Field,
  I,
  inputCls,
  LinkRow,
  MoneyRow,
  SearchBox,
  Sheet,
  Shell,
  StepPill,
  Stepper,
  TextLink,
  Toast,
} from "../../components/ds";

// Orden de reparación: entrada (firma) → trabajo (Empiezo / Terminado) → salida (firma).

type Product = InventoryProduct & { price?: number | null; kind?: string | null };

const OFFICE = ["Administración", "Oficina", "Jefe de Taller", "Contabilidad"];
const WORKSHOP = ["Administración", "Oficina", "Jefe de Taller", "Técnico"];
const STORAGE_PHOTOS = "taller_photos_v1";
const STORAGE_BUDGET = "taller_budget_v1";

function when(value?: string | null) {
  return value ? new Date(value).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "";
}
function hour(value?: string | null) {
  return value ? new Date(value).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "";
}
function hm(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}
function plain(v: string) {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
function waLink(phone: string | null | undefined, text: string) {
  const digits = (phone ?? "").replace(/\D+/g, "");
  if (!digits) return null;
  return `https://wa.me/${digits.length === 9 ? `34${digits}` : digits}?text=${encodeURIComponent(text)}`;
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

function SignaturePad({ text, defaultName, onSave }: { text: string; defaultName: string; onSave: (name: string, dataUrl: string) => Promise<void> }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);

  function reset() {
    const c = canvasRef.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#0f172a";
    setHasInk(false);
  }
  useEffect(reset, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-amber-900">
        <p className="font-semibold">{text}</p>
      </div>
      <Field label="Nombre de quien firma"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div>
        <p className="mb-1.5 text-[16px] font-semibold text-slate-700">Firma con el dedo</p>
        <canvas
          ref={canvasRef}
          className="h-48 w-full touch-none rounded-xl border border-dashed border-slate-400 bg-white"
          onPointerDown={(e) => { drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); const ctx = e.currentTarget.getContext("2d")!; const p = point(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); }}
          onPointerMove={(e) => { if (!drawing.current) return; const ctx = e.currentTarget.getContext("2d")!; const p = point(e); ctx.lineTo(p.x, p.y); ctx.stroke(); setHasInk(true); }}
          onPointerUp={() => { drawing.current = false; }}
        />
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-3">
        <Button kind="outline" onClick={reset}>Limpiar</Button>
        <Button disabled={!hasInk || !name.trim() || busy} onClick={async () => { setBusy(true); try { await onSave(name.trim(), canvasRef.current!.toDataURL("image/png")); } finally { setBusy(false); } }}>
          Confirmar firma
        </Button>
      </div>
    </div>
  );
}

function CatalogSearch({ products, onPick }: { products: Product[]; onPick: (p: Product) => void }) {
  const [q, setQ] = useState("");
  const found = useMemo(() => {
    const t = plain(q.trim());
    if (t.length < 2) return [];
    return products.filter((p) => plain(`${p.id} ${p.name} ${p.barcode ?? ""}`).includes(t)).slice(0, 8);
  }, [q, products]);
  return (
    <div>
      <SearchBox value={q} onChange={setQ} placeholder="Buscar en el catálogo" />
      {found.length > 0 && <p className="mt-4 text-[15px] font-semibold text-slate-500">Resultados</p>}
      {found.map((p) => (
        <button key={p.id} type="button" onClick={() => { onPick(p); setQ(""); }} className="flex w-full items-center gap-3 border-b border-slate-200 py-3.5 text-left">
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-bold text-[#0f2a44]">{p.name}</span>
            <span className="block text-[14px] text-slate-500">{p.kind === "servicio" ? "Servicio" : `Pieza · quedan ${p.stock}`}</span>
          </span>
          <span className="text-right">
            <span className="block text-[17px] font-bold text-[#0f2a44]">{p.price !== null && p.price !== undefined ? eur(Number(p.price)) : "—"}</span>
            <span className="block text-[14px] text-green-700">+ Añadir</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function FreeLine({ label, onAdd }: { label: string; onAdd: (concept: string, price: string) => void }) {
  const [c, setC] = useState("");
  const [p, setP] = useState("");
  return (
    <div className="mt-5 rounded-xl bg-slate-50 p-4">
      <p className="text-[15px] font-semibold text-slate-700">{label}</p>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_96px] gap-2">
        <input className={inputCls} placeholder="Concepto" value={c} onChange={(e) => setC(e.target.value)} />
        <input className={inputCls} placeholder="€" inputMode="decimal" value={p} onChange={(e) => setP(e.target.value)} />
      </div>
      <Button kind="outline" full className="mt-3" disabled={!c.trim()} onClick={() => { onAdd(c.trim(), p); setC(""); setP(""); }}>Añadir</Button>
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
  const [sheet, setSheet] = useState<"" | "entrada" | "entrega" | "linea" | "extra">("");
  const [panel, setPanel] = useState<"" | "fotos" | "historial">("");
  const [via, setVia] = useState<AuthVia>("WhatsApp");
  const [noteText, setNoteText] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);
  const router = useRouter();
  // De dónde se venía (Hoy, Taller, Calendario…), para la flecha de volver.
  const [volver, setVolver] = useState("/inicio");
  useEffect(() => {
    try {
      const clave = `ds-volver-${id}`;
      const antes = sessionStorage.getItem("ds-ruta-antes") ?? "";
      const propia = antes.split("?")[0] === `/ordenes/${id}`;
      if (antes.startsWith("/") && !antes.startsWith("//") && !propia) sessionStorage.setItem(clave, antes);
      setVolver(sessionStorage.getItem(clave) || "/inicio");
    } catch { /* sin memoria: a Hoy */ }
  }, [id]);
  const contacto = useContacto(isOffice && (sheet === "entrada" || sheet === "entrega") ? id : null);

  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(""), 3000); };

  const load = useCallback(async () => {
    try {
      const [o, s, b, sg, ph] = await Promise.all([getWorkOrderById(id), getSummary(id), getBudget(id), listSignatures(id), listPhotos(id)]);
      setOt(o); setSummary(s); setBudget(b); setSignatures(sg); setPhotos(ph);
      getWorkOrderNotes(id).then(setNotes).catch(() => null);
      getWorkOrderAudit(id).then(setAudit).catch(() => null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude abrir este trabajo.");
    }
  }, [id]);

  useEffect(() => {
    void migrateLocalData().finally(() => void load());
    listInventoryProducts().then((p) => setProducts(p as Product[])).catch(() => setProducts([]));
    const h = window.location.hash;
    if (h === "#fotos") setPanel("fotos");
    if (h === "#extra") setSheet("extra");
  }, [load]);

  async function run(action: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    try { await action(); await load(); if (ok) say(ok); }
    catch (e) { say(e instanceof Error ? e.message : "No se pudo guardar."); }
    finally { setBusy(false); }
  }

  // El cliente ha firmado en su pantalla: la entrada se actualiza aquí y la entrega lleva a la hoja firmada.
  useEffect(() => {
    const c = canalFirma((m) => {
      if (m.tipo !== "firmado" || m.id !== id) return;
      setSheet("");
      if (m.momento === "ENTREGA") { router.push(`/ordenes/${id}/hoja`); return; }
      setToast("Entrada firmada.");
      window.setTimeout(() => setToast(""), 3000);
      void load();
    });
    return c.cerrar;
  }, [id, load, router]);

  if (error) return <Shell back="/inicio"><p className="text-[17px] text-red-700">{error}</p><TextLink href="/inicio">Volver</TextLink></Shell>;
  if (!ot || !summary || !budget) return <Shell back="/inicio"><Empty>Cargando…</Empty></Shell>;

  const step = summary.step;
  const entrada = signatures.filter((s) => s.moment === "ENTRADA").at(-1);
  const salida = signatures.filter((s) => s.moment === "ENTREGA").at(-1);
  const work = ot.appointmentWorkType || ot.title;
  const total = budget.lines.reduce((a, l) => a + l.qty * l.price, 0);
  const accepted = budget.extras.filter((e) => e.status === "AUTORIZADO");
  const pending = budget.extras.filter((e) => e.status === "PENDIENTE");
  const canEditLines = isOffice && !budget.accepted && step !== "entregado";
  const vat = conIva(budget.totalWithExtras);
  const entradaText = budget.lines.length > 0
    ? `Acepto el presupuesto de ${eur(conIva(total).total)} IVA incluido y dejo ${vehicleText(ot.plate)} en el taller.`
    : `Dejo ${vehicleText(ot.plate)} en el taller y autorizo el diagnóstico. El presupuesto se me comunicará antes de reparar.`;
  const salidaText = `Recojo ${vehicleText(ot.plate)}. ${summary.garantia}`;
  const listoMsg = `Hola ${ot.clientName ?? ""}, ${hasNoPlate(ot.plate) ? "su vehículo" : `su vehículo ${ot.plate}`} ya está listo en Talleres MALU. Importe: ${eur(vat.total)} IVA incluido.`;

  const saveLines = (lines: BudgetLine[]) => run(() => saveBudgetLines(id, lines));

  return (
    <Shell back={volver}>
      <Link href={volver} className="-ml-1.5 mb-3 hidden items-center gap-1 rounded-lg py-1 pl-0.5 pr-3 text-[16px] font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-[#0f2a44] lg:inline-flex">
        <I name="back" className="h-5 w-5" /> Volver
      </Link>
      {/* Cabecera del vehículo */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
          <h1 className={`min-w-0 font-extrabold leading-none tracking-tight text-[#0f2a44] ${hasNoPlate(ot.plate) ? "text-[34px]" : "text-[48px]"}`}>{ot.plate}</h1>
          <span className="ml-auto inline-flex"><StepPill step={step} /></span>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          {hasNoPlate(ot.plate) && isOffice && ot.appointmentId && (
            <Link href={`/citas/${ot.appointmentId}?volver=/ordenes/${id}`} className="mt-2 inline-block text-[16px] font-semibold text-amber-700 underline underline-offset-4">Añadir la matrícula</Link>
          )}
          <p className="mt-3 text-[21px] text-slate-700">{ot.clientName || "Sin cliente"}</p>
          <p className="text-[21px] text-slate-700">{work}</p>
        </div>
        <div className="text-[16px] text-slate-500">
          {ot.clientPhone && <a href={`tel:${ot.clientPhone}`} className="flex items-center gap-2 text-[#0f2a44]"><I name="phone" className="h-5 w-5" />{ot.clientPhone}</a>}
          {ot.vehicleModel && <p className="mt-1">{ot.vehicleModel}</p>}
        </div>
      </div>

      <div className="mt-8 border-b border-slate-200 pb-6"><Stepper step={step} /></div>

      {/* Presupuesto */}
      <section className="border-b border-slate-200 py-6">
        <div className="flex items-center justify-between">
          <h2 className="text-[26px] font-extrabold tracking-tight text-[#0f2a44]">Presupuesto</h2>
          {canEditLines && <Button kind="outline" size="sm" icon="pencil" onClick={() => setSheet("linea")}>Añadir concepto</Button>}
        </div>
        {budget.lines.length === 0 && accepted.length === 0 ? (
          <p className="mt-3 text-[17px] text-slate-500">Sin conceptos todavía.</p>
        ) : (
          <div className="mt-2">
            {budget.lines.map((l) => (
              <MoneyRow key={l.id} label={`${l.qty !== 1 ? `${l.qty} × ` : ""}${l.concept}`} value={eur(l.qty * l.price)}
                right={canEditLines ? <button type="button" aria-label="Quitar" onClick={() => void saveLines(budget.lines.filter((x) => x.id !== l.id))} className="p-1 text-slate-500"><I name="trash" className="h-5 w-5" /></button> : undefined} />
            ))}
            {accepted.map((e) => <MoneyRow key={e.id} label={<>{e.description} <span className="text-[14px] text-green-700">· extra aceptado</span></>} value={e.amount !== null ? eur(e.amount) : "—"} />)}
            <MoneyRow label="Total sin IVA" value={eur(vat.base)} />
            <MoneyRow label={`IVA ${IVA_PCT} %`} value={eur(vat.iva)} />
            <MoneyRow label="Total con IVA" value={eur(vat.total)} strong />
          </div>
        )}
        {budget.accepted && <p className="text-[15px] text-green-700">Aceptado por {budget.authorizedBy} ({budget.authorizedVia}) · {when(budget.authorizedAt)}</p>}
        {canEditLines && budget.lines.length > 0 && waLink(ot.clientPhone, "") && (
          <a className="mt-3 inline-flex items-center gap-2 text-[16px] text-slate-600 underline underline-offset-4"
            href={waLink(ot.clientPhone, `Hola ${ot.clientName ?? ""}, el presupuesto para ${vehicleText(ot.plate)} es de ${eur(conIva(total).total)} IVA incluido: ${budget.lines.map((l) => l.concept).join(", ")}. ¿Le parece bien?`)!} target="_blank" rel="noreferrer">
            <I name="whatsapp" className="h-5 w-5" />Mandar presupuesto por WhatsApp
          </a>
        )}
      </section>

      {/* Extras pendientes de que el cliente diga sí o no */}
      {pending.map((e) => (
        <section key={e.id} className="border-b border-slate-200 py-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[22px] font-extrabold text-[#0f2a44]">Extra pendiente</h2>
            <span className="rounded-lg bg-amber-50 px-3 py-1 text-[15px] font-semibold text-amber-700">Pendiente</span>
          </div>
          <p className="mt-3 text-[19px] font-bold text-[#0f2a44]">{e.description}</p>
          <p className="text-[15px] text-slate-500">Lo pidió {e.createdBy || "el taller"}</p>
          <MoneyRow label="Importe del extra (sin IVA)" value={e.amount !== null ? eur(e.amount) : "—"} />
          {isOffice ? (
            <>
              <p className="mt-4 text-[16px] font-semibold text-slate-700">¿Cómo ha respondido el cliente?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {AUTH_VIAS.map((v) => (
                  <button key={v} type="button" onClick={() => setVia(v)} className={`rounded-lg border px-4 py-2 text-[16px] ${via === v ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-300 text-slate-700"}`}>{v}</button>
                ))}
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Button onClick={() => run(() => decideExtraWork(id, e.id, { status: "AUTORIZADO", authorizedVia: via }), "Apuntado: lo acepta.")}>Registrar aceptación</Button>
                <Button kind="outline" onClick={() => run(() => decideExtraWork(id, e.id, { status: "RECHAZADO", authorizedVia: via }), "Apuntado: no lo acepta.")}>El cliente no acepta</Button>
              </div>
              {waLink(ot.clientPhone, "") && (
                <a className="mt-3 inline-flex items-center gap-2 text-[16px] text-slate-600 underline underline-offset-4" target="_blank" rel="noreferrer"
                  href={waLink(ot.clientPhone, `Hola ${ot.clientName ?? ""}, en ${vehicleText(ot.plate)} hace falta también: ${e.description}${e.amount !== null ? ` (${eur(conIva(e.amount).total)} IVA incluido)` : ""}. ¿Lo hacemos?`)!}>
                  <I name="whatsapp" className="h-5 w-5" />Preguntar por WhatsApp
                </a>
              )}
            </>
          ) : <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-amber-800">Oficina lo confirma con el cliente. No se hace hasta que diga que sí.</p>}
        </section>
      ))}

      {/* Acción principal */}
      <section className="border-b border-slate-200 py-6">
        <h2 className="text-[26px] font-extrabold tracking-tight text-[#0f2a44]">Acción principal</h2>

        {step === "citado" && (
          <>
            <p className="mt-2 text-[17px] text-slate-600">{isOffice ? "El cliente debe firmar para aceptar el trabajo y el presupuesto." : "Esperando a que el cliente firme la entrada en oficina."}</p>
            {isOffice && <Button size="lg" full className="mt-5" onClick={() => setSheet("entrada")}>Firmar entrada</Button>}
            {isWorkshop && <p className="mt-4 text-center"><TextLink onClick={() => void run(() => empezar(id), "Trabajo empezado.")}>Empezar sin firma (solo si es necesario)</TextLink></p>}
          </>
        )}

        {step === "en_taller" && (
          <>
            <p className="mt-2 text-[17px] text-slate-600">
              {summary.running ? <>En marcha desde las <b className="text-slate-800">{hour(summary.startedAt)}</b>{ot.technicianName ? ` · ${ot.technicianName}` : ""}</> : summary.seconds > 0 ? `Parado. Llevamos ${hm(summary.seconds)}.` : "Pulsa Empiezo cuando te pongas con él."}
            </p>
            {isWorkshop && (summary.running ? (
              <Button kind="success" size="lg" full className="mt-5" disabled={busy} onClick={() => void run(() => terminar(id), "Trabajo terminado.")}>Terminado</Button>
            ) : (
              <div className="mt-5 grid grid-cols-2 gap-3">
                <Button size="lg" disabled={busy} onClick={() => void run(() => empezar(id), "Trabajo empezado.")}>Empiezo</Button>
                <Button kind="success" size="lg" disabled={busy} onClick={() => void run(() => terminar(id), "Trabajo terminado.")}>Terminado</Button>
              </div>
            ))}
            {!entrada && <p className="mt-3 text-[15px] text-amber-700">Falta la firma de entrada del cliente.</p>}
          </>
        )}

        {step === "listo" && (
          <>
            <p className="mt-2 text-[17px] text-slate-600">Trabajo terminado{summary.finishedAt ? ` a las ${hour(summary.finishedAt)}` : ""}{summary.seconds > 0 ? ` · ${hm(summary.seconds)} de trabajo` : ""}. Avisa al cliente y recoge su firma al entregar.</p>
            {waLink(ot.clientPhone, listoMsg) && (
              <a href={waLink(ot.clientPhone, listoMsg)!} target="_blank" rel="noreferrer" className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-400 px-5 py-3 text-[18px] font-bold text-[#0f2a44]">
                <I name="whatsapp" className="h-6 w-6" />Avisar al cliente por WhatsApp
              </a>
            )}
            {isOffice && <Button size="lg" full className="mt-3" onClick={() => setSheet("entrega")}>Firmar entrega</Button>}
          </>
        )}

        {step === "entregado" && (
          <>
            <div className="mt-3 flex items-start gap-3 rounded-xl bg-green-50 px-4 py-4 text-green-800">
              <I name="check" className="mt-0.5 h-6 w-6 shrink-0" strokeWidth={2.6} />
              <div>
                <p className="text-[18px] font-bold">Vehículo entregado</p>
                <p className="text-[16px]">{salida ? `Recogido por ${salida.signerName} · ${when(salida.createdAt)}` : "Entregado."}</p>
              </div>
            </div>
            <p className="mt-4 text-[16px] text-slate-600">{summary.garantia}</p>
          </>
        )}
      </section>

      {/* Más cosas (opcionales) */}
      <div>
        {isOffice && ot.appointmentId && step !== "entregado" && (
          <LinkRow icon="pencil" label={<>Editar cita <span className="text-[15px] text-slate-500">· día, hora, técnico o datos del cliente</span></>} href={`/citas/${ot.appointmentId}?volver=/ordenes/${id}`} />
        )}
        {isWorkshop && step !== "entregado" && <LinkRow icon="plus" label="Añadir extra" onClick={() => setSheet("extra")} />}
        <LinkRow icon="camera" label={`Fotos y notas (opcional)${photos.length + notes.length > 0 ? ` · ${photos.length + notes.length}` : ""}`} open={panel === "fotos"} onClick={() => setPanel(panel === "fotos" ? "" : "fotos")} />
        {panel === "fotos" && (
          <div className="border-b border-slate-200 pb-5">
            <div className="flex flex-wrap gap-3">
              {photos.map((p) => (
                <div key={p.id} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.dataUrl} alt={`Foto ${p.tag}`} className="h-24 w-24 rounded-xl object-cover" />
                  <button type="button" aria-label="Borrar foto" onClick={() => { if (window.confirm("¿Borrar esta foto?")) void run(() => deletePhoto(id, p.id)); }} className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-slate-700"><I name="trash" className="h-4 w-4" /></button>
                </div>
              ))}
              <button type="button" onClick={() => fileRef.current?.click()} className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-400 text-[14px] text-slate-600">
                <I name="camera" className="h-7 w-7" />Foto
              </button>
              <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void run(async () => addPhoto(id, { tag: step === "citado" ? "Recepción" : step === "en_taller" ? "Reparación" : "Entrega", dataUrl: await compressImage(f) }), "Foto guardada.");
              }} />
            </div>
            {notes.map((n) => <p key={n.id} className="mt-3 text-[16px] text-slate-700">{n.text} <span className="text-[14px] text-slate-400">· {n.actorName} · {when(n.createdAt)}</span></p>)}
            <div className="mt-3 flex gap-2">
              <input className={inputCls} placeholder="Escribe una nota" value={noteText} onChange={(e) => setNoteText(e.target.value)} />
              <Button kind="outline" disabled={!noteText.trim()} onClick={() => run(async () => { await createWorkOrderNote({ id, text: noteText.trim(), actorName: activeUser?.name }); setNoteText(""); }, "Nota guardada.")}>Guardar</Button>
            </div>
          </div>
        )}
        <LinkRow icon="history" label="Historial y datos" open={panel === "historial"} onClick={() => setPanel(panel === "historial" ? "" : "historial")} />
        {panel === "historial" && (
          <div className="border-b border-slate-200 pb-5">

            {audit.length === 0 ? <p className="text-[15px] text-slate-500">Sin movimientos todavía.</p> : audit.map((a) => (
              <p key={a.id} className="border-b border-slate-100 py-2 text-[15px] text-slate-700"><span className="text-slate-500">{when(a.createdAt)}</span> · {a.message}{a.actorName ? <span className="text-slate-500"> · {a.actorName}</span> : null}</p>
            ))}
          </div>
        )}
        <LinkRow icon="doc" label="Hoja para el cliente (PDF)" href={`/ordenes/${id}/hoja`} />
      </div>

      {/* Ventanas */}
      <Sheet open={sheet === "entrada"} title="Firma de entrada" onClose={() => setSheet("")}>
        <FirmarEnOtraPantalla id={id} momento="ENTRADA" />
        <ContactoCliente contacto={contacto} />
        <SignaturePad text={entradaText} defaultName={ot.clientName ?? ""} onSave={(name, dataUrl) => run(async () => { await contacto.guardar(); await addSignature(id, { moment: "ENTRADA", signerName: name, dataUrl }); decirFirma({ tipo: "quitar", id }); setSheet(""); }, "Entrada firmada.")} />
      </Sheet>
      <Sheet open={sheet === "entrega"} title="Firma de entrega" onClose={() => setSheet("")}>
        <FirmarEnOtraPantalla id={id} momento="ENTREGA" />
        <ContactoCliente contacto={contacto} />
        <SignaturePad text={salidaText} defaultName={entrada?.signerName ?? ot.clientName ?? ""} onSave={(name, dataUrl) => run(async () => { await contacto.guardar(); await addSignature(id, { moment: "ENTREGA", signerName: name, dataUrl }); decirFirma({ tipo: "quitar", id }); setSheet(""); router.push(`/ordenes/${id}/hoja`); }, "Vehículo entregado.")} />
      </Sheet>
      <Sheet open={sheet === "linea"} title="Añadir al presupuesto" onClose={() => setSheet("")}>
        <CatalogSearch products={products} onPick={(p) => { void saveLines([...budget.lines, { id: `${Date.now()}`, concept: p.name, qty: 1, price: Number(p.price ?? 0), productId: p.id }]); setSheet(""); }} />
        <FreeLine label="¿No está en el catálogo? Escríbelo:" onAdd={(c, p) => { void saveLines([...budget.lines, { id: `${Date.now()}`, concept: c, qty: 1, price: Number(p.replace(",", ".")) || 0, productId: null }]); setSheet(""); }} />
      </Sheet>
      <Sheet open={sheet === "extra"} title="Añadir extra" onClose={() => setSheet("")}>
        <p className="mb-4 text-[16px] text-slate-600">Oficina lo consulta con el cliente. No se hace hasta que diga que sí.</p>
        <CatalogSearch products={products} onPick={(p) => { void run(() => addExtraWork(id, { productId: p.id }), "Extra añadido."); setSheet(""); }} />
        <FreeLine label="O escribe qué hace falta:" onAdd={(c, p) => { void run(() => addExtraWork(id, { description: c, amount: p }), "Extra añadido."); setSheet(""); }} />
      </Sheet>

      <Toast message={toast} />
      {busy && <span className="sr-only">Guardando…</span>}
    </Shell>
  );
}
