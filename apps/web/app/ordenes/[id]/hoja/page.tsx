'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  getWorkOrderAudit,
  getWorkOrderById,
  getWorkOrderChecklist,
  getWorkOrderTime,
  type WorkOrderAuditEvent,
  type WorkOrderChecklist,
  type WorkOrderTime,
} from "../../../core/ordersApi";
import { getBudget, getSheet, listSignatures, type OrdenBudget, type OrdenSignature, type SheetData } from "../../../core/ordenApi";
import type { OtItem } from "../../../core/workflow";
import { CANALES, DOCUMENTOS, RESENA, SERVICIOS, URGENCIAS } from "../OrdenReparacion";

function pick(options: ReadonlyArray<readonly [string, string]>, value: unknown) {
  return options.find(([k]) => k === value)?.[1] ?? "";
}
function d(value?: string | null) {
  return value ? new Date(value).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "";
}
function day(value?: string | null) {
  return value ? new Date(`${value}T12:00:00`).toLocaleDateString("es-ES") : "";
}
function eur(n: number) {
  return `${n.toFixed(2).replace(".", ",")} €`;
}
function hours(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return `${h} h ${String(m).padStart(2, "0")} min`;
}

function Row({ k, v }: { k: string; v?: React.ReactNode }) {
  return (
    <div className="hoja-row">
      <span className="hoja-k">{k}</span>
      <span className="hoja-v">{v || <span className="hoja-blank">&nbsp;</span>}</span>
    </div>
  );
}

export default function HojaOrdenPage() {
  const params = useParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const [ot, setOt] = useState<OtItem | null>(null);
  const [sheet, setSheet] = useState<SheetData>({});
  const [budget, setBudget] = useState<OrdenBudget | null>(null);
  const [checklist, setChecklist] = useState<WorkOrderChecklist | null>(null);
  const [time, setTime] = useState<WorkOrderTime | null>(null);
  const [audit, setAudit] = useState<WorkOrderAuditEvent[]>([]);
  const [signatures, setSignatures] = useState<OrdenSignature[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      getWorkOrderById(id).then(setOt),
      getSheet(id).then((s) => setSheet(s.data)),
      getBudget(id).then(setBudget),
      getWorkOrderChecklist(id).then(setChecklist).catch(() => null),
      getWorkOrderTime(id).then(setTime).catch(() => null),
      getWorkOrderAudit(id).then(setAudit).catch(() => null),
      listSignatures(id).then(setSignatures),
    ]).catch((e) => setError(e instanceof Error ? e.message : "No pude cargar la orden."));
  }, [id]);

  if (error) return <main className="p-6 text-sm font-semibold text-rose-700">{error}</main>;
  if (!ot || !budget) return <main className="p-6 text-sm font-semibold text-slate-500">Cargando orden…</main>;

  const s = (k: string) => (typeof sheet[k] === "string" ? (sheet[k] as string) : "");
  const yes = (k: string) => sheet[k] === true;
  const servicios = Array.isArray(sheet.servicios) ? (sheet.servicios as string[]) : [];
  const total = budget.lines.reduce((a, l) => a + l.qty * l.price, 0);
  const materials = audit.filter((e) => e.type === "material");
  const firma = (m: "ENTRADA" | "ENTREGA") => signatures.filter((x) => x.moment === m).at(-1);
  const citaPrevia = sheet.citaPrevia ?? (ot.appointmentId ? true : null);

  return (
    <main className="hoja-screen">
      <div className="hoja-toolbar">
        <Link href={`/ordenes/${id}`} className="btn-tap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-extrabold text-slate-800">Volver</Link>
        <button onClick={() => window.print()} className="btn-tap rounded-xl bg-slate-900 px-4 py-2 text-sm font-extrabold text-white">Imprimir o guardar PDF</button>
      </div>

      <article className="hoja">
        <header className="hoja-head">
          <img src="/brand/talleres-malu-logo-blanco.png" alt="Talleres MALU" className="hoja-logo" />
          <div>
            <p className="hoja-title">Orden de reparación nº {ot.id}</p>
            <p className="hoja-small">Polígono Ind. Torrehierro, C/ Marconi 393B, 45600 Talavera de la Reina (Toledo)</p>
            <p className="hoja-small">+34 925 826 518 · contacto@talleresmalu.es · NIF B45329067</p>
          </div>
        </header>

        <section className="hoja-sec">
          <h2>A. Datos de la orden</h2>
          <div className="hoja-grid">
            <Row k="Nº de orden" v={ot.id} />
            <Row k="Entrada" v={d(ot.createdAt)} />
            <Row k="Canal de origen" v={s("canal") === "otro" ? s("canalOtro") || "Otro" : pick(CANALES, s("canal"))} />
            <Row k="Cita previa" v={citaPrevia === true ? "Sí" : citaPrevia === false ? "No" : ""} />
            <Row k="Urgencia" v={pick(URGENCIAS, s("urgencia")) || ot.prio} />
          </div>
        </section>

        <section className="hoja-sec">
          <h2>B. Cliente y vehículo</h2>
          <div className="hoja-grid">
            <Row k="Cliente / empresa" v={ot.clientName} />
            <Row k="Datos fiscales" v={s("datosFiscales")} />
            <Row k="Persona que autoriza" v={s("autorizaNombre")} />
            <Row k="Teléfono / email" v={[s("autorizaTelefono") || ot.clientPhone, s("autorizaEmail") || ot.clientEmail].filter(Boolean).join(" · ")} />
            <Row k="Matrícula" v={ot.plate} />
            <Row k="Marca y modelo" v={ot.vehicleModel} />
            <Row k="Km / horas de equipo" v={[checklist?.km ? `${checklist.km} km` : "", s("horasEquipo") ? `${s("horasEquipo")} h equipo` : ""].filter(Boolean).join(" · ")} />
            <Row k="Documentos entregados" v={DOCUMENTOS.filter(([k]) => yes(k)).map(([, t]) => t).join(", ")} />
          </div>
        </section>

        <section className="hoja-sec">
          <h2>C. Motivo de la visita</h2>
          <div className="hoja-grid">
            <Row k="Servicio pedido" v={servicios.map((x) => (x === "otro" ? s("servicioOtro") || "Otro" : pick(SERVICIOS, x))).join(", ") || ot.appointmentWorkType || ot.title} />
            <Row k="Horario preferido de entrega" v={s("horarioEntrega")} />
          </div>
          <Row k="Síntoma (palabras del cliente)" v={s("sintoma")} />
          <Row k="Estado visible a la entrada" v={checklist ? (checklist.damages ? `Con daños: ${checklist.damagesText}` : "Sin daños apuntados") : ""} />
        </section>

        <section className="hoja-sec">
          <h2>D. Inspección</h2>
          <Row k="Comprobado" v={s("alcance")} />
          <Row k="Qué hace falta" v={s("queHaceFalta")} />
          <div className="hoja-grid">
            <Row k="Fuera de lo que hace Malu" v={s("derivado") === "derivado" ? `Se deriva: ${s("derivadoNota")}` : s("derivado") === "no_aplica" ? "No aplica" : ""} />
            <Row k="Tiempo estimado" v={s("tiempoEstimado")} />
            <Row k="Fecha prevista (orientativa)" v={day(s("fechaPrevista"))} />
          </div>
        </section>

        <section className="hoja-sec">
          <h2>E. Presupuesto y autorización</h2>
          {budget.lines.length > 0 ? (
            <table className="hoja-table">
              <thead><tr><th>Trabajo o pieza</th><th>Cant.</th><th>Precio</th><th>Importe</th></tr></thead>
              <tbody>
                {budget.lines.map((l) => (
                  <tr key={l.id}><td>{l.concept}</td><td>{l.qty}</td><td>{eur(l.price)}</td><td>{eur(l.qty * l.price)}</td></tr>
                ))}
                <tr><td colSpan={3}><b>Importe estimado (sin IVA)</b></td><td><b>{eur(total)}</b></td></tr>
              </tbody>
            </table>
          ) : <Row k="Trabajos y piezas" v="" />}
          <div className="hoja-grid">
            <Row k="Autorizado por" v={budget.status === "APROBADO" ? budget.authorizedBy : ""} />
            <Row k="Fecha, hora y vía" v={budget.status === "APROBADO" ? `${d(budget.authorizedAt)} · ${budget.authorizedVia}` : ""} />
            <Row k="Aprobación interna de gerencia" v={budget.internalApprovedBy ? `Sí · ${budget.internalApprovedBy} · ${d(budget.internalApprovedAt)}` : "No"} />
          </div>
          <p className="hoja-sub">Trabajos adicionales (cada uno con su autorización)</p>
          {budget.extras.length === 0 ? <p className="hoja-small">Ninguno.</p> : (
            <table className="hoja-table">
              <thead><tr><th>Trabajo</th><th>Importe</th><th>Respuesta del cliente</th><th>Fecha y vía</th></tr></thead>
              <tbody>
                {budget.extras.map((e) => (
                  <tr key={e.id}>
                    <td>{e.description}</td>
                    <td>{e.amount !== null ? eur(e.amount) : ""}</td>
                    <td>{e.status === "PENDIENTE" ? "Pendiente" : `${e.status === "AUTORIZADO" ? "Autoriza" : "Rechaza"}: ${e.authorizedBy}`}</td>
                    <td>{e.authorizedAt ? `${d(e.authorizedAt)} · ${e.authorizedVia}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="hoja-sec">
          <h2>F. Ejecución</h2>
          <div className="hoja-grid">
            <Row k="Técnico" v={ot.technicianName} />
            <Row k="Tiempo trabajado" v={time ? hours(time.totalSeconds) : ""} />
            <Row k="Inicio / fin" v={time?.sessions?.length ? `${d([...time.sessions].map((x) => x.startedAt).sort()[0])} → ${d([...time.sessions].map((x) => x.endedAt ?? "").sort().at(-1) || null)}` : ""} />
            <Row k="Retrasos" v={yes("retraso") ? `Sí: ${s("retrasoMotivo")}` : sheet.retraso === false ? "Ninguno" : ""} />
          </div>
          <Row k="Trabajo realizado" v={s("trabajoRealizado")} />
          <Row k="Piezas usadas" v={materials.map((m) => m.message).join(" · ")} />
          {servicios.includes("tacografo") && <Row k="Tacógrafo: documento/certificado" v={s("certificadoTacografo")} />}
        </section>

        <section className="hoja-sec">
          <h2>G. Entrega y cierre</h2>
          <div className="hoja-grid">
            <Row k="Explicado al cliente (trabajo, pago, garantía)" v={yes("explicado") ? "Sí" : ""} />
            <Row k="Garantía" v={s("garantia")} />
            <Row k="Forma de pago" v={s("formaPago")} />
            <Row k="Entregado por / cuándo" v={[s("entregadoPor"), s("entregadoEn") ? d(s("entregadoEn")) : ""].filter(Boolean).join(" · ")} />
            <Row k="Próxima revisión de tacógrafo" v={day(s("proximaRevisionTacografo"))} />
            <Row k="Se pide reseña" v={pick(RESENA, s("resena"))} />
          </div>
        </section>

        <section className="hoja-sec hoja-legal">
          <h2>Condiciones</h2>
          <p><b>PENDIENTE DE VALIDACIÓN JURÍDICA.</b> Protección de datos del cliente (finalidad, base legal y derechos).</p>
          <p><b>PENDIENTE DE VALIDACIÓN JURÍDICA.</b> Los plazos de entrega son orientativos, no garantizados.</p>
          <p><b>PENDIENTE DE VALIDACIÓN JURÍDICA.</b> Vehículos no recogidos y custodia.</p>
        </section>

        <section className="hoja-signs">
          {(["ENTRADA", "ENTREGA"] as const).map((m) => {
            const f = firma(m);
            return (
              <div key={m}>
                <p className="hoja-k">{m === "ENTRADA" ? "Firma del cliente al dejar el vehículo" : "Firma del cliente al recoger el vehículo"}</p>
                {f ? <img src={f.dataUrl} alt="Firma" className="hoja-sign-img" /> : <div className="hoja-sign-box" />}
                <p className="hoja-small">{f ? `${f.signerName} · ${d(f.createdAt)}` : "Nombre y fecha:"}</p>
              </div>
            );
          })}
        </section>
      </article>

      <style jsx global>{`
        .hoja-screen { min-height: 100vh; background: #e2e8f0; padding: 16px; }
        .hoja-toolbar { max-width: 210mm; margin: 0 auto 12px; display: flex; justify-content: space-between; gap: 8px; }
        .hoja { max-width: 210mm; margin: 0 auto; background: #fff; color: #0f172a; padding: 12mm; font-family: Arial, sans-serif; font-size: 11px; }
        .hoja-head { display: flex; gap: 14px; align-items: center; border-bottom: 3px solid #0b2a4a; padding-bottom: 10px; margin-bottom: 10px; }
        .hoja-logo { width: 100px; height: 50px; object-fit: contain; filter: brightness(0); }
        .hoja-title { font-size: 18px; font-weight: 900; color: #0b2a4a; margin: 0 0 2px; }
        .hoja-small { font-size: 9.5px; color: #475569; margin: 1px 0; }
        .hoja-sec { border: 1px solid #cbd5e1; border-radius: 4px; padding: 6px 8px; margin-bottom: 6px; break-inside: avoid; }
        .hoja-sec h2 { font-size: 11px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.04em; color: #0b2a4a; margin: 0 0 4px; }
        .hoja-grid { display: grid; grid-template-columns: 1fr 1fr; column-gap: 14px; }
        .hoja-row { display: flex; gap: 6px; padding: 2px 0; border-bottom: 1px dotted #e2e8f0; }
        .hoja-k { font-weight: 700; color: #334155; min-width: 34%; }
        .hoja-v { flex: 1; white-space: pre-wrap; }
        .hoja-blank { display: inline-block; width: 100%; border-bottom: 1px solid #94a3b8; }
        .hoja-sub { font-weight: 700; margin: 6px 0 2px; }
        .hoja-table { width: 100%; border-collapse: collapse; margin: 2px 0 4px; }
        .hoja-table th, .hoja-table td { border: 1px solid #cbd5e1; padding: 3px 5px; text-align: left; }
        .hoja-table th { background: #eef2ff; font-size: 9.5px; text-transform: uppercase; }
        .hoja-legal p { margin: 2px 0; font-size: 9.5px; color: #475569; }
        .hoja-signs { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 10px; break-inside: avoid; }
        .hoja-sign-box { height: 60px; border-bottom: 1px solid #334155; }
        .hoja-sign-img { height: 60px; max-width: 100%; object-fit: contain; }
        @media print {
          .hoja-screen { background: #fff; padding: 0; }
          .hoja-toolbar, .mobile-nav, nav { display: none !important; }
          .hoja { padding: 0; max-width: none; }
          @page { size: A4; margin: 10mm; }
        }
      `}</style>
    </main>
  );
}
