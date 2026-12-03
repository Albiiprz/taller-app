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
import { Casilla, GARANTIA, HojaOrdenImportada, ImportarOrden } from "./OrdenImportada";
import EnviarHoja from "./EnviarHoja";
import HojaRecepcion from "./HojaRecepcion";
import EstiloPantalla from "./EstiloPantalla";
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
  // Hasta que se termina el trabajo es la hoja de recepción.
  const recepcion = !doc && (summary.step === "citado" || summary.step === "en_taller");
  const hoy = new Date().toLocaleDateString("es-ES");

  return (
    <main className="hoja-screen">
      <div className="hoja-toolbar">
        <div className="hoja-barra">
          <Link href={`/ordenes/${id}`} className="hoja-volver" aria-label="Volver a la orden"><I name="back" className="h-6 w-6" /></Link>
          <div className="hoja-titulo">
            <p>{recepcion ? "Hoja de recepción" : "Hoja para el cliente"}</p>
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

      {doc ? <HojaOrdenImportada d={doc.datos} firmaEntrada={firma("ENTRADA")} firmaEntrega={firma("ENTREGA")} /> : recepcion ? <HojaRecepcion ot={ot} budget={budget} firma={firma("ENTRADA")} /> : (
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

        {firma("ENTREGA")?.elecciones && (() => {
          const e = firma("ENTREGA")!.elecciones!;
          return (
            <section className="hoja-box">
              <p className="hoja-small"><Casilla si={e.piezas === "SI"} /> Sí <Casilla si={e.piezas === "NO"} /> No &nbsp;Deseo recoger las piezas sustituidas de mi vehículo.</p>
              <p className="hoja-small">En el caso de surgir algún imprevisto: <Casilla si={e.imprevisto === "AVISO"} /> Aviso por teléfono <Casilla si={e.imprevisto === "PROCEDER"} /> Proceder</p>
              <p className="hoja-small"><Casilla si={e.autorizo} /> Autorizo al taller a realizar estas operaciones y la prueba de mi vehículo fuera del taller por personal del mismo.</p>
              <style jsx global>{`
                .hoja .oi-check { display: inline-block; width: 10px; height: 10px; border: 1.3px solid #0f2a44; border-radius: 2px; vertical-align: -1px; margin: 0 3px 0 6px; }
                .hoja .oi-check-si { width: 11px; height: 11px; background: #0f2a44; color: #fff; font-size: 9px; line-height: 11px; font-weight: 900; text-align: center; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
              `}</style>
            </section>
          );
        })()}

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

      <EstiloPantalla />
    </main>
  );
}
