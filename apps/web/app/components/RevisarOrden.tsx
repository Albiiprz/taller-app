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

/** `grande`: en la pantalla del cliente; si la orden es larga, se arrastra con el dedo (o con el lápiz), como en un móvil. */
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

  // El dedo ya arrastra solo; con el lápiz o el ratón se hace aquí, y al soltar sigue un poco.
  const coge = useRef<{ y: number; v: number; t: number } | null>(null);
  const inercia = useRef(0);
  useEffect(() => () => cancelAnimationFrame(inercia.current), []);
  const arrastrar = grande ? {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      cancelAnimationFrame(inercia.current);
      if (e.pointerType === "touch") return;
      coge.current = { y: e.clientY, v: 0, t: e.timeStamp };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const c = coge.current;
      if (!c) return;
      const dy = c.y - e.clientY;
      e.currentTarget.scrollTop += dy;
      const dt = Math.max(1, e.timeStamp - c.t);
      coge.current = { y: e.clientY, v: c.v * 0.6 + (dy / dt) * 0.4, t: e.timeStamp };
    },
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
      const c = coge.current;
      coge.current = null;
      const caja = e.currentTarget;
      let v = c && e.timeStamp - c.t < 80 ? c.v * 16 : 0;
      const seguir = () => {
        if (Math.abs(v) < 0.5) return;
        caja.scrollTop += v;
        v *= 0.94;
        inercia.current = requestAnimationFrame(seguir);
      };
      seguir();
    },
    onPointerCancel: () => { coge.current = null; },
  } : {};

  if (error) return <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">No se ha podido cargar la orden. Pide a la oficina que te la enseñe.</p>;
  if (!orden) return <p className="text-[16px] text-slate-500">Cargando la orden…</p>;

  const t = grande ? "text-[19px]" : "text-[15px]";
  return (
    <div className="text-[#0f2a44]">
      <p className={`mb-2 text-slate-600 ${t}`}>Orden nº {orden.numero} · {orden.trabajo}</p>
      <div className="relative">
      <div ref={caja} {...arrastrar} className={`overflow-y-auto rounded-xl border border-slate-200 ${grande ? "max-h-[max(150px,min(46vh,calc(100vh-560px)))] cursor-grab touch-pan-y select-none overscroll-contain px-5 active:cursor-grabbing lg:max-h-[max(220px,calc(100vh-390px))]" : "max-h-72 px-3"}`}>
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
        {/* Se ve que hay más arriba o abajo */}
        {grande && mas.arriba && <div aria-hidden className="pointer-events-none absolute inset-x-px top-px h-10 rounded-t-xl bg-gradient-to-b from-white to-transparent" />}
        {grande && mas.abajo && (
          <div aria-hidden className="pointer-events-none absolute inset-x-px bottom-px flex h-20 items-end justify-center rounded-b-xl bg-gradient-to-t from-white via-white/85 to-transparent pb-2">
            <span className="rounded-full bg-slate-100 px-4 py-1 text-[16px] font-bold text-slate-600">Desliza para ver más ↓</span>
          </div>
        )}
      </div>
      <div className={`mt-3 ${grande ? "px-5" : "px-3"}`}>
        {orden.totales.map(([k, v]) => <p key={k} className={`flex justify-between text-slate-600 ${t}`}><span>{k}</span><span className="tabular-nums">{eur(v)}</span></p>)}
        <p className={`mt-1 flex justify-between font-extrabold ${grande ? "text-[26px]" : "text-[18px]"}`}><span>Total con IVA</span><span className="tabular-nums">{eur(orden.total)}</span></p>
      </div>
    </div>
  );
}
