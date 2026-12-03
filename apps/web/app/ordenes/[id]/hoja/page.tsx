'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { cleanClientName, getWorkOrderById, hasNoPlate } from "../../../core/ordersApi";
import { conIva, eur, getBudget, getSummary, IVA_PCT, listSignatures, type OrdenBudget, type OrdenSignature, type OrdenSummary } from "../../../core/ordenApi";
import type { OtItem } from "../../../core/workflow";
import { I } from "../../../components/ds";
import { useSession } from "../../../components/useSession";
import { getOrdenImportada, type DocumentoOrden } from "../../../core/ordenImportApi";
import { GARANTIA, HojaOrdenImportada, ImportarOrden } from "./OrdenImportada";
import EnviarHoja from "./EnviarHoja";
import Sello from "./Sello";

const OFICINA = ["Administración", "Oficina", "Jefe de Taller", "Contabilidad"];

function d(value?: string | null) {
  return value ? new Date(value).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "";
}

export default function HojaOrdenPage() {
  const params = useParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const [ot, setOt] = useState<OtItem | null>(null);
  const [budget, setBudget] = useState<OrdenBudget | null>(null);
  const [summary, setSummary] = useState<OrdenSummary | null>(null);
  const [signatures, setSignatures] = useState<OrdenSignature[]>([]);
  const [doc, setDoc] = useState<DocumentoOrden | undefined>(undefined);
  const [error, setError] = useState("");
  const { activeUser } = useSession();
  const esOficina = (activeUser?.roles ?? []).some((r) => OFICINA.includes(r));

  useEffect(() => {
    Promise.all([
      getWorkOrderById(id).then(setOt),
      getBudget(id).then(setBudget),
      getSummary(id).then(setSummary),
      listSignatures(id).then(setSignatures),
      getOrdenImportada(id).then(setDoc, () => setDoc(null)),
    ]).catch((e) => setError(e instanceof Error ? e.message : "No pude cargar la orden."));
  }, [id]);

  async function recargar(nuevo: DocumentoOrden) {
    setDoc(nuevo);
    const [o, b] = await Promise.all([getWorkOrderById(id), getBudget(id)]);
    setOt(o);
    setBudget(b);
  }

  if (error) return <main className="p-6 text-[17px] font-semibold text-red-600">{error}</main>;
  if (!ot || !budget || !summary || doc === undefined) return <main className="p-6 text-[17px] text-slate-500">Cargando la hoja…</main>;

  const aceptados = budget.extras.filter((e) => e.status === "AUTORIZADO");
  const rechazados = budget.extras.filter((e) => e.status === "RECHAZADO");
  const extrasTotal = aceptados.reduce((sum, e) => sum + (e.amount ?? 0), 0);
  const firma = (m: "ENTRADA" | "ENTREGA") => signatures.filter((x) => x.moment === m).at(-1);
  const vat = conIva(budget.totalWithExtras);
  const hoy = new Date().toLocaleDateString("es-ES");

  return (
    <main className="hoja-screen">
      <div className="hoja-toolbar">
        <div className="hoja-barra">
          <Link href={`/ordenes/${id}`} className="hoja-volver" aria-label="Volver a la orden"><I name="back" className="h-6 w-6" /></Link>
          <div className="hoja-titulo">
            <p>Hoja para el cliente</p>
            <span>{[`Orden ${doc?.datos.numero || ot.id}`, hasNoPlate(ot.plate) ? "" : ot.plate, cleanClientName(ot.clientName) ?? ""].filter(Boolean).join(" · ")}</span>
          </div>
          <div className={`hoja-acciones${esOficina ? "" : " hoja-acciones1"}`}>
            {esOficina && <ImportarOrden id={id} actual={doc} onDone={(n) => void recargar(n)} />}
            {esOficina && <EnviarHoja id={id} />}
            <button type="button" onClick={() => window.print()} className="hoja-accion hoja-accion-ok" title="Imprimir o guardar en PDF">
              <I name="download" className="h-5 w-5" /><span>Imprimir <span className="hoja-largo">o PDF</span></span>
            </button>
          </div>
        </div>
      </div>

      {doc ? <HojaOrdenImportada d={doc.datos} firmaEntrada={firma("ENTRADA")} firmaEntrega={firma("ENTREGA")} /> : (
      <article className="hoja">
        <header className="hoja-head">
          <div>
            <p className="hoja-brand">Talleres <b>MALU</b></p>
            <p className="hoja-small">Polígono Ind. Torrehierro, C/ Marconi 393B, 45600 Talavera de la Reina (Toledo)</p>
            <p className="hoja-small">+34 925 826 518 · contacto@talleresmalu.es · NIF B45329067</p>
          </div>
          <div className="hoja-ref">
            <p>Orden nº <b>{ot.id}</b></p>
            <p>Fecha: {hoy}</p>
          </div>
        </header>

        <h1 className="hoja-title">Hoja de reparación</h1>

        <section className="hoja-box hoja-grid">
          <div><p className="hoja-k">Cliente</p><p>{ot.clientName || "—"}</p></div>
          <div><p className="hoja-k">Matrícula</p><p className="hoja-strong">{ot.plate}</p></div>
          <div><p className="hoja-k">Teléfono</p><p>{ot.clientPhone || "—"}</p></div>
          <div><p className="hoja-k">Vehículo</p><p>{ot.vehicleModel || "—"}</p></div>
          <div><p className="hoja-k">Entrada</p><p>{d(firma("ENTRADA")?.createdAt ?? ot.appointmentStart ?? ot.createdAt) || "—"}</p></div>
          <div><p className="hoja-k">Técnico</p><p>{ot.technicianName || "—"}</p></div>
          <div className="hoja-full"><p className="hoja-k">Trabajo</p><p>{ot.appointmentWorkType || ot.title}</p></div>
        </section>

        <section className="hoja-box">
          <h2>Presupuesto</h2>
          <table className="hoja-table">
            <thead><tr><th>Concepto</th><th className="num">Cant.</th><th className="num">Precio</th><th className="num">Importe</th></tr></thead>
            <tbody>
              {budget.lines.map((l) => (
                <tr key={l.id}><td>{l.concept}</td><td className="num">{l.qty}</td><td className="num">{eur(l.price)}</td><td className="num">{eur(l.qty * l.price)}</td></tr>
              ))}
              {aceptados.map((e) => (
                <tr key={`x${e.id}`}>
                  <td>{e.description} <span className="hoja-note">(extra aceptado por {e.authorizedBy}, {e.authorizedVia}, {d(e.authorizedAt)})</span></td>
                  <td className="num">{e.qty}</td><td></td><td className="num">{e.amount !== null ? eur(e.amount) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {budget.lines.length === 0 && <p className="hoja-small">Sin presupuesto cerrado a la entrada: el cliente autoriza el diagnóstico y se le comunica el presupuesto antes de reparar.</p>}
          {rechazados.length > 0 && (
            <p className="hoja-small">No aceptados por el cliente: {rechazados.map((e) => `${e.description} (${e.authorizedBy}, ${e.authorizedVia})`).join("; ")}.</p>
          )}
          <div className="hoja-totals">
            <p><span>Presupuesto inicial</span><span>{eur(budget.total)}</span></p>
            <p><span>Extras aceptados</span><span>{eur(extrasTotal)}</span></p>
            <p><span>Base imponible</span><span>{eur(vat.base)}</span></p>
            <p><span>IVA {IVA_PCT} %</span><span>{eur(vat.iva)}</span></p>
            <p className="hoja-total"><span>Total con IVA</span><span>{eur(vat.total)}</span></p>
          </div>
        </section>

        <section className="hoja-signs">
          {(["ENTRADA", "ENTREGA"] as const).map((m) => {
            const f = firma(m);
            return (
              <div key={m} className="hoja-box">
                <p className="hoja-k">{m === "ENTRADA" ? "Firma de entrada" : "Firma de entrega"}</p>
                <p className="hoja-small">{f?.acceptedText ?? (m === "ENTRADA" ? "Acepto el presupuesto y dejo el vehículo en el taller." : "Recojo el vehículo.")}</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {f ? <img src={f.dataUrl} alt="Firma" className="hoja-sign-img" /> : <div className="hoja-sign-box" />}
                <p className="hoja-small">{f ? `${f.signerName} · ${d(f.createdAt)}` : "Nombre y fecha:"}</p>
              </div>
            );
          })}
          {signatures.length > 0 && (
            <div className="hoja-box hoja-full">
              <p className="hoja-k">Firma del taller</p>
              <div className="hoja-sello"><Sello fecha={signatures.at(-1)!.createdAt} /></div>
            </div>
          )}
        </section>

        <section className="hoja-garantia">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#16a34a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12l2 2 4-4" />
          </svg>
          <div>
            <p className="hoja-k">Garantía</p>
            <p>{GARANTIA}</p>
          </div>
        </section>
      </article>
      )}

      <style jsx global>{`
        .hoja-screen { min-height: 100vh; background: #f1f5f9; padding: 0 0 24px !important; }
        .hoja-screen > article { max-width: min(210mm, calc(100% - 32px)); }
        .hoja-toolbar { position: sticky; top: 0; z-index: 20; margin: 0 0 18px; padding: env(safe-area-inset-top) 16px 0; background: #fff; border-bottom: 1px solid #e2e8f0; box-shadow: 0 1px 8px rgba(15, 42, 68, .05); font-family: Inter, Arial, sans-serif; color: #0f2a44; }
        .hoja-barra { max-width: 1180px; min-height: 68px; margin: 0 auto; display: flex; align-items: center; gap: 12px; }
        .hoja-volver { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 42px; height: 42px; border-radius: 12px; transition: background .15s; }
        .hoja-volver:hover { background: #f1f5f9; }
        .hoja-titulo { min-width: 0; flex: 1; }
        .hoja-titulo p { margin: 0; font-size: 18px; font-weight: 800; letter-spacing: -.01em; line-height: 1.2; }
        .hoja-titulo span { display: block; font-size: 14px; color: #64748b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .hoja-acciones { flex: none; display: flex; align-items: center; gap: 8px; }
        .hoja-accion { display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 44px; padding: 0 15px; border-radius: 12px; background: #f1f5f9; font-size: 15px; font-weight: 700; white-space: nowrap; transition: background .15s, transform .1s; }
        .hoja-accion:hover { background: #e2e8f0; }
        .hoja-accion:active { transform: scale(.97); }
        .hoja-accion:disabled { opacity: .5; }
        .hoja-accion-wa { background: #e7f8ee; color: #0b6b34; }
        .hoja-accion-wa:hover { background: #d3f2e0; }
        .hoja-accion-ok { background: #003172; color: #fff; margin-left: 6px; }
        .hoja-accion-ok:hover { background: #0a418e; }
        .hoja-hecha { display: inline-flex; width: 18px; height: 18px; border-radius: 50%; background: #16a34a; color: #fff; align-items: center; justify-content: center; font-size: 11px; line-height: 1; }
        .hoja-error { position: absolute; right: 16px; top: 100%; margin-top: 8px !important; max-width: min(460px, calc(100vw - 32px)); box-shadow: 0 4px 14px rgba(15, 42, 68, .12); }
        @media (max-width: 900px) {
          .hoja-barra { flex-wrap: wrap; gap: 6px 8px; padding: 8px 0 10px; }
          .hoja-titulo { flex: 1 1 calc(100% - 60px); }
          .hoja-acciones { flex: 1 1 100%; display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
          .hoja-acciones1 { grid-template-columns: 1fr; }
          .hoja-accion { flex-direction: column; gap: 2px; height: 56px; min-width: 0; padding: 0 2px; font-size: 12.5px !important; position: relative; }
          .hoja-accion-ok { margin-left: 0; }
          .hoja-hecha { position: absolute; top: 5px; right: 8px; }
          .hoja-largo { display: none; }
        }
        .hoja { max-width: 210mm; margin: 0 auto; background: #fff; color: #0f172a; padding: 14mm; font-family: Inter, Arial, sans-serif; font-size: 12px; line-height: 1.45; box-shadow: 0 1px 3px rgba(15, 42, 68, .12); }
        .hoja-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; }
        .hoja-brand { font-size: 22px; color: #0f2a44; margin: 0 0 4px; letter-spacing: -0.01em; }
        .hoja-brand b { font-weight: 800; }
        .hoja-ref { text-align: right; font-size: 11px; color: #475569; white-space: nowrap; }
        .hoja-ref p { margin: 0; }
        .hoja-title { font-size: 22px; font-weight: 800; color: #0f2a44; margin: 16px 0 10px; letter-spacing: -0.01em; }
        .hoja-small { font-size: 10px; color: #64748b; margin: 2px 0; }
        .hoja-note { font-size: 10px; color: #64748b; }
        .hoja-k { font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .04em; margin: 0 0 1px; }
        .hoja-strong { font-weight: 800; color: #0f2a44; }
        .hoja-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; break-inside: avoid; }
        .hoja-box h2 { font-size: 13px; font-weight: 800; color: #0f2a44; margin: 0 0 6px; }
        .hoja-box p { margin: 0; }
        .hoja-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 16px; }
        .hoja-full { grid-column: 1 / -1; }
        .hoja-table { width: 100%; border-collapse: collapse; }
        .hoja-table th { font-size: 10px; font-weight: 600; color: #64748b; text-align: left; border-bottom: 1px solid #cbd5e1; padding: 4px 6px; }
        .hoja-table td { border-bottom: 1px solid #e2e8f0; padding: 5px 6px; vertical-align: top; }
        .hoja-table .num { text-align: right; white-space: nowrap; }
        .hoja-totals { margin: 8px 0 0 auto; max-width: 260px; }
        .hoja-totals p { display: flex; justify-content: space-between; padding: 3px 6px; }
        .hoja-total { background: #f0fdf4; border-radius: 6px; font-size: 14px; font-weight: 800; color: #0f2a44; padding: 6px !important; margin-top: 2px !important; }
        .hoja-signs { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; break-inside: avoid; }
        .hoja-sello { display: flex; align-items: center; justify-content: center; padding: 6px 0 4px; }
        .hoja-sign-box { height: 60px; border-bottom: 1px solid #94a3b8; margin: 6px 0; }
        .hoja-sign-img { height: 60px; max-width: 100%; object-fit: contain; margin: 4px 0; }
        .hoja-garantia { display: flex; gap: 10px; align-items: flex-start; margin: 6px 0 10px; break-inside: avoid; }
        .hoja-garantia p { margin: 0; }
        @media (max-width: 640px) {
          .hoja-screen > article { max-width: calc(100% - 24px); }
          .hoja-toolbar { margin-bottom: 14px; padding-left: 12px; padding-right: 12px; }
          .hoja { padding: 16px; }
          .hoja-head { flex-direction: column; }
          .hoja-ref { text-align: left; }
          .hoja-signs { grid-template-columns: 1fr; }
        }
        @media print {
          .hoja-screen { background: #fff; padding: 0 !important; }
          .hoja-screen > article { max-width: none; }
          .hoja-toolbar, nav, [aria-label="Activar avisos"] { display: none !important; }
          .hoja { padding: 0 1.5mm; max-width: none; box-shadow: none; }
          .hoja-total { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          @page { size: A4; margin: 12mm; }
        }
      `}</style>
    </main>
  );
}
