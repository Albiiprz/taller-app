'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { getWorkOrderById } from "../../../core/ordersApi";
import { getBudget, getSummary, listSignatures, type OrdenBudget, type OrdenSignature, type OrdenSummary } from "../../../core/ordenApi";
import type { OtItem } from "../../../core/workflow";

function d(value?: string | null) {
  return value ? new Date(value).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "";
}
function eur(n: number) {
  return `${n.toFixed(2).replace(".", ",")} €`;
}

export default function HojaOrdenPage() {
  const params = useParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const [ot, setOt] = useState<OtItem | null>(null);
  const [budget, setBudget] = useState<OrdenBudget | null>(null);
  const [summary, setSummary] = useState<OrdenSummary | null>(null);
  const [signatures, setSignatures] = useState<OrdenSignature[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      getWorkOrderById(id).then(setOt),
      getBudget(id).then(setBudget),
      getSummary(id).then(setSummary),
      listSignatures(id).then(setSignatures),
    ]).catch((e) => setError(e instanceof Error ? e.message : "No pude cargar la orden."));
  }, [id]);

  if (error) return <main className="p-6 text-sm font-semibold text-rose-700">{error}</main>;
  if (!ot || !budget || !summary) return <main className="p-6 text-sm font-semibold text-slate-500">Cargando orden…</main>;

  const extras = budget.extras.filter((e) => e.status !== "PENDIENTE");
  const firma = (m: "ENTRADA" | "ENTREGA") => signatures.filter((x) => x.moment === m).at(-1);

  return (
    <main className="hoja-screen">
      <div className="hoja-toolbar">
        <Link href={`/ordenes/${id}`} className="btn-tap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-extrabold text-slate-800">Volver</Link>
        <button onClick={() => window.print()} className="btn-tap rounded-xl bg-slate-900 px-4 py-2 text-sm font-extrabold text-white">Imprimir o guardar PDF</button>
      </div>

      <article className="hoja">
        <header className="hoja-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/talleres-malu-logo-blanco.png" alt="Talleres MALU" className="hoja-logo" />
          <div>
            <p className="hoja-title">Orden de reparación nº {ot.id}</p>
            <p className="hoja-small">Polígono Ind. Torrehierro, C/ Marconi 393B, 45600 Talavera de la Reina (Toledo)</p>
            <p className="hoja-small">+34 925 826 518 · contacto@talleresmalu.es · NIF B45329067</p>
          </div>
        </header>

        <section className="hoja-sec hoja-grid">
          <p><b>Cliente:</b> {ot.clientName || ""}</p>
          <p><b>Teléfono:</b> {ot.clientPhone || ""}</p>
          <p><b>Matrícula:</b> {ot.plate}</p>
          <p><b>Vehículo:</b> {ot.vehicleModel || ""}</p>
          <p><b>Entrada:</b> {d(firma("ENTRADA")?.createdAt ?? ot.appointmentStart ?? ot.createdAt)}</p>
          <p><b>Técnico:</b> {ot.technicianName || ""}</p>
          <p className="hoja-full"><b>Trabajo pedido:</b> {ot.appointmentWorkType || ot.title}</p>
        </section>

        <section className="hoja-sec">
          <h2>Presupuesto</h2>
          <table className="hoja-table">
            <thead><tr><th>Concepto</th><th>Cant.</th><th>Precio</th><th>Importe</th></tr></thead>
            <tbody>
              {budget.lines.map((l) => (
                <tr key={l.id}><td>{l.concept}</td><td>{l.qty}</td><td>{eur(l.price)}</td><td>{eur(l.qty * l.price)}</td></tr>
              ))}
              {extras.map((e) => (
                <tr key={`x${e.id}`}>
                  <td>{e.description} <i>(adicional: {e.status === "AUTORIZADO" ? "aceptado" : "no aceptado"} por {e.authorizedBy}, {e.authorizedVia}, {d(e.authorizedAt)})</i></td>
                  <td>{e.qty}</td><td></td><td>{e.status === "AUTORIZADO" && e.amount !== null ? eur(e.amount) : "—"}</td>
                </tr>
              ))}
              <tr><td colSpan={3}><b>Total (sin IVA)</b></td><td><b>{eur(budget.totalWithExtras)}</b></td></tr>
            </tbody>
          </table>
          {budget.lines.length === 0 && <p className="hoja-small">Sin presupuesto cerrado a la entrada: el cliente autoriza el diagnóstico y se le comunica el presupuesto antes de reparar.</p>}
        </section>

        <section className="hoja-sec">
          <h2>Garantía</h2>
          <p>{summary.garantia}</p>
        </section>

        <section className="hoja-sec hoja-legal">
          <p><b>PENDIENTE DE VALIDACIÓN JURÍDICA.</b> Protección de datos del cliente; plazos orientativos; vehículos no recogidos y custodia.</p>
        </section>

        <section className="hoja-signs">
          {(["ENTRADA", "ENTREGA"] as const).map((m) => {
            const f = firma(m);
            return (
              <div key={m}>
                <p className="hoja-k">{m === "ENTRADA" ? "Al dejar el vehículo" : "Al recogerlo"}</p>
                <p className="hoja-small">{f?.acceptedText ?? (m === "ENTRADA" ? "Acepto el presupuesto y dejo el vehículo en el taller." : "Recojo el vehículo.")}</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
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
        .hoja { max-width: 210mm; margin: 0 auto; background: #fff; color: #0f172a; padding: 12mm; font-family: Arial, sans-serif; font-size: 12px; }
        .hoja-head { display: flex; gap: 14px; align-items: center; border-bottom: 3px solid #0b2a4a; padding-bottom: 10px; margin-bottom: 12px; }
        .hoja-logo { width: 100px; height: 50px; object-fit: contain; filter: brightness(0); }
        .hoja-title { font-size: 18px; font-weight: 900; color: #0b2a4a; margin: 0 0 2px; }
        .hoja-small { font-size: 10px; color: #475569; margin: 2px 0; }
        .hoja-sec { border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px 10px; margin-bottom: 8px; break-inside: avoid; }
        .hoja-sec h2 { font-size: 12px; font-weight: 900; text-transform: uppercase; color: #0b2a4a; margin: 0 0 6px; }
        .hoja-sec p { margin: 2px 0; }
        .hoja-grid { display: grid; grid-template-columns: 1fr 1fr; column-gap: 16px; }
        .hoja-full { grid-column: 1 / -1; }
        .hoja-k { font-weight: 700; color: #334155; margin: 0; }
        .hoja-table { width: 100%; border-collapse: collapse; }
        .hoja-table th, .hoja-table td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
        .hoja-table th { background: #eef2ff; font-size: 10px; text-transform: uppercase; }
        .hoja-legal p { font-size: 10px; color: #475569; }
        .hoja-signs { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 12px; break-inside: avoid; }
        .hoja-sign-box { height: 60px; border-bottom: 1px solid #334155; }
        .hoja-sign-img { height: 60px; max-width: 100%; object-fit: contain; }
        @media print {
          .hoja-screen { background: #fff; padding: 0; }
          .hoja-toolbar, nav { display: none !important; }
          .hoja { padding: 0; max-width: none; }
          @page { size: A4; margin: 10mm; }
        }
      `}</style>
    </main>
  );
}
