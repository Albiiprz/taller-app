'use client';

// Hoja de recepción: lo que se lleva el cliente al dejar el vehículo, antes de reparar. Cuando se termina, pasa a ser la de reparación.

import { cleanClientName, hasNoPlate } from "../../../core/ordersApi";
import { conIva, eur, IVA_PCT, type OrdenBudget, type OrdenSignature } from "../../../core/ordenApi";
import type { OtItem } from "../../../core/workflow";
import { DatosTaller, EstiloHoja, PieHoja } from "./OrdenImportada";
import Sello from "./Sello";

const diaHora = (v: string) => new Date(v).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });

export default function HojaRecepcion({ ot, budget, firma }: { ot: OtItem; budget: OrdenBudget; firma?: OrdenSignature }) {
  const entrada = firma?.createdAt ?? ot.appointmentStart ?? ot.createdAt;
  const v = conIva(budget.total);
  return (
    <article className="oi">
      <header className="oi-head">
        <DatosTaller />
        <div className="oi-ref">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/hoja/thermo-king.svg" alt="Thermo King" className="oi-tk" />
          <p className="oi-doc">Hoja de recepción</p>
          <p className="oi-num">Nº <b>{ot.id}</b></p>
          <p className="oi-small">{firma ? "Entrada" : ot.appointmentStart ? "Cita" : "Fecha"}: <b>{entrada ? diaHora(entrada) : "—"}</b></p>
          <p className="oi-badge">Servicio Oficial THERMO KING</p>
        </div>
      </header>

      <section className="oi-grid2">
        <div className="oi-box">
          <p className="oi-k">Cliente</p>
          <p className="oi-strong">{cleanClientName(ot.clientName) || "—"}</p>
          {ot.clientPhone && <div className="oi-kv"><span><i>Teléfono</i>{ot.clientPhone}</span></div>}
        </div>
        <div className="oi-box">
          <p className="oi-k">Vehículo</p>
          <p className="oi-plate">{hasNoPlate(ot.plate) ? "—" : ot.plate}</p>
          {ot.vehicleModel && <div className="oi-kv"><span><i>Modelo</i>{ot.vehicleModel}</span></div>}
        </div>
      </section>

      <section className="oi-meta">
        <span><i>Trabajo que se pide</i>{ot.appointmentWorkType || ot.title || "—"}</span>
      </section>

      <p className="oi-deposito">Este documento sirve como resguardo de depósito</p>

      {budget.lines.length > 0 ? (
        <table className="oi-table rec-tabla">
          <thead><tr><th>Presupuesto</th><th className="num">Ud.</th><th className="num">Precio</th><th className="num">Importe</th></tr></thead>
          <tbody>
            {budget.lines.map((l) => (
              <tr key={l.id}><td>{l.concept}</td><td className="num">{l.qty.toLocaleString("es-ES", { minimumFractionDigits: 2 })}</td><td className="num">{eur(l.price)}</td><td className="num oi-strong">{eur(l.qty * l.price)}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="oi-box rec-caja">
          <p className="oi-k">Presupuesto</p>
          <p>Sin presupuesto a la entrada: el cliente autoriza el diagnóstico y se le comunica el presupuesto antes de reparar.</p>
        </div>
      )}

      {!firma && (
        <div className="oi-box rec-caja">
          <p className="oi-k">Observaciones al recibirlo</p>
          <div className="rec-linea" /><div className="rec-linea" /><div className="rec-linea" />
        </div>
      )}

      <section className="oi-bottom">
        <div className="oi-cond">
          <p><span className="oi-check" /> Sí <span className="oi-check" /> No &nbsp;Deseo recoger las piezas sustituidas de mi vehículo.</p>
          <p>En el caso de surgir algún imprevisto: <span className="oi-check" /> Aviso por teléfono <span className="oi-check" /> Proceder</p>
          <p className="oi-small">Autorizo al taller a realizar estas operaciones y la prueba de mi vehículo fuera del taller por personal del mismo.</p>
        </div>
        {budget.lines.length > 0 && (
          <div className="oi-totals">
            <p><span>Base imponible</span><span>{eur(v.base)}</span></p>
            <p><span>IVA {IVA_PCT} %</span><span>{eur(v.iva)}</span></p>
            <p className="oi-total"><span>Total</span><span>{eur(v.total)}</span></p>
          </div>
        )}
      </section>

      <section className="oi-signs rec-firmas">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {firma ? <img src={firma.dataUrl} alt="Firma del cliente" className="oi-sign-img" /> : <div className="oi-sign-line" />}
          <p className="oi-k">{firma ? "Firma del cliente · entrada" : "Firma y DNI del cliente"}</p>
          {firma && <p className="oi-small">{firma.signerName} · {diaHora(firma.createdAt)}</p>}
          {firma?.acceptedText && <p className="oi-small">{firma.acceptedText}</p>}
        </div>
        <div>
          {firma ? <div className="oi-sello"><Sello fecha={firma.createdAt} /></div> : <div className="oi-sign-line" />}
          <p className="oi-k">Firma del taller</p>
        </div>
      </section>

      <PieHoja />
      <EstiloHoja />
      <style jsx global>{`
        .rec-caja { margin-top: 10px; }
        .rec-linea { height: 24px; border-bottom: 1px solid #cbd5e1; }
        .hoja-screen .rec-tabla { margin-top: 10px; }
        @media (max-width: 640px) { .rec-tabla.oi-table th:nth-child(1), .rec-tabla.oi-table td:nth-child(1) { display: table-cell; } .rec-firmas > div + div { margin-top: 34px; } }
      `}</style>
    </article>
  );
}
