'use client';

// Para quién es un pedido de material: un cliente (de la base de datos o escrito) o el taller.

import { useEffect, useState } from "react";
import { I, inputCls } from "./ds";
import { buscarClientesPedido, type ClientePedido, type Para } from "../core/materialApi";

/** Etiqueta que se ve en la lista, en los avisos y al recibir. */
export function ParaChip({ para, grande = false }: { para: Para | null; grande?: boolean }) {
  if (!para) return null;
  const t = grande ? "px-4 py-3 text-[20px]" : "px-2.5 py-1 text-[16px]";
  return para.tipo === "cliente"
    ? <span className={`inline-flex max-w-full items-center gap-2 rounded-lg bg-blue-700 font-extrabold text-white ${t}`}><I name="user" className="h-5 w-5 shrink-0" strokeWidth={2.4} /><span className="min-w-0 break-words">Para {para.nombre}</span></span>
    : <span className={`inline-flex items-center gap-2 rounded-lg bg-slate-100 font-bold text-slate-600 ${t}`}>Para el taller</span>;
}

export default function ParaQuien({ value, onChange, leido = false, falta = false }: {
  value: Para | null; onChange: (p: Para | null) => void; leido?: boolean; falta?: boolean;
}) {
  const [eligiendo, setEligiendo] = useState(false);
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ q: string; lista: ClientePedido[] }>({ q: "", lista: [] });
  const texto = q.trim();

  useEffect(() => {
    if (texto.length < 2) return;
    let vivo = true;
    const t = setTimeout(() => {
      buscarClientesPedido(texto).then((lista) => { if (vivo) setRes({ q: texto, lista }); }).catch(() => { if (vivo) setRes({ q: texto, lista: [] }); });
    }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [texto]);

  const elegir = (p: Para) => { onChange(p); setEligiendo(false); setQ(""); };
  const opcion = (si: boolean) => `flex min-h-14 items-center justify-center gap-2 whitespace-nowrap rounded-xl border-2 px-2 text-[18px] font-bold ${si ? "border-blue-700 bg-blue-700 text-white" : "border-slate-300 bg-white text-[#0f2a44]"}`;
  const buscando = eligiendo && !(value?.tipo === "taller");

  return (
    <section className={`rounded-2xl border-2 p-4 ${falta && !value ? "border-red-400 bg-red-50" : "border-blue-200 bg-blue-50/60"}`}>
      <p className="mb-3 text-[20px] font-extrabold text-[#0f2a44]">¿Para quién es?</p>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" aria-pressed={value?.tipo === "cliente" || buscando} className={opcion(value?.tipo === "cliente" || buscando)} onClick={() => { if (value?.tipo === "taller") onChange(null); setEligiendo(true); }}><I name="user" className="h-6 w-6" />Un cliente</button>
        <button type="button" aria-pressed={value?.tipo === "taller"} className={opcion(value?.tipo === "taller")} onClick={() => elegir({ tipo: "taller" })}>El taller</button>
      </div>
      {value?.tipo === "cliente" && !buscando && (
        <div className="mt-3 rounded-xl border border-blue-200 bg-white px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 break-words text-[20px] font-extrabold text-[#0f2a44]">{value.nombre}</p>
            <button type="button" className="shrink-0 text-[16px] font-bold text-[#0f2a44] underline underline-offset-4" onClick={() => setEligiendo(true)}>Cambiar</button>
          </div>
          {leido ? <p className="mt-1 text-[15px] font-semibold text-amber-700">Leído en la foto: comprueba que es este cliente.</p>
            : !value.clienteId && <p className="mt-1 text-[15px] text-slate-500">No está en la base de clientes. Se guarda solo su nombre.</p>}
        </div>
      )}
      {buscando && (
        <div className="mt-3">
          <input className={inputCls} autoFocus autoComplete="off" aria-label="Buscar el cliente" placeholder="Nombre, matrícula o teléfono" value={q} onChange={(e) => setQ(e.target.value)} />
          {texto.length >= 2 && (
            <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white">
              {res.q !== texto ? <p className="px-4 py-3 text-[16px] text-slate-500">Buscando…</p> : res.lista.map((c) => (
                <button key={c.id} type="button" onClick={() => elegir({ tipo: "cliente", clienteId: c.id, nombre: c.nombre })} className="block w-full border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50">
                  <span className="block text-[18px] font-bold text-[#0f2a44]">{c.nombre}</span>
                  <span className="block text-[15px] text-slate-500">{[c.poblacion, ...c.matriculas].filter(Boolean).join(" · ")}</span>
                </button>
              ))}
              {res.q === texto && <button type="button" onClick={() => elegir({ tipo: "cliente", clienteId: null, nombre: texto })} className="block w-full px-4 py-3 text-left text-[17px] font-bold text-blue-800 hover:bg-slate-50">+ Poner «{texto}»{res.lista.length ? " (no es ninguno de estos)" : ", que no está en la base de clientes"}</button>}
            </div>
          )}
        </div>
      )}
      {falta && !value && <p className="mt-3 text-[16px] font-semibold text-red-600">Di si es para un cliente o para el taller.</p>}
    </section>
  );
}
