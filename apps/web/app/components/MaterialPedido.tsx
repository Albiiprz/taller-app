'use client';

import Link from "next/link";
import { useState } from "react";
import { I } from "./ds";
import { fechaCorta } from "../core/albaranesApi";
import { ParaChip } from "./ParaQuien";
import { porLlegar, type Material } from "../core/materialApi";

const ESTADOS: Record<Material["estado"], { t: string; c: string }> = {
  pendiente: { t: "Por llegar", c: "bg-amber-50 text-amber-800" },
  parcial: { t: "Falta una parte", c: "bg-amber-50 text-amber-800" },
  recibido: { t: "Recibido", c: "bg-green-50 text-green-700" },
  cerrado: { t: "Cerrado", c: "bg-slate-100 text-slate-600" },
  anulado: { t: "Anulado", c: "bg-slate-100 text-slate-600" },
};

export function EstadoPedido({ m }: { m: Material }) {
  const e = m.retraso ? { t: "Con retraso", c: "bg-red-50 text-red-700" } : ESTADOS[m.estado];
  return <span className={`shrink-0 rounded-md px-2 py-0.5 text-[14px] font-bold ${e.c}`}>{e.t}</span>;
}

/** Un pedido de material en una lista: se abre su hoja y, si está por llegar, se puede recibir. */
export function FilaMaterial({ m }: { m: Material }) {
  const piezas = m.lineas.map((l) => `${l.cantidad - (m.estado === "parcial" ? l.recibidas : 0)} × ${l.descripcion || l.referencia}`).join(", ");
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 py-3.5 ${m.estado === "anulado" ? "opacity-50" : ""}`}>
      <Link href={`/inventario/pedidos/material/${m.id}`} className="min-w-0 flex-1 basis-60 hover:opacity-80">
        <span className="flex flex-wrap items-center gap-2"><b className="truncate text-[18px] font-extrabold tracking-tight text-[#0f2a44]">{m.proveedor}</b><EstadoPedido m={m} /></span>
        {m.para ? <span className="my-1 block"><ParaChip para={m.para} /></span> : porLlegar(m) && <span className="my-1 block text-[15px] font-bold text-amber-700">Falta decir para quién es</span>}
        <span className="block truncate text-[15px] text-slate-600">{piezas}</span>
        <span className="block truncate text-[15px] text-slate-500">Pedido {m.numero}{m.entrega ? ` · llega el ${fechaCorta(m.entrega)}` : ""}{m.nuestra ? ` · ${m.nuestra}` : ""}</span>
      </Link>
      {porLlegar(m)
        ? <Link href={`/inventario/albaranes/nuevo?pedido=${m.id}`} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-2.5 text-[17px] font-bold text-white hover:bg-green-700"><I name="check" className="h-5 w-5" strokeWidth={2.6} />Recibido</Link>
        : <Link href={`/inventario/pedidos/material/${m.id}`} aria-label={`Abrir el pedido ${m.numero}`}><I name="chevron" className="h-5 w-5 shrink-0 text-slate-400" /></Link>}
    </div>
  );
}

/** Las hojas (pedido y albarán) con su título; al tocarlas se ven en grande. */
export function Hojas({ titulo, fotos, boton }: { titulo: string; fotos: string[]; boton?: React.ReactNode }) {
  const [ver, setVer] = useState<string | null>(null);
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3"><p className="text-[16px] font-semibold text-slate-700">{titulo}</p>{boton}</div>
      <div className="space-y-3">
        {fotos.map((f, i) => (
          <button key={i} type="button" onClick={() => setVer(f)} className="block w-full overflow-hidden rounded-xl border border-slate-200">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f} alt={`${titulo}, hoja ${i + 1}`} className="w-full" />
          </button>
        ))}
        {fotos.length === 0 && <p className="text-[15px] text-slate-500">Sin foto.</p>}
      </div>
      {ver && (
        <button type="button" aria-label="Cerrar la foto" onClick={() => setVer(null)} className="fixed inset-0 z-[90] flex items-center justify-center bg-black/85 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ver} alt={titulo} className="max-h-full max-w-full object-contain" />
        </button>
      )}
    </section>
  );
}
