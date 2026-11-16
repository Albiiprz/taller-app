'use client';

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Role } from "../../components/useRole";
import type { OtItem } from "../../core/workflow";
import type { WorkOrderChecklist } from "../../core/ordersApi";
import {
  AUTH_VIAS,
  addExtraWork,
  addSignature,
  decideExtraWork,
  getSheet,
  listSignatures,
  saveSheet,
  setInternalApproval,
  type AuthVia,
  type OrdenBudget,
  type OrdenSignature,
  type SheetData,
  type SheetSection,
} from "../../core/ordenApi";

type Tab = "fotos" | "material" | "entrada" | "mas";

type Props = {
  id: string;
  ot: OtItem;
  role: Role;
  checklist: WorkOrderChecklist;
  budget: OrdenBudget;
  photosCount: number;
  onBudgetChange: (b: OrdenBudget) => void;
  onSaved: () => void;
  onError: (message: string) => void;
  onGoTab: (tab: Tab) => void;
};

// Quién rellena cada parte (igual que el borrador de Llave y que el servidor).
const SECTION_ROLES: Record<SheetSection, Role[]> = {
  recepcion: ["Administración", "Oficina", "Jefe de Taller"],
  inspeccion: ["Administración", "Jefe de Taller", "Técnico"],
  ejecucion: ["Administración", "Jefe de Taller", "Técnico"],
  entrega: ["Administración", "Oficina", "Contabilidad"],
};
const SECTION_WHO: Record<SheetSection, string> = {
  recepcion: "Recepción / oficina",
  inspeccion: "Taller",
  ejecucion: "Taller",
  entrega: "Oficina",
};

export const CANALES = [
  ["llamada", "Llamada"], ["whatsapp", "WhatsApp"], ["web", "Web"], ["recomendacion", "Recomendación"], ["otro", "Otro"],
] as const;
export const URGENCIAS = [["normal", "Normal"], ["urgente", "Urgente"], ["frio_ruta", "Frío en ruta con mercancía"]] as const;
export const SERVICIOS = [
  ["tacografo", "Tacógrafo"], ["limitador", "Limitador de velocidad"], ["frio", "Frío"],
  ["electricidad", "Electricidad"], ["climatizacion", "Climatización"], ["otro", "Otro"],
] as const;
export const DOCUMENTOS = [
  ["docFichaTecnica", "Ficha técnica"], ["docPermisoCirculacion", "Permiso de circulación"],
  ["docDatosFrio", "Datos del equipo de frío"], ["docAtp", "ATP"],
] as const;
export const RESENA = [["si", "Sí"], ["no", "No"], ["no_procede", "No procede"]] as const;

const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 disabled:bg-slate-50 disabled:text-slate-500";
const label = "text-xs font-extrabold text-slate-600";

function eur(n: number) {
  return `${n.toFixed(2).replace(".", ",")} €`;
}

function Chips({ options, value, onChange, disabled, multi }: {
  options: ReadonlyArray<readonly [string, string]>;
  value: string | string[] | undefined;
  onChange: (v: string | string[]) => void;
  disabled?: boolean;
  multi?: boolean;
}) {
  const selected = Array.isArray(value) ? value : value ? [value] : [];
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([key, text]) => {
        const on = selected.includes(key);
        return (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={() => {
              if (multi) onChange(on ? selected.filter((s) => s !== key) : [...selected, key]);
              else onChange(on ? "" : key);
            }}
            className={`btn-tap rounded-full px-3 py-1.5 text-xs font-extrabold disabled:opacity-60 ${on ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-700"}`}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

function Check({ checked, onChange, disabled, children }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
      <input type="checkbox" className="h-5 w-5" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

function Block({ letter, title, who, canEdit, dirty, saving, onSave, children }: {
  letter: string; title: string; who: string; canEdit: boolean; dirty?: boolean; saving?: boolean; onSave?: () => void; children: React.ReactNode;
}) {
  return (
    <section className="rounded-3xl border-2 border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-widest text-slate-500">{letter} · {title}</p>
          <p className="text-[11px] font-semibold text-slate-400">Lo rellena: {who}{canEdit ? "" : " (tú solo lo ves)"}</p>
        </div>
        {onSave && canEdit && (
          <button
            type="button"
            onClick={onSave}
            disabled={!dirty || saving}
            className="btn-tap shrink-0 rounded-xl bg-slate-900 px-3 py-2 text-xs font-extrabold text-white disabled:opacity-40"
          >
            {saving ? "Guardando…" : dirty ? "Guardar" : "Guardado"}
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

function SignaturePad({ onSave, onCancel }: { onSave: (name: string, dataUrl: string) => Promise<void>; onCancel: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);
  const [name, setName] = useState("");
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
    <div className="space-y-2 rounded-2xl border-2 border-slate-300 bg-slate-50 p-3">
      <input className={input} placeholder="Nombre de quien firma" value={name} onChange={(e) => setName(e.target.value)} />
      <canvas
        ref={canvasRef}
        className="h-40 w-full touch-none rounded-xl border border-slate-300 bg-white"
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
      <p className="text-[11px] font-semibold text-slate-500">Firma con el dedo dentro del recuadro.</p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!hasInk || !name.trim() || busy}
          onClick={async () => {
            setBusy(true);
            try { await onSave(name.trim(), canvasRef.current!.toDataURL("image/png")); } finally { setBusy(false); }
          }}
          className="btn-tap flex-1 rounded-xl bg-slate-900 px-3 py-2 text-sm font-extrabold text-white disabled:opacity-40"
        >
          Guardar firma
        </button>
        <button type="button" onClick={onCancel} className="btn-tap rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-extrabold text-slate-700">Cancelar</button>
      </div>
    </div>
  );
}

export default function OrdenReparacion({ id, ot, role, checklist, budget, photosCount, onBudgetChange, onSaved, onError, onGoTab }: Props) {
  const [saved, setSaved] = useState<SheetData>({});
  const [draft, setDraft] = useState<SheetData>({});
  const [savingSection, setSavingSection] = useState<SheetSection | null>(null);
  const [signatures, setSignatures] = useState<OrdenSignature[]>([]);
  const [signing, setSigning] = useState<"ENTRADA" | "ENTREGA" | null>(null);
  const [extraDesc, setExtraDesc] = useState("");
  const [extraAmount, setExtraAmount] = useState("");
  const [deciding, setDeciding] = useState<{ extraId: string; status: "AUTORIZADO" | "RECHAZADO"; by: string; via: AuthVia } | null>(null);

  useEffect(() => {
    getSheet(id).then((s) => { setSaved(s.data); setDraft(s.data); }).catch((e) => onError(e instanceof Error ? e.message : "No pude cargar la orden."));
    listSignatures(id).then(setSignatures).catch(() => setSignatures([]));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const can = (s: SheetSection) => SECTION_ROLES[s].includes(role);
  const canBudget = role === "Administración" || role === "Oficina" || role === "Jefe de Taller";
  const isAdmin = role === "Administración";

  const str = (k: string) => (typeof draft[k] === "string" ? (draft[k] as string) : "");
  const bool = (k: string) => draft[k] === true;
  const set = (k: string, v: SheetData[string]) => setDraft((d) => ({ ...d, [k]: v }));

  const FIELDS: Record<SheetSection, string[]> = {
    recepcion: ["canal", "canalOtro", "citaPrevia", "urgencia", "datosFiscales", "autorizaNombre", "autorizaTelefono", "autorizaEmail",
      "docFichaTecnica", "docPermisoCirculacion", "docDatosFrio", "docAtp", "horasEquipo", "servicios", "servicioOtro", "sintoma", "horarioEntrega"],
    inspeccion: ["alcance", "queHaceFalta", "derivado", "derivadoNota", "tiempoEstimado", "fechaPrevista"],
    ejecucion: ["trabajoRealizado", "retraso", "retrasoMotivo", "certificadoTacografo"],
    entrega: ["explicado", "garantia", "formaPago", "entregadoPor", "entregadoEn", "proximaRevisionTacografo", "resena"],
  };
  const dirty = (s: SheetSection) => FIELDS[s].some((k) => JSON.stringify(draft[k] ?? null) !== JSON.stringify(saved[k] ?? null));

  async function save(s: SheetSection) {
    setSavingSection(s);
    try {
      const fields = Object.fromEntries(FIELDS[s].filter((k) => k in draft).map((k) => [k, draft[k] ?? null]));
      const res = await saveSheet(id, s, fields);
      setSaved(res.data);
      setDraft((d) => ({ ...d, ...res.data }));
      onSaved();
    } catch (e) {
      onError(e instanceof Error ? e.message : "No pude guardar.");
    } finally {
      setSavingSection(null);
    }
  }

  const total = budget.lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.price) || 0), 0);
  const extrasAuthorized = budget.extras.filter((e) => e.status === "AUTORIZADO").reduce((a, e) => a + (e.amount ?? 0), 0);
  const servicios = Array.isArray(draft.servicios) ? (draft.servicios as string[]) : [];
  const citaPrevia = draft.citaPrevia ?? (ot.appointmentId ? true : null);

  return (
    <div className="mt-3 space-y-3">
      <section className="rounded-3xl border-2 border-amber-200 bg-amber-50 p-4">
        <p className="text-sm font-extrabold text-amber-900">Orden de reparación nº {ot.id}</p>
        <p className="mt-1 text-xs font-semibold text-amber-800">
          Lo que antes iba en papel: qué entra, qué se pidió, qué se autorizó y qué se entregó. Cada cambio queda en el historial con nombre y hora.
        </p>
        <Link href={`/ordenes/${id}/hoja`} className="btn-tap mt-3 inline-block rounded-xl bg-slate-900 px-4 py-2 text-sm font-extrabold text-white">
          Ver hoja para imprimir o PDF
        </Link>
      </section>

      {/* A · Datos de la orden */}
      <Block letter="A" title="Datos de la orden" who={SECTION_WHO.recepcion} canEdit={can("recepcion")} dirty={dirty("recepcion")} saving={savingSection === "recepcion"} onSave={() => void save("recepcion")}>
        <p className="text-sm font-semibold text-slate-700">
          Entrada: {ot.createdAt ? new Date(ot.createdAt).toLocaleString("es-ES") : "—"}
          {ot.appointmentStart ? ` · Cita: ${new Date(ot.appointmentStart).toLocaleString("es-ES")}` : ""}
        </p>
        <div className="space-y-1"><p className={label}>Canal de origen</p>
          <Chips options={CANALES} value={str("canal")} onChange={(v) => set("canal", v as string)} disabled={!can("recepcion")} />
          {str("canal") === "otro" && <input className={input} placeholder="¿Cuál?" value={str("canalOtro")} onChange={(e) => set("canalOtro", e.target.value)} disabled={!can("recepcion")} />}
        </div>
        <Check checked={citaPrevia === true} onChange={(v) => set("citaPrevia", v)} disabled={!can("recepcion")}>Venía con cita previa</Check>
        <div className="space-y-1"><p className={label}>Urgencia</p>
          <Chips options={URGENCIAS} value={str("urgencia")} onChange={(v) => set("urgencia", v as string)} disabled={!can("recepcion")} />
        </div>
      </Block>

      {/* B · Cliente y vehículo */}
      <Block letter="B" title="Cliente y vehículo" who={SECTION_WHO.recepcion} canEdit={can("recepcion")} dirty={dirty("recepcion")} saving={savingSection === "recepcion"} onSave={() => void save("recepcion")}>
        <p className="text-sm font-semibold text-slate-700">
          {ot.clientName || "Sin cliente"} · {ot.clientPhone || "sin teléfono"}{ot.clientEmail ? ` · ${ot.clientEmail}` : ""}
          <br />{ot.plate} · {ot.vehicleModel || "modelo sin poner"} · Km: {checklist.km || "—"}
        </p>
        <button type="button" onClick={() => onGoTab("entrada")} className="text-xs font-extrabold text-sky-700 underline">Cambiar estos datos o los km en «Entrada»</button>
        <div className="space-y-1"><p className={label}>Datos fiscales (si es empresa): NIF, razón social, dirección</p>
          <textarea className={input} rows={2} value={str("datosFiscales")} onChange={(e) => set("datosFiscales", e.target.value)} disabled={!can("recepcion")} />
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <input className={input} placeholder="Persona que autoriza" value={str("autorizaNombre")} onChange={(e) => set("autorizaNombre", e.target.value)} disabled={!can("recepcion")} />
          <input className={input} placeholder="Su teléfono" value={str("autorizaTelefono")} onChange={(e) => set("autorizaTelefono", e.target.value)} disabled={!can("recepcion")} />
          <input className={input} placeholder="Su email" value={str("autorizaEmail")} onChange={(e) => set("autorizaEmail", e.target.value)} disabled={!can("recepcion")} />
        </div>
        <div className="space-y-1"><p className={label}>Documentos entregados</p>
          <div className="grid gap-1 sm:grid-cols-2">
            {DOCUMENTOS.map(([k, t]) => <Check key={k} checked={bool(k)} onChange={(v) => set(k, v)} disabled={!can("recepcion")}>{t}</Check>)}
          </div>
        </div>
        <input className={input} placeholder="Horas del equipo de frío (si aplica)" value={str("horasEquipo")} onChange={(e) => set("horasEquipo", e.target.value)} disabled={!can("recepcion")} />
      </Block>

      {/* C · Motivo de la visita */}
      <Block letter="C" title="Motivo de la visita" who={SECTION_WHO.recepcion} canEdit={can("recepcion")} dirty={dirty("recepcion")} saving={savingSection === "recepcion"} onSave={() => void save("recepcion")}>
        <div className="space-y-1"><p className={label}>Servicio pedido</p>
          <Chips multi options={SERVICIOS} value={servicios} onChange={(v) => set("servicios", v as string[])} disabled={!can("recepcion")} />
          {servicios.includes("otro") && <input className={input} placeholder="¿Qué otro servicio?" value={str("servicioOtro")} onChange={(e) => set("servicioOtro", e.target.value)} disabled={!can("recepcion")} />}
        </div>
        <div className="space-y-1"><p className={label}>Síntoma o petición, con las palabras del cliente</p>
          <textarea className={input} rows={3} value={str("sintoma")} onChange={(e) => set("sintoma", e.target.value)} disabled={!can("recepcion")} />
        </div>
        <input className={input} placeholder="Horario preferido de entrega" value={str("horarioEntrega")} onChange={(e) => set("horarioEntrega", e.target.value)} disabled={!can("recepcion")} />
        <p className="text-sm font-semibold text-slate-700">
          Estado a la entrada: {checklist.damages ? `con daños — ${checklist.damagesText || "sin detalle"}` : "sin daños apuntados"} · Fotos: {photosCount}
        </p>
        <div className="flex gap-3">
          <button type="button" onClick={() => onGoTab("entrada")} className="text-xs font-extrabold text-sky-700 underline">Daños en «Entrada»</button>
          <button type="button" onClick={() => onGoTab("fotos")} className="text-xs font-extrabold text-sky-700 underline">Ver fotos</button>
        </div>
      </Block>

      {/* D · Inspección */}
      <Block letter="D" title="Inspección" who={SECTION_WHO.inspeccion} canEdit={can("inspeccion")} dirty={dirty("inspeccion")} saving={savingSection === "inspeccion"} onSave={() => void save("inspeccion")}>
        <textarea className={input} rows={2} placeholder="Qué se ha comprobado" value={str("alcance")} onChange={(e) => set("alcance", e.target.value)} disabled={!can("inspeccion")} />
        <textarea className={input} rows={2} placeholder="Qué hace falta" value={str("queHaceFalta")} onChange={(e) => set("queHaceFalta", e.target.value)} disabled={!can("inspeccion")} />
        <div className="space-y-1">
          <p className={label}>¿Fuera de lo que hace Malu? (mecánica pesada, diagnosis de marca, neumáticos, AdBlue, DPF/FAP, inyección, turbos, cajas)</p>
          <Chips options={[["no_aplica", "No aplica"], ["derivado", "Se informa al cliente y se deriva"]]} value={str("derivado")} onChange={(v) => set("derivado", v as string)} disabled={!can("inspeccion")} />
          {str("derivado") === "derivado" && <input className={input} placeholder="A dónde o qué se le dijo" value={str("derivadoNota")} onChange={(e) => set("derivadoNota", e.target.value)} disabled={!can("inspeccion")} />}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={input} placeholder="Tiempo estimado (ej. 3 h)" value={str("tiempoEstimado")} onChange={(e) => set("tiempoEstimado", e.target.value)} disabled={!can("inspeccion")} />
          <label className="space-y-1"><span className={label}>Fecha prevista de entrega (orientativa)</span>
            <input type="date" className={input} value={str("fechaPrevista")} onChange={(e) => set("fechaPrevista", e.target.value)} disabled={!can("inspeccion")} />
          </label>
        </div>
      </Block>

      {/* E · Presupuesto y autorización */}
      <Block letter="E" title="Presupuesto y autorización" who="Gerencia y cliente" canEdit={canBudget}>
        <div className="rounded-2xl bg-slate-50 p-3 text-sm font-semibold text-slate-700 space-y-1">
          <p>Presupuesto: <b>{eur(total)}</b> · {budget.lines.length} líneas · Estado: <b>{budget.status}</b></p>
          {budget.status === "APROBADO" && budget.authorizedBy ? (
            <p className="text-emerald-700">Autorizado por {budget.authorizedBy} · {budget.authorizedVia} · {budget.authorizedAt ? new Date(budget.authorizedAt).toLocaleString("es-ES") : ""} (lo apuntó {budget.recordedBy || "—"})</p>
          ) : (
            <p className="text-amber-700">Todavía sin autorización del cliente.</p>
          )}
          <p>
            Aprobación interna de gerencia:{" "}
            {budget.internalApprovedBy
              ? <b className="text-emerald-700">Sí, {budget.internalApprovedBy} · {budget.internalApprovedAt ? new Date(budget.internalApprovedAt).toLocaleString("es-ES") : ""}</b>
              : <b>No</b>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onGoTab("mas")} className="btn-tap rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-extrabold text-slate-800">Abrir presupuesto</button>
          {isAdmin && budget.exists && (
            <button
              type="button"
              onClick={async () => {
                try { onBudgetChange(await setInternalApproval(id, !budget.internalApprovedBy)); onSaved(); }
                catch (e) { onError(e instanceof Error ? e.message : "No pude guardar."); }
              }}
              className="btn-tap rounded-xl bg-slate-900 px-3 py-2 text-xs font-extrabold text-white"
            >
              {budget.internalApprovedBy ? "Quitar aprobación interna" : "Aprobar por dentro (gerencia)"}
            </button>
          )}
        </div>

        <div className="space-y-2">
          <p className={label}>Trabajos adicionales (cada uno necesita su propia autorización)</p>
          {budget.extras.length === 0 && <p className="text-xs font-semibold text-slate-400">Ninguno.</p>}
          {budget.extras.map((e, i) => (
            <div key={e.id} className="rounded-2xl border border-slate-200 p-3 text-sm">
              <p className="font-extrabold text-slate-900">{i + 1}. {e.description} {e.amount !== null ? `· ${eur(e.amount)}` : ""}</p>
              {e.status === "PENDIENTE" ? (
                <p className="text-xs font-semibold text-amber-700">Pendiente de autorizar · lo pidió {e.createdBy || "—"}</p>
              ) : (
                <p className={`text-xs font-semibold ${e.status === "AUTORIZADO" ? "text-emerald-700" : "text-rose-700"}`}>
                  {e.status === "AUTORIZADO" ? "Autorizado" : "Rechazado"} por {e.authorizedBy} · {e.authorizedVia} · {e.authorizedAt ? new Date(e.authorizedAt).toLocaleString("es-ES") : ""}
                </p>
              )}
              {e.status === "PENDIENTE" && canBudget && deciding?.extraId !== e.id && (
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => setDeciding({ extraId: e.id, status: "AUTORIZADO", by: str("autorizaNombre"), via: "Teléfono" })} className="btn-tap rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-extrabold text-white">El cliente lo autoriza</button>
                  <button type="button" onClick={() => setDeciding({ extraId: e.id, status: "RECHAZADO", by: str("autorizaNombre"), via: "Teléfono" })} className="btn-tap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-extrabold text-slate-700">No lo quiere</button>
                </div>
              )}
              {deciding?.extraId === e.id && (
                <div className="mt-2 space-y-2 rounded-xl bg-slate-50 p-2">
                  <input className={input} placeholder="Quién del cliente responde" value={deciding.by} onChange={(ev) => setDeciding({ ...deciding, by: ev.target.value })} />
                  <Chips options={AUTH_VIAS.map((v) => [v, v] as const)} value={deciding.via} onChange={(v) => v && setDeciding({ ...deciding, via: v as AuthVia })} />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          onBudgetChange(await decideExtraWork(id, e.id, { status: deciding.status, authorizedBy: deciding.by, authorizedVia: deciding.via }));
                          setDeciding(null);
                          onSaved();
                        } catch (err) { onError(err instanceof Error ? err.message : "No pude guardar."); }
                      }}
                      className="btn-tap flex-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-extrabold text-white"
                    >
                      Guardar ({deciding.status === "AUTORIZADO" ? "autorizado" : "rechazado"})
                    </button>
                    <button type="button" onClick={() => setDeciding(null)} className="btn-tap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-extrabold text-slate-700">Cancelar</button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {role !== "Inventario" && role !== "Contabilidad" && (
            <div className="grid grid-cols-[1fr_100px_auto] gap-2">
              <input className={input} placeholder="Nuevo trabajo adicional" value={extraDesc} onChange={(e) => setExtraDesc(e.target.value)} />
              <input className={input} placeholder="Importe" inputMode="decimal" value={extraAmount} onChange={(e) => setExtraAmount(e.target.value)} />
              <button
                type="button"
                disabled={!extraDesc.trim()}
                onClick={async () => {
                  try {
                    onBudgetChange(await addExtraWork(id, { description: extraDesc, amount: extraAmount }));
                    setExtraDesc(""); setExtraAmount(""); onSaved();
                  } catch (e) { onError(e instanceof Error ? e.message : "No pude guardar."); }
                }}
                className="btn-tap rounded-xl bg-slate-900 px-3 py-2 text-xs font-extrabold text-white disabled:opacity-40"
              >
                Añadir
              </button>
            </div>
          )}
          {extrasAuthorized > 0 && <p className="text-xs font-extrabold text-slate-700">Total autorizado con adicionales: {eur(total + extrasAuthorized)}</p>}
        </div>
      </Block>

      {/* F · Ejecución */}
      <Block letter="F" title="Ejecución" who={SECTION_WHO.ejecucion} canEdit={can("ejecucion")} dirty={dirty("ejecucion")} saving={savingSection === "ejecucion"} onSave={() => void save("ejecucion")}>
        <p className="text-sm font-semibold text-slate-700">Técnico: {ot.technicianName || "sin asignar"}. El tiempo se apunta con Empezar/Parar y las piezas en «Material».</p>
        <button type="button" onClick={() => onGoTab("material")} className="text-xs font-extrabold text-sky-700 underline">Ver piezas usadas</button>
        <textarea className={input} rows={3} placeholder="Trabajo realizado" value={str("trabajoRealizado")} onChange={(e) => set("trabajoRealizado", e.target.value)} disabled={!can("ejecucion")} />
        <Check checked={bool("retraso")} onChange={(v) => set("retraso", v)} disabled={!can("ejecucion")}>Ha habido retraso</Check>
        {bool("retraso") && <input className={input} placeholder="Motivo del retraso" value={str("retrasoMotivo")} onChange={(e) => set("retrasoMotivo", e.target.value)} disabled={!can("ejecucion")} />}
        {servicios.includes("tacografo") && (
          <input className={input} placeholder="Tacógrafo: documento o certificado emitido (nº)" value={str("certificadoTacografo")} onChange={(e) => set("certificadoTacografo", e.target.value)} disabled={!can("ejecucion")} />
        )}
      </Block>

      {/* G · Entrega y cierre */}
      <Block letter="G" title="Entrega y cierre" who={SECTION_WHO.entrega} canEdit={can("entrega")} dirty={dirty("entrega")} saving={savingSection === "entrega"} onSave={() => void save("entrega")}>
        <Check checked={bool("explicado")} onChange={(v) => set("explicado", v)} disabled={!can("entrega")}>Se ha explicado al cliente la intervención, el pago y la garantía</Check>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={input} placeholder="Garantía aplicable" value={str("garantia")} onChange={(e) => set("garantia", e.target.value)} disabled={!can("entrega")} />
          <input className={input} placeholder="Forma de pago" value={str("formaPago")} onChange={(e) => set("formaPago", e.target.value)} disabled={!can("entrega")} />
          <input className={input} placeholder="Entregado por" value={str("entregadoPor")} onChange={(e) => set("entregadoPor", e.target.value)} disabled={!can("entrega")} />
          <label className="space-y-1"><span className={label}>Fecha y hora de entrega</span>
            <input type="datetime-local" className={input} value={str("entregadoEn")} onChange={(e) => set("entregadoEn", e.target.value)} disabled={!can("entrega")} />
          </label>
          <label className="space-y-1"><span className={label}>Próxima revisión de tacógrafo (se avisa un mes antes)</span>
            <input type="date" className={input} value={str("proximaRevisionTacografo")} onChange={(e) => set("proximaRevisionTacografo", e.target.value)} disabled={!can("entrega")} />
          </label>
        </div>
        <div className="space-y-1"><p className={label}>¿Se pide reseña al cliente?</p>
          <Chips options={RESENA} value={str("resena")} onChange={(v) => set("resena", v as string)} disabled={!can("entrega")} />
        </div>
      </Block>

      {/* Firmas */}
      <section className="rounded-3xl border-2 border-slate-200 bg-white p-4 space-y-3">
        <p className="text-xs font-extrabold uppercase tracking-widest text-slate-500">Firmas del cliente</p>
        {(["ENTRADA", "ENTREGA"] as const).map((moment) => {
          const list = signatures.filter((s) => s.moment === moment);
          return (
            <div key={moment} className="space-y-2">
              <p className="text-sm font-extrabold text-slate-800">{moment === "ENTRADA" ? "Al dejar el vehículo" : "Al recoger el vehículo"}</p>
              {list.map((s) => (
                <div key={s.id} className="flex items-center gap-3 rounded-2xl border border-slate-200 p-2">
                  <img src={s.dataUrl} alt={`Firma de ${s.signerName}`} className="h-14 w-32 rounded border border-slate-100 bg-white object-contain" />
                  <p className="text-xs font-semibold text-slate-600">{s.signerName}<br />{new Date(s.createdAt).toLocaleString("es-ES")}</p>
                </div>
              ))}
              {signing === moment ? (
                <SignaturePad
                  onCancel={() => setSigning(null)}
                  onSave={async (name, dataUrl) => {
                    try { setSignatures(await addSignature(id, { moment, signerName: name, dataUrl })); setSigning(null); onSaved(); }
                    catch (e) { onError(e instanceof Error ? e.message : "No pude guardar la firma."); }
                  }}
                />
              ) : (
                <button type="button" onClick={() => setSigning(moment)} className="btn-tap rounded-xl border-2 border-slate-300 bg-white px-3 py-2 text-sm font-extrabold text-slate-800">
                  {list.length ? "Firmar otra vez" : "Firmar ahora"}
                </button>
              )}
            </div>
          );
        })}
        <p className="text-[11px] font-semibold text-slate-400">Los textos legales de la hoja (datos personales, plazos, custodia) están pendientes de revisión jurídica.</p>
      </section>
    </div>
  );
}
