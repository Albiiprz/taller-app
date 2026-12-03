'use client';

// Hoja de PRESUPUESTO para el cliente, antes de hacer el trabajo: número, validez, envío y su respuesta.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "../../../components/useSession";
import FirmarEnOtraPantalla from "../../../components/FirmarEnOtraPantalla";
import SignaturePad from "../../../components/SignaturePad";
import { Button, I, inputCls, Sheet } from "../../../components/ds";
import { conIva, eur, getBudget, IVA_PCT, type AuthVia, type OrdenBudget } from "../../../core/ordenApi";
import { decirFirma } from "../../../core/pantallaCliente";
import { crearHojaPresupuesto, decidirPresupuesto, getHojaPresupuesto, textoAcepto, type HojaPresupuesto } from "../../../core/presupuestoApi";
import EnviarHoja from "../hoja/EnviarHoja";
import EstiloPantalla from "../hoja/EstiloPantalla";
import { DatosTaller, EstiloHoja, PieHoja } from "../hoja/OrdenImportada";
import Sello from "../hoja/Sello";

const dia = (v: string | null) => (v ? new Date(v.length === 10 ? `${v}T12:00:00` : v).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid" }) : "—");
const diaHora = (v: string | null) => (v ? new Date(v).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" }) : "");
const LEJOS: AuthVia[] = ["WhatsApp", "Teléfono", "Email"];

export default function HojaPresupuestoPage() {
  const params = useParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const { activeUser } = useSession();
  const [hoja, setHoja] = useState<HojaPresupuesto | null>(null);
  const [budget, setBudget] = useState<OrdenBudget | null>(null);
  const [error, setError] = useState("");
  const [ventana, setVentana] = useState<"" | "si" | "no">("");
  const [via, setVia] = useState<AuthVia>("Firma");
  const [nombre, setNombre] = useState("");
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);
  const [aviso, setAviso] = useState("");

  const cargar = useCallback(async () => {
    try {
      const [h, b] = await Promise.all([getHojaPresupuesto(id), getBudget(id)]);
      setBudget(b);
      // La primera vez se le da número; si no tiene conceptos, todavía no.
      setHoja(!h.numero && !h.cerrado && b.lines.length > 0 ? await crearHojaPresupuesto(id) : h);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se ha podido abrir el presupuesto.");
    }
  }, [id]);
  useEffect(() => { void Promise.resolve().then(cargar); }, [cargar]);

  const cerrar = useCallback(() => {
    decirFirma({ tipo: "quitar", id });
    setVentana("");
    setAviso("");
  }, [id]);

  if (error) return <main className="p-6"><p className="text-[17px] font-semibold text-red-600">{error}</p><Link className="mt-3 inline-block underline" href={`/ordenes/${id}`}>Volver a la orden</Link></main>;
  if (!hoja || !budget) return <main className="p-6 text-[17px] text-slate-500">Cargando el presupuesto…</main>;
  // Con el trabajo empezado u orden importada: se ve y se imprime, pero ya no se ofrece ni se acepta.
  const soloVer = !!hoja.cerrado;
  // Si no se aceptó antes de empezar, no vale como presupuesto: es una copia de la orden y lo dice.
  const copia = soloVer && !(hoja.numero && hoja.estado === "ACEPTADO");
  if (budget.lines.length === 0 || (!hoja.numero && !copia)) {
    return (
      <main className="mx-auto max-w-xl p-6 text-[#0f2a44]">
        <h1 className="text-[26px] font-extrabold">Presupuesto</h1>
        <p className="mt-2 text-[18px] text-slate-600">Añade antes los conceptos del presupuesto en la orden.</p>
        <Link href={`/ordenes/${id}`} className="mt-5 inline-block rounded-xl border border-slate-400 px-5 py-3 text-[17px] font-bold">Volver a la orden</Link>
      </main>
    );
  }

  if (copia && hoja.hecho && hoja.importeOrden !== null) {
    return (
      <main className="mx-auto max-w-xl p-6 text-[#0f2a44]">
        <h1 className="text-[26px] font-extrabold">Presupuesto</h1>
        <p className="mt-2 text-[18px] text-slate-600">Los importes no coinciden con la orden importada ({eur(hoja.importeOrden)} sin IVA): revísala antes.</p>
        <Link href={`/ordenes/${id}`} className="mt-5 inline-block rounded-xl border border-slate-400 px-5 py-3 text-[17px] font-bold">Volver a la orden</Link>
      </main>
    );
  }

  const base = budget.lines.reduce((a, l) => a + l.qty * l.price, 0);
  const t = conIva(base);
  const { cliente, vehiculo } = hoja;

  async function hacer(f: () => Promise<HojaPresupuesto>) {
    setBusy(true);
    setAviso("");
    try {
      const h = await f();
      const b = await getBudget(id);
      setHoja(h);
      setBudget(b);
      cerrar();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se ha podido guardar.");
    } finally {
      setBusy(false);
    }
  }
  const abrir = (v: "si" | "no") => { setVentana(v); setVia(v === "si" ? "Firma" : "WhatsApp"); setNombre(cliente.nombre); setMotivo(""); setAviso(""); };
  const vias = (lista: AuthVia[]) => (
    <div className="mb-4 flex flex-wrap gap-2">
      {lista.map((v) => <button key={v} type="button" onClick={() => setVia(v)} className={`rounded-lg border px-4 py-2 text-[16px] ${via === v ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-300 text-slate-700"}`}>{v}</button>)}
    </div>
  );

  return (
    <main className="hoja-screen">
      <div className="hoja-toolbar">
        <div className="hoja-barra">
          <Link href={`/ordenes/${id}`} className="hoja-volver" aria-label="Volver a la orden"><I name="back" className="h-6 w-6" /></Link>
          <div className="hoja-titulo">
            <p>Presupuesto {copia ? `· orden ${hoja.orden}` : hoja.numero}</p>
            <span>{[vehiculo.matricula, cliente.nombre].filter(Boolean).join(" · ")}</span>
          </div>
          {activeUser && (
            <div className="hoja-acciones hoja-acciones3">
              {!soloVer && hoja.estado !== "NO_ACEPTADO" && !hoja.caducado && <EnviarHoja id={id} tipo="PRESUPUESTO" />}
              <button type="button" onClick={() => window.print()} className="hoja-accion hoja-accion-ok" title="Imprimir o guardar en PDF">
                <I name="download" className="h-5 w-5" /><span>Imprimir <span className="hoja-largo">o PDF</span></span>
              </button>
            </div>
          )}
        </div>
        <div className="pre-estado">
          {hoja.estado === "ACEPTADO" ? (
            <p className="pre-ok">✓ Aceptado{hoja.decididoPor ? ` por ${hoja.decididoPor}` : ""}{hoja.decididoVia ? ` (${hoja.decididoVia})` : ""} · {diaHora(hoja.decididoEl)}. Sigue como orden.</p>
          ) : soloVer ? (
            <p>{hoja.cerrado} Solo se puede ver e imprimir.</p>
          ) : hoja.estado === "NO_ACEPTADO" ? (
            <>
              <p className="pre-no">No aceptado ({hoja.decididoVia}) · {diaHora(hoja.decididoEl)}{hoja.motivo ? ` · ${hoja.motivo}` : ""}</p>
              {hoja.cita && <Link href={`/citas/${hoja.cita}?volver=/ordenes/${id}/presupuesto`} className="pre-enlace">Ver la cita</Link>}
              <button type="button" disabled={busy} onClick={() => void hacer(() => crearHojaPresupuesto(id))} className="hoja-accion">Ofrecerlo otra vez</button>
            </>
          ) : hoja.caducado ? (
            <>
              <p className="pre-no">Caducado desde el {dia(hoja.valido)}</p>
              <button type="button" disabled={busy} onClick={() => void hacer(() => crearHojaPresupuesto(id))} className="hoja-accion">Renovar con fecha de hoy</button>
            </>
          ) : (
            <>
              <p>¿Qué dice el cliente?</p>
              <button type="button" className="hoja-accion hoja-accion-wa" onClick={() => abrir("si")}>Lo acepta</button>
              <button type="button" className="hoja-accion" onClick={() => abrir("no")}>No lo acepta</button>
            </>
          )}
          {aviso && !ventana && <p className="pre-no">{aviso}</p>}
        </div>
      </div>

      <article className="oi">
        <header className="oi-head">
          <DatosTaller />
          <div className="oi-ref">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/hoja/thermo-king.svg" alt="Thermo King" className="oi-tk" />
            <p className="oi-doc">Presupuesto</p>
            <p className="oi-num">{copia ? <>Orden <b>{hoja.orden}</b></> : <>Nº <b>{hoja.numero}</b></>}</p>
            <p className="oi-small">Fecha: <b>{dia(copia ? new Date().toISOString() : hoja.fecha)}</b></p>
            {!copia && <p className="oi-small">Válido hasta: <b>{dia(hoja.valido)}</b></p>}
            <p className="oi-badge">Servicio Oficial THERMO KING</p>
          </div>
        </header>

        {copia && (
          <p className="pre-copia">{hoja.importeOrden === null ? "Corresponde a" : "Relacionado con"} la orden de reparación nº {hoja.orden}{hoja.hecho ? ", con el trabajo ya realizado" : ""}{hoja.importeOrden === null ? "" : `, que suma ${eur(hoja.importeOrden)} sin IVA`}. No sustituye a la orden ni a la factura.</p>
        )}

        <section className="oi-grid2">
          <div className="oi-box">
            <p className="oi-k">Cliente</p>
            <p className="oi-strong">{cliente.nombre || "—"}</p>
            {cliente.direccion && <p>{cliente.direccion}</p>}
            {cliente.poblacion.trim() && <p>{cliente.poblacion}</p>}
            <div className="oi-kv">
              {cliente.nif && <span><i>CIF/DNI</i>{cliente.nif}</span>}
              {cliente.telefono && <span><i>Teléfono</i>{cliente.telefono}</span>}
            </div>
          </div>
          <div className="oi-box">
            <p className="oi-k">Vehículo</p>
            <p className="oi-plate">{vehiculo.matricula || "—"}</p>
            <div className="oi-kv">
              {vehiculo.modelo && <span><i>Modelo</i>{vehiculo.modelo}</span>}
              {vehiculo.bastidor && <span><i>Bastidor</i>{vehiculo.bastidor}</span>}
            </div>
          </div>
        </section>

        <section className="oi-meta">
          <span><i>Trabajo</i>{hoja.trabajo || "—"}</span>
          <span><i>Entrega prevista</i>{hoja.entrega ? dia(hoja.entrega) : "A convenir"}</span>
        </section>

        <table className="oi-table pre-tabla">
          <thead><tr><th>Concepto</th><th className="num">Ud.</th><th className="num">Precio</th><th className="num">Importe</th></tr></thead>
          <tbody>
            {budget.lines.map((l) => (
              <tr key={l.id}><td>{l.concept}</td><td className="num">{l.qty.toLocaleString("es-ES", { minimumFractionDigits: 2 })}</td><td className="num">{eur(l.price)}</td><td className="num oi-strong">{eur(l.qty * l.price)}</td></tr>
            ))}
          </tbody>
        </table>

        <section className="oi-bottom">
          <div className="oi-cond">
            <p><span className="oi-check" /> Sí <span className="oi-check" /> No &nbsp;Deseo recoger las piezas sustituidas de mi vehículo.</p>
            {!copia && <p className="oi-small">Este presupuesto no es una orden de reparación ni una factura: el trabajo no se hace hasta que el cliente lo acepta. Si aparece algo más durante la reparación, se avisa al cliente antes de hacerlo.</p>}
          </div>
          <div className="oi-totals">
            <p><span>Base imponible</span><span>{eur(t.base)}</span></p>
            <p><span>IVA {IVA_PCT} %</span><span>{eur(t.iva)}</span></p>
            <p className="oi-total"><span>Total</span><span>{eur(t.total)}</span></p>
          </div>
        </section>

        <section className="oi-signs">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {hoja.firma ? <img src={hoja.firma} alt="Firma del cliente" className="oi-sign-img" /> : !copia && <div className="oi-sign-line" />}
            {!copia && <p className="oi-k">Acepto el presupuesto · firma y DNI del cliente</p>}
            {hoja.estado === "ACEPTADO" && <p className="oi-small">Aceptado{hoja.decididoPor ? ` por ${hoja.decididoPor}` : ""}{hoja.decididoVia ? ` (${hoja.decididoVia})` : ""} · {diaHora(hoja.decididoEl)}</p>}
          </div>
          <div>
            <div className="oi-sello">{copia ? <Sello fecha={new Date().toISOString()} /> : hoja.fecha && <Sello fecha={hoja.fecha} />}</div>
            <p className="oi-k">Firma del taller</p>
          </div>
        </section>

        <PieHoja />
        <EstiloHoja />
      </article>

      <Sheet open={ventana === "si"} title="El cliente lo acepta" onClose={cerrar}>
        <p className="mb-2 text-[16px] font-semibold text-slate-700">¿Cómo lo ha aceptado?</p>
        {vias(["Firma", ...LEJOS])}
        {via === "Firma" ? (
          <>
            <FirmarEnOtraPantalla id={id} momento="PRESUPUESTO" onFirmado={() => { setVentana(""); void cargar(); }} />
            <SignaturePad orden={id} text={textoAcepto(vehiculo.matricula, eur(t.total))} defaultName={cliente.nombre} onSave={(n, firma) => hacer(() => decidirPresupuesto(id, { acepta: true, via: "Firma", nombre: n, firma, total: t.base }))} />
          </>
        ) : (
          <>
            <label className="mb-1 block text-[16px] font-semibold text-slate-700" htmlFor="pre-nombre">Quién lo acepta</label>
            <input id="pre-nombre" className={inputCls} value={nombre} onChange={(e) => setNombre(e.target.value)} />
            <Button full size="lg" className="mt-4" disabled={busy || !nombre.trim()} onClick={() => void hacer(() => decidirPresupuesto(id, { acepta: true, via, nombre, total: t.base }))}>Apuntar que lo acepta</Button>
          </>
        )}
        {aviso && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[15px] font-semibold text-red-600">{aviso}</p>}
      </Sheet>
      <Sheet open={ventana === "no"} title="El cliente no lo acepta" onClose={cerrar}>
        <p className="mb-2 text-[16px] font-semibold text-slate-700">¿Cómo lo ha dicho?</p>
        {vias(LEJOS)}
        <label className="mb-1 block text-[16px] font-semibold text-slate-700" htmlFor="pre-motivo">Motivo (opcional)</label>
        <input id="pre-motivo" className={inputCls} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <Button full size="lg" className="mt-4" disabled={busy} onClick={() => void hacer(() => decidirPresupuesto(id, { acepta: false, via, motivo }))}>Guardar como no aceptado</Button>
        {aviso && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[15px] font-semibold text-red-600">{aviso}</p>}
      </Sheet>

      <EstiloPantalla />
      <style jsx global>{`
        .pre-estado { max-width: 1180px; margin: 0 auto; padding: 0 0 10px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; font-size: 15px; font-weight: 600; }
        .pre-estado p { margin: 0; }
        .pre-ok { color: #15803d; }
        .pre-no { color: #b91c1c; }
        .pre-copia { margin: 10px 0; padding: 6px 10px; border: 1.5px solid #0f2a44; border-radius: 6px; font-size: 12px; font-weight: 700; color: #0f2a44; }
        .pre-enlace { text-decoration: underline; }
        .hoja-screen .pre-tabla { margin-top: 12px; }
        @media (max-width: 900px) { .pre-estado p { flex: 1 1 100%; } .pre-estado .hoja-accion { flex: 1; } .hoja-acciones3 { grid-template-columns: repeat(3, 1fr); } .pre-estado .hoja-accion { height: 44px; padding: 0 16px; font-size: 15px !important; } }
        @media (max-width: 640px) { .pre-tabla.oi-table th:nth-child(1), .pre-tabla.oi-table td:nth-child(1) { display: table-cell; } }
      `}</style>
    </main>
  );
}
