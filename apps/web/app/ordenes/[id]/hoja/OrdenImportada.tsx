'use client';

// Hoja «Orden de reparación» hecha con los datos del PDF del programa del taller,
// y el botón para importar ese PDF (leer → revisar → aplicar a la orden, la cita y el presupuesto).

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { I } from "../../../components/ds";
import Paginas, { type Fila } from "./Paginas";
import Sello from "./Sello";
import { eur, type OrdenSignature } from "../../../core/ordenApi";
import { aplicarOrden, leerOrdenPdf, trabajadorDe, type DocumentoOrden, type OrdenImportada } from "../../../core/ordenImportApi";

export const GARANTIA =
  "El periodo de garantía será de tres meses, salvo si se trata de vehículos industriales, en que este periodo será de quince días, considerándose extinguida antes de citados periodos si el vehículo ha recorrido más de dos mil kilómetros. Todo esto se entiende sin perjuicio del hecho de que las piezas incluidas en la reparación tengan un plazo de garantía superior, rigiendo en este caso y para estas piezas el plazo mayor.";

const n = (v: number | undefined | null) => (v === undefined || v === null ? "—" : eur(v));
const fechaLarga = (dmy?: string) => {
  const m = dmy?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return dmy ?? "";
  const d = new Date(Number(m[3].length === 2 ? `20${m[3]}` : m[3]), Number(m[2]) - 1, Number(m[1]));
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
};

export function DatosTaller({ iri }: { iri?: string }) {
  return (
      <div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/hoja/talleres-malu.png" alt="Talleres MALU" className="oi-logo" />
        <p className="oi-tag">Centro Técnico de Tacógrafos y Electricidad en General</p>
        <p className="oi-small">C/ Marconi, 393 · Pol. Ind. Torrehierro · 45600 Talavera de la Reina (Toledo)</p>
        <p className="oi-small">Tel. y fax 925 82 65 18 · Tel. 925 85 10 17 · contacto@talleresmalu.es</p>
        <p className="oi-small">CIF B-45329067 · {iri || "Nº IRI CM TO 17486"}</p>
      </div>
  );
}

export function PieHoja() {
  return (
    <>
      <p className="oi-legal">
        <b>Protección de datos.</b> Talleres MALU, S.L.U. trata sus datos para gestionar la reparación, la facturación y la garantía de su vehículo,
        conforme al Reglamento (UE) 2016/679 y la Ley Orgánica 3/2018. Puede ejercer sus derechos de acceso, rectificación, supresión, oposición,
        limitación y portabilidad escribiendo a contacto@talleresmalu.es.
      </p>

      <footer className="oi-foot">
        <div className="oi-logos">
          {/* eslint-disable @next/next/no-img-element */}
          <img src="/brand/hoja/dtco.png" alt="DTCO+ Expertos en tacógrafos" className="oi-l-dtco" />
          <img src="/brand/hoja/webasto.svg" alt="Webasto" />
          <img src="/brand/hoja/dirna.svg" alt="Dirna" className="oi-l-dirna" />
          <img src="/brand/hoja/osram.svg" alt="OSRAM" />
          <span className="oi-l-vdo"><small>Servicio Oficial<br />Autorizado</small><img src="/brand/hoja/vdo.svg" alt="VDO" /></span>
          {/* eslint-enable @next/next/no-img-element */}
        </div>
        <p>S.O. THERMO KING · Centro Oficial de Tacógrafos · Electricidad V.I. · Aire acondicionado</p>
      </footer>
    </>
  );
}

/** Casilla de la hoja, marcada o en blanco. */
export function Casilla({ si = false }: { si?: boolean }) {
  return <span className={`oi-check${si ? " oi-check-si" : ""}`}>{si ? "✓" : ""}</span>;
}

export function EstiloHoja() {
  return (
      <style jsx global>{`
        .oi { width: 210mm; max-width: 100%; min-height: 297mm; box-sizing: border-box; display: flex; flex-direction: column; margin: 0 auto; background: #fff; color: #0f172a; padding: 12mm 13mm; font-family: Inter, Arial, sans-serif; font-size: 11.5px; line-height: 1.42; box-shadow: 0 1px 3px rgba(15, 42, 68, .12); }
        .oi p { margin: 0; }
        .oi i { font-style: normal; }
        .oi-head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #003172; padding-bottom: 10px; }
        .oi-logo { display: block; height: 58px; width: auto; margin: -4px 0 2px -4px; }
        .oi-tk { display: block; height: 21px; width: auto; margin: 0 0 7px auto; }
        .oi-tag { font-weight: 700; color: #0f2a44; margin: 3px 0 2px !important; }
        .oi-small { font-size: 9.5px; color: #64748b; }
        .oi-ref { text-align: right; }
        .oi-doc { font-size: 17px; font-weight: 900; color: #003172; text-transform: uppercase; letter-spacing: .02em; }
        .oi-num { font-size: 13px; color: #0f2a44; margin: 2px 0 !important; }
        .oi-num b { font-size: 18px; }
        .oi-num span { color: #64748b; font-size: 11px; }
        .oi-badge { display: inline-block; margin-top: 6px !important; border: 1px solid #003172; color: #003172; border-radius: 4px; padding: 2px 6px; font-size: 9px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; }
        .oi-grid2 { display: grid; grid-template-columns: 1.25fr 1fr; gap: 10px; margin-top: 10px; }
        .oi-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 9px 11px; break-inside: avoid; }
        .oi-k { font-size: 9px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: .06em; margin-bottom: 2px !important; }
        .oi-strong { font-weight: 800; color: #0f2a44; }
        .oi-plate { font-size: 20px; font-weight: 900; color: #0f2a44; letter-spacing: .03em; }
        .oi-kv { display: flex; flex-wrap: wrap; gap: 2px 14px; margin-top: 5px; }
        .oi-kv span, .oi-meta span { display: inline-flex; gap: 5px; align-items: baseline; font-weight: 600; color: #0f2a44; }
        .oi-kv span i, .oi-meta span i { font-size: 9px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .04em; }
        .oi-meta { display: flex; gap: 22px; padding: 7px 11px; margin-top: 8px; background: #f1f5f9; border-radius: 8px; }
        .oi-deposito { text-align: center; font-weight: 800; color: #003172; letter-spacing: .05em; text-transform: uppercase; font-size: 10.5px; margin: 10px 0 6px !important; }
        .oi-table { width: 100%; border-collapse: collapse; }
        .oi-table th { font-size: 9px; font-weight: 800; color: #fff; background: #003172; text-transform: uppercase; letter-spacing: .04em; text-align: left; padding: 5px 7px; }
        .oi-table td { border-bottom: 1px solid #e2e8f0; padding: 5px 7px; vertical-align: top; }
        .oi-table .num { text-align: right; white-space: nowrap; }
        .oi-sec td { background: #eef3fb; color: #003172; font-weight: 800; font-size: 10px; text-transform: uppercase; letter-spacing: .05em; padding: 4px 7px; }
        .oi-code { color: #64748b; white-space: nowrap; font-variant-numeric: tabular-nums; }
        .oi-quien { display: block; font-size: 0.85em; color: #0f2a44; font-weight: 600; }
        .oi-quien-movil { display: none; color: #64748b; }
        .oi-bottom { display: grid; grid-template-columns: 1fr 240px; gap: 14px; margin-top: 10px; break-inside: avoid; }
        .oi-cond p { margin-bottom: 5px !important; }
        .oi-check { display: inline-block; width: 10px; height: 10px; border: 1.3px solid #0f2a44; border-radius: 2px; vertical-align: -1px; margin: 0 3px 0 6px; }
        .oi-check-si { width: 11px; height: 11px; background: #0f2a44; color: #fff; font-size: 9px; line-height: 11px; font-weight: 900; text-align: center; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
        .oi-totals p { display: flex; justify-content: space-between; padding: 2px 6px; }
        .oi-total { background: #003172; color: #fff; border-radius: 6px; font-size: 14px; font-weight: 900; padding: 6px 8px !important; margin-top: 3px !important; }
        .oi-garantia svg { flex-shrink: 0; margin-top: 2px; }
        .oi-garantia { display: flex; gap: 10px; align-items: flex-start; border: 1.5px solid #003172; border-radius: 8px; padding: 9px 11px; margin-top: 10px; break-inside: avoid; }
        .oi-signs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 30px; margin-top: auto; padding-top: 18px; break-inside: avoid; }
        .oi-signs3 { grid-template-columns: 1fr 1fr 1fr; gap: 6px 20px; }
        .oi-sello { height: 72px; border-bottom: 1px solid #94a3b8; margin-bottom: 3px; padding-bottom: 10px; display: flex; align-items: flex-end; justify-content: center; }
        .oi-sign-line { height: 72px; border-bottom: 1px solid #94a3b8; margin-bottom: 3px; }
        .oi-sign-img { height: 72px; width: 100%; padding-bottom: 3px; mix-blend-mode: multiply; max-width: 100%; object-fit: contain; border-bottom: 1px solid #94a3b8; margin-bottom: 3px; display: block; }
        .oi-lugar { grid-column: 1 / -1; font-size: 10.5px; color: #334155; }
        .oi-legal { font-size: 8.5px; color: #64748b; margin-top: 10px !important; }
        .oi-foot { border-top: 2px solid #003172; margin-top: 10px; padding-top: 6px; text-align: center; color: #003172; font-size: 9.5px; font-weight: 800; letter-spacing: .03em; }
        .oi-logos { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-bottom: 7px; }
        .oi-logos img { height: 20px; width: auto; display: block; }
        .oi-logos .oi-l-dtco { height: 42px; }
        .oi-logos .oi-l-dirna { height: 19px; }
        .oi-l-vdo { display: flex; align-items: center; gap: 6px; }
        .oi-l-vdo small { font-size: 7px; line-height: 1.1; color: #475569; font-weight: 600; text-align: right; letter-spacing: 0; border-right: 1.5px solid #94a3b8; padding-right: 6px; }
        .oi-l-vdo img { height: 15px; }
        @media (max-width: 640px) {
          .oi:not(.oi-medir) { padding: 16px; width: auto; min-height: 0; }
          .oi:not(.oi-medir) :is(.oi-head, .oi-grid2, .oi-bottom, .oi-signs) { display: block; }
          .oi:not(.oi-medir) .oi-ref { text-align: left; margin-top: 8px; }
          .oi:not(.oi-medir) .oi-tk { margin-left: 0; }
          .oi:not(.oi-medir) .oi-logo { height: 44px; }
          .oi:not(.oi-medir) .oi-logos { flex-wrap: wrap; justify-content: center; }
          .oi:not(.oi-medir) .oi-grid2 .oi-box { margin-bottom: 8px; }
          .oi:not(.oi-medir) .oi-meta { flex-wrap: wrap; gap: 6px 16px; }
          .oi:not(.oi-medir) .oi-table th:nth-child(1), .oi:not(.oi-medir) .oi-table th:nth-child(5), .oi:not(.oi-medir) .oi-table td.oi-code, .oi:not(.oi-medir) .oi-table td:nth-child(5) { display: none; } .oi:not(.oi-medir) .oi-quien-movil { display: inline; }
        }
        @media print {
          .oi { padding: 0 1.5mm; width: auto; max-width: none; min-height: 272mm; box-shadow: none; overflow: visible; }
          .oi-table th, .oi-sec td, .oi-total, .oi-meta { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
  );
}

/** La hoja bonita, lista para imprimir o guardar en PDF (A4). */
export function HojaOrdenImportada({ d, firmaEntrada, firmaEntrega }: { d: OrdenImportada; firmaEntrada?: OrdenSignature; firmaEntrega?: OrdenSignature }) {
  const firmas = [firmaEntrada, firmaEntrega].filter((f): f is OrdenSignature => !!f);
  const marcado = firmaEntrega?.elecciones;
  const secciones = [...new Set(d.lineas.map((l) => l.seccion))];
  const t = d.totales ?? {};
  const filas: Fila[] = secciones.flatMap((s) => [
    { key: s, titulo: s, nodo: <tr className="oi-sec"><td colSpan={6}>{s}</td></tr> },
    ...d.lineas.filter((l) => l.seccion === s).map((l, i) => ({
      key: `${s}-${i}`,
      importe: Number(l.importe) || 0,
      nodo: (
        <tr>
          <td className="oi-code">{l.codigo}{trabajadorDe(l) && <span className="oi-quien">{trabajadorDe(l)}</span>}</td>
          <td>{l.descripcion}{trabajadorDe(l) && <span className="oi-quien-movil"> · {trabajadorDe(l)}</span>}</td>
          <td className="num">{l.unidades.toLocaleString("es-ES", { minimumFractionDigits: 2 })}</td>
          <td className="num">{eur(l.precio)}</td>
          <td className="num">{l.dto ? `${l.dto} %` : "0"}</td>
          <td className="num oi-strong">{eur(l.importe)}</td>
        </tr>
      ),
    })),
  ]);
  return (
    <>
    <Paginas
      columnas={6}
      filas={filas}
      cabecera={<tr><th>Código</th><th>Descripción</th><th className="num">Ud.</th><th className="num">Precio</th><th className="num">Dto.</th><th className="num">Importe</th></tr>}
      arriba={(p) => (<>
      <header className="oi-head">
        <DatosTaller iri={d.iri} />
        <div className="oi-ref">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/hoja/thermo-king.svg" alt="Thermo King" className="oi-tk" />
          <p className="oi-doc">Orden de reparación</p>
          <p className="oi-num">Nº <b>{d.numero || "—"}</b>{d.serie ? <span> · Serie {d.serie}</span> : null}</p>
          <p className="oi-small">Fecha de salida: <b>{d.fecha || "—"}</b>{p.total > 1 && <> · <span className="oi-hoja">Hoja {p.n} de {p.total}</span></>}</p>
          <p className="oi-badge">Servicio Oficial THERMO KING</p>
        </div>
      </header>

      <section className="oi-grid2">
        <div className="oi-box">
          <p className="oi-k">Cliente</p>
          <p className="oi-strong">{d.cliente.nombre || "—"}</p>
          {d.cliente.direccion && <p>{d.cliente.direccion}</p>}
          {(d.cliente.cp || d.cliente.poblacion) && <p>{[d.cliente.cp, d.cliente.poblacion].filter(Boolean).join(" ")}{d.cliente.provincia ? ` (${d.cliente.provincia})` : ""}</p>}
          <div className="oi-kv">
            {d.cliente.nif && <span><i>CIF/DNI</i>{d.cliente.nif}</span>}
            {d.telefono && <span><i>Teléfono</i>{d.telefono}</span>}
            {d.cliente.codigo && <span><i>Código cliente</i>{d.cliente.codigo}</span>}
          </div>
        </div>
        <div className="oi-box">
          <p className="oi-k">Vehículo</p>
          <p className="oi-plate">{d.vehiculo.matricula || "—"}</p>
          <div className="oi-kv">
            {d.vehiculo.marca && <span><i>Marca</i>{d.vehiculo.marca}</span>}
            {d.vehiculo.modelo && <span><i>Modelo</i>{d.vehiculo.modelo}</span>}
            {d.vehiculo.bastidor && <span><i>Bastidor</i>{d.vehiculo.bastidor}</span>}
            {d.vehiculo.km !== undefined && d.vehiculo.km !== null && <span><i>Kilómetros</i>{d.vehiculo.km.toLocaleString("es-ES")}</span>}
          </div>
        </div>
      </section>

      <section className="oi-meta">
        <span><i>Operario</i>{d.operario || "—"}</span>
        {d.formaPago && <span><i>Forma de pago</i>{d.formaPago}</span>}
        {d.referencia && <span><i>Referencia</i>{d.referencia}</span>}
      </section>

      <p className="oi-deposito">Este documento sirve como resguardo de depósito</p>

      </>)}
      fin={(p) => (<>
      <section className="oi-bottom">
        {!p.ultima ? <div /> : <div className="oi-cond">
          <p><Casilla si={marcado?.piezas === "SI"} /> Sí <Casilla si={marcado?.piezas === "NO"} /> No &nbsp;Deseo recoger las piezas sustituidas de mi vehículo.</p>
          <p>En el caso de surgir algún imprevisto: <Casilla si={marcado?.imprevisto === "AVISO"} /> Aviso por teléfono <Casilla si={marcado?.imprevisto === "PROCEDER"} /> Proceder</p>
          <p className="oi-small">Autorizo al taller a realizar estas operaciones y la prueba de mi vehículo fuera del taller por personal del mismo.</p>
        </div>}
        {!p.ultima ? (
          <div className="oi-totals">
            <p><span>Sigue en la hoja {p.n + 1} de {p.total}</span></p>
            <p className="oi-total"><span>Suma y sigue</span><span>{eur(p.suma)}</span></p>
          </div>
        ) : (
        <div className="oi-totals">
          <p><span>Mano de obra</span><span>{n(t.manoObra)}</span></p>
          <p><span>Recambios</span><span>{n(t.recambios)}</span></p>
          {!!t.dto && <p><span>Descuento</span><span>{n(t.dto)}</span></p>}
          {!!t.imprevistos && <p><span>Imprevistos</span><span>{n(t.imprevistos)}</span></p>}
          <p><span>Base imponible</span><span>{n(t.base)}</span></p>
          <p><span>IVA {t.ivaPct ?? 21} %</span><span>{n(t.iva)}</span></p>
          <p className="oi-total"><span>Total orden</span><span>{n(t.total)}</span></p>
        </div>
        )}
      </section>

      {p.ultima && <section className="oi-garantia">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#003172" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12l2 2 4-4" />
        </svg>
        <div>
          <p className="oi-k">Garantía de la reparación</p>
          <p>{GARANTIA}</p>
        </div>
      </section>}

      <section className={`oi-signs${firmas.length > 1 ? " oi-signs3" : ""}`}>
        {firmas.length === 0 && (
          <div>
            <div className="oi-sign-line" />
            <p className="oi-k">Firma y DNI del cliente</p>
          </div>
        )}
        {firmas.map((f) => (
          <div key={f.id}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f.dataUrl} alt="Firma del cliente" className="oi-sign-img" />
            <p className="oi-k">Firma del cliente · {f.moment === "ENTREGA" ? "entrega" : "entrada"}</p>
            <p className="oi-small">{f.signerName} · {new Date(f.createdAt).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}</p>
          </div>
        ))}
        <div>
          {firmas.length > 0 ? <div className="oi-sello"><Sello fecha={firmas.at(-1)!.createdAt} /></div> : <div className="oi-sign-line" />}
          <p className="oi-k">Firma del taller</p>
        </div>
        <p className="oi-lugar">En Talavera de la Reina, a {fechaLarga(d.fecha) || "____ de ______________ de ______"}</p>
      </section>

      <PieHoja />
      </>)}
    />
    <EstiloHoja />
    </>
  );
}

const inputCls = "w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-[15px] text-[#0f2a44] outline-none focus:border-[#0f2a44]";

/** Botón «Importar orden (PDF)»: lee el PDF, deja revisar los datos y los aplica. */
export function ImportarOrden({ id, actual, onDone }: { id: string; actual: DocumentoOrden; onDone: (d: DocumentoOrden) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pdf, setPdf] = useState<string | null>(null);
  const [datos, setDatos] = useState<OrdenImportada | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function elegir(f: File | undefined) {
    if (!f) return;
    setError("");
    setBusy(true);
    try {
      const url = await new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ko(new Error("No se pudo leer el archivo")); r.readAsDataURL(f); });
      const dataUrl = url.replace(/^data:[^;]*;/, "data:application/pdf;");
      setPdf(dataUrl);
      const leidos = await leerOrdenPdf(id, dataUrl);
      setOriginal(leidos.lineas.map((l) => l.catalogo));
      setHoras(Object.fromEntries(leidos.lineas.map((l, i) => [i, l.horas ? String(l.horas).replace(".", ",") : ""])));
      setDatos(leidos);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo leer el PDF");
    } finally {
      setBusy(false);
    }
  }

  async function aplicar() {
    if (!datos) return;
    const numero = (i: number) => (horas[i]?.trim() ? Number(horas[i].trim().replace(",", ".")) : null);
    const mala = datos.lineas.findIndex((l, i) => l.horas !== undefined && numero(i) !== null && !(Number(numero(i)) > 0 && Number(numero(i)) <= 100));
    if (mala >= 0) {
      setError(`El tiempo de «${datos.lineas[mala].descripcion}» no es válido. Ponlo en horas: 1,5 es una hora y media.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const conHoras = { ...datos, lineas: datos.lineas.map((l, i) => (l.horas === undefined ? l : { ...l, horas: numero(i) })) };
      onDone(await aplicarOrden(id, conHoras, pdf));
      setDatos(null);
      setPdf(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron aplicar los datos");
    } finally {
      setBusy(false);
    }
  }

  // Propuesta del inventario al leer el PDF (para poder volver a ella)
  const [original, setOriginal] = useState<Array<OrdenImportada["lineas"][number]["catalogo"]>>([]);
  const [horas, setHoras] = useState<Record<number, string>>({});
  const setCatalogo = (i: number, c: OrdenImportada["lineas"][number]["catalogo"]) =>
    setDatos((cur) => (cur ? { ...cur, lineas: cur.lineas.map((l, k) => (k === i ? { ...l, catalogo: c } : l)) } : cur));

  const set = (path: string, value: string) => setDatos((cur) => {
    if (!cur) return cur;
    const next = structuredClone(cur) as OrdenImportada;
    const [a, b] = path.split(".") as [keyof OrdenImportada, string | undefined];
    if (b) (next[a] as Record<string, unknown>)[b] = b === "km" ? (value === "" ? null : Number(value.replace(/\D/g, ""))) : value;
    else (next as Record<string, unknown>)[a] = value;
    return next;
  });
  const field = (label: string, path: string, value: string | number | null | undefined, wide = false) => (
    <label className={`block ${wide ? "col-span-2" : ""}`}>
      <span className="mb-0.5 block text-[12px] font-bold uppercase tracking-wide text-slate-500">{label}</span>
      <input className={inputCls} value={value ?? ""} onChange={(e) => set(path, e.target.value)} />
    </label>
  );

  return (
    <>
      <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}
        className="hoja-accion" title={actual ? "Volver a importar la orden (PDF)" : "Importar la orden (PDF)"}>
        <I name="upload" className="h-5 w-5" /><span>{busy && !datos ? "Leyendo…" : <>Importar <span className="hoja-largo">orden</span></>}</span>
      </button>
      <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void elegir(f); }} />
      {error && !datos && <p className="hoja-error rounded-lg bg-red-50 px-3 py-2 text-[15px] font-semibold text-red-600">{error}</p>}

      {datos && createPortal(
        <div className="ds ds-fade fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/50 print:hidden sm:items-center" onClick={() => !busy && setDatos(null)}>
          <div className="ds-sheet max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-[21px] font-extrabold text-[#0f2a44]">Revisa los datos de la orden</h3>
              <button type="button" onClick={() => setDatos(null)} className="rounded-lg px-2 py-1 text-[16px] text-slate-500">Cerrar</button>
            </div>
            <p className="mb-4 text-[15px] text-slate-600">Al aplicarlos, la orden, la cita, el cliente, el vehículo y el presupuesto quedarán con estos datos, y la hoja se hará con ellos. Los trabajos y recambios se guardan en el inventario sin repetirse, para usarlos en nuevos presupuestos y citas.</p>

            <p className="mb-1 text-[15px] font-extrabold text-[#0f2a44]">Orden</p>
            <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {field("Nº orden", "numero", datos.numero)}
              {field("Fecha", "fecha", datos.fecha)}
              {field("Operario", "operario", datos.operario)}
              {field("Teléfono", "telefono", datos.telefono)}
            </div>
            <p className="mb-1 text-[15px] font-extrabold text-[#0f2a44]">Cliente</p>
            <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {field("Nombre", "cliente.nombre", datos.cliente.nombre, true)}
              {field("CIF/DNI", "cliente.nif", datos.cliente.nif)}
              {field("Código", "cliente.codigo", datos.cliente.codigo)}
              {field("Dirección", "cliente.direccion", datos.cliente.direccion, true)}
              {field("C.P.", "cliente.cp", datos.cliente.cp)}
              {field("Población", "cliente.poblacion", datos.cliente.poblacion)}
              {field("Provincia", "cliente.provincia", datos.cliente.provincia)}
            </div>
            <p className="mb-1 text-[15px] font-extrabold text-[#0f2a44]">Vehículo</p>
            <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {field("Matrícula", "vehiculo.matricula", datos.vehiculo.matricula)}
              {field("Bastidor", "vehiculo.bastidor", datos.vehiculo.bastidor)}
              {field("Marca", "vehiculo.marca", datos.vehiculo.marca)}
              {field("Modelo", "vehiculo.modelo", datos.vehiculo.modelo)}
              {field("Kilómetros", "vehiculo.km", datos.vehiculo.km)}
            </div>
            <p className="mb-1 text-[15px] font-extrabold text-[#0f2a44]">Trabajos y recambios</p>
            <div className="mb-3 overflow-hidden rounded-lg border border-slate-200">
              {datos.lineas.map((l, i) => (
                <div key={i} className="flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-slate-100 px-3 py-2 text-[14px] last:border-b-0 sm:flex-nowrap">
                  <span className="w-full shrink-0 text-[12px] font-bold uppercase text-slate-500 sm:w-24">{l.seccion}</span>
                  <span className="w-full min-w-0 text-[#0f2a44] sm:w-auto sm:flex-1">
                    {trabajadorDe(l) ? <span className="font-semibold text-slate-600">{trabajadorDe(l)} ({l.codigo}) · </span> : l.codigo ? <span className="text-slate-500">{l.codigo} · </span> : null}{l.descripcion}
                    {l.catalogo && (
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px]">
                        {l.catalogo.id ? (
                          <>
                            <span className="rounded-md bg-green-50 px-1.5 py-0.5 font-semibold text-green-700">Ya está en el inventario: {l.catalogo.nombre}</span>
                            <button type="button" onClick={() => setCatalogo(i, { id: null, nuevo: true })} className="font-semibold text-slate-500 underline">No es el mismo</button>
                          </>
                        ) : (
                          <>
                            <span className="rounded-md bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-700">Se añade al inventario</span>
                            {original[i]?.id && (
                              <button type="button" onClick={() => setCatalogo(i, original[i])} className="font-semibold text-slate-500 underline">Es «{original[i]?.nombre}»</button>
                            )}
                          </>
                        )}
                      </span>
                    )}
                    {l.horas !== undefined && (
                      <label className="mt-1.5 flex items-center gap-1.5 text-[13px] text-slate-600">
                        Tiempo de mano de obra
                        <input className="w-16 rounded-md border border-slate-300 px-1.5 py-0.5 text-right tabular-nums text-[#0f2a44]" inputMode="decimal"
                          value={horas[i] ?? ""} placeholder="—" onChange={(e) => setHoras((h) => ({ ...h, [i]: e.target.value }))} />
                        horas
                      </label>
                    )}
                  </span>
                  <span className="shrink-0 tabular-nums text-slate-600">{l.unidades} × {eur(l.precio)}</span>
                  <b className="ml-auto w-20 shrink-0 text-right tabular-nums text-[#0f2a44] sm:ml-0">{eur(l.importe)}</b>
                </div>
              ))}
              {datos.lineas.length === 0 && <p className="px-3 py-2 text-[14px] text-slate-500">No se han encontrado líneas.</p>}
            </div>
            <p className="mb-4 text-right text-[15px] text-slate-600">Base {eur(datos.totales.base ?? 0)} · IVA {eur(datos.totales.iva ?? 0)} · <b className="text-[18px] text-[#0f2a44]">Total {eur(datos.totales.total ?? 0)}</b></p>
            {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-[15px] font-semibold text-red-600">{error}</p>}
            <button type="button" onClick={() => void aplicar()} disabled={busy}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0f2a44] text-[17px] font-bold text-white disabled:opacity-50">
              <I name="check" className="h-5 w-5" /> {busy ? "Aplicando…" : "Aplicar a la orden y hacer la hoja"}
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
