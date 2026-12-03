'use client';

// La orden, para que el cliente la revise antes de firmar la entrega: lo mismo que sale en su hoja.

import { useEffect, useRef, useState } from "react";
import { conIva, eur, getBudget, IVA_PCT } from "../core/ordenApi";
import { getOrdenImportada } from "../core/ordenImportApi";
import { getWorkOrderById } from "../core/ordersApi";

type Linea = { seccion: string; texto: string; uds: number; dto: number; importe: number | null };
type Orden = { numero: string; trabajo: string; lineas: Linea[]; totales: [string, number][]; total: number };

const num = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");

async function cargar(id: string): Promise<Orden> {
  const [ot, budget, doc] = await Promise.all([getWorkOrderById(id), getBudget(id), getOrdenImportada(id)]);
  const trabajo = ot.appointmentWorkType || ot.title;
  if (doc) {
    const { datos } = doc;
    const t = datos.totales;
    const totales: [string, number][] = [];
    if (t.dto) totales.push(["Descuento", t.dto]);
    if (t.imprevistos) totales.push(["Imprevistos", t.imprevistos]);
    if (t.base !== undefined) totales.push(["Base", t.base]);
    if (t.iva !== undefined) totales.push([`IVA ${t.ivaPct ?? IVA_PCT} %`, t.iva]);
    return {
      numero: datos.numero || ot.id,
      trabajo,
      lineas: datos.lineas.map((l) => ({ seccion: l.seccion, texto: l.descripcion, uds: l.unidades, dto: l.dto, importe: l.importe })),
      totales,
      total: t.total ?? conIva(datos.lineas.reduce((a, l) => a + l.importe, 0)).total,
    };
  }
  const extras = budget.extras.filter((e) => e.status === "AUTORIZADO");
  const v = conIva(budget.totalWithExtras);
  return {
    numero: ot.id,
    trabajo,
    lineas: [
      ...budget.lines.map((l) => ({ seccion: "", texto: l.concept, uds: l.qty, dto: 0, importe: l.qty * l.price })),
      ...extras.map((e) => ({ seccion: "Trabajos extra aceptados", texto: e.description, uds: e.qty, dto: 0, importe: e.amount })),
    ],
    totales: [["Base", v.base], [`IVA ${IVA_PCT} %`, v.iva]],
    total: v.total,
  };
}

/** `grande`: en la pantalla del cliente; si la orden es larga, lleva botones para bajar y subir (se firma con lápiz). */
export default function RevisarOrden({ id, grande = false }: { id: string; grande?: boolean }) {
  const [orden, setOrden] = useState<Orden | null>(null);
  const [error, setError] = useState(false);
  const caja = useRef<HTMLDivElement | null>(null);
  const [mas, setMas] = useState({ arriba: false, abajo: false });

  useEffect(() => {
    let vivo = true;
    cargar(id).then((o) => { if (vivo) setOrden(o); }, () => { if (vivo) setError(true); });
    return () => { vivo = false; };
  }, [id]);

  useEffect(() => {
    const c = caja.current;
    if (!c) return;
    const mirar = () => setMas({ arriba: c.scrollTop > 4, abajo: c.scrollTop + c.clientHeight < c.scrollHeight - 4 });
    mirar();
    const o = new ResizeObserver(mirar);
    o.observe(c);
    c.addEventListener("scroll", mirar);
    return () => { o.disconnect(); c.removeEventListener("scroll", mirar); };
  }, [orden]);

  if (error) return <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">No se ha podido cargar la orden. Pide a la oficina que te la enseñe.</p>;
  if (!orden) return <p className="text-[16px] text-slate-500">Cargando la orden…</p>;

  const mover = (s: 1 | -1) => caja.current?.scrollBy({ top: s * caja.current.clientHeight * 0.8, behavior: "smooth" });
  const flecha = "h-14 flex-1 rounded-xl border-2 border-slate-300 text-[20px] font-bold disabled:opacity-30";
  const t = grande ? "text-[19px]" : "text-[15px]";
  return (
    <div className="text-[#0f2a44]">
      <p className={`mb-2 text-slate-600 ${t}`}>Orden nº {orden.numero} · {orden.trabajo}</p>
      <div ref={caja} className={`overflow-y-auto rounded-xl border border-slate-200 ${grande ? "max-h-[max(150px,min(46vh,calc(100vh-640px)))] px-5 lg:max-h-[max(180px,calc(100vh-460px))]" : "max-h-72 px-3"}`}>
        {orden.lineas.length === 0 && <p className={`py-3 text-slate-500 ${t}`}>Sin trabajos con precio.</p>}
        {orden.lineas.map((l, i) => (
          <div key={i}>
            {l.seccion && l.seccion !== orden.lineas[i - 1]?.seccion && <p className={`pt-3 font-extrabold text-slate-500 ${grande ? "text-[16px]" : "text-[13px]"}`}>{l.seccion}</p>}
            <div className={`flex justify-between gap-4 border-b border-slate-100 py-2.5 ${t}`}>
              <span className="min-w-0 break-words">{l.texto}{l.uds !== 1 || l.dto ? <span className="text-slate-500"> · {num(l.uds)} ud.{l.dto ? ` · dto. ${num(l.dto)} %` : ""}</span> : null}</span>
              <span className="shrink-0 font-semibold tabular-nums">{l.importe === null ? "—" : eur(l.importe)}</span>
            </div>
          </div>
        ))}
      </div>
      {grande && (mas.arriba || mas.abajo) && (
        <div className="mt-3 flex gap-3">
          <button type="button" className={flecha} disabled={!mas.arriba} onClick={() => mover(-1)}>▲ Subir</button>
          <button type="button" className={flecha} disabled={!mas.abajo} onClick={() => mover(1)}>▼ Bajar</button>
        </div>
      )}
      <div className={`mt-3 ${grande ? "px-5" : "px-3"}`}>
        {orden.totales.map(([k, v]) => <p key={k} className={`flex justify-between text-slate-600 ${t}`}><span>{k}</span><span className="tabular-nums">{eur(v)}</span></p>)}
        <p className={`mt-1 flex justify-between font-extrabold ${grande ? "text-[26px]" : "text-[18px]"}`}><span>Total con IVA</span><span className="tabular-nums">{eur(orden.total)}</span></p>
      </div>
    </div>
  );
}
