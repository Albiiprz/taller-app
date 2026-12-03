'use client';

// Para quién es un pedido de material: un cliente (de la base de datos o escrito) o el taller.

import { useEffect, useState } from "react";
import { I } from "./ds";
import { buscarClientesPedido, type ClientePedido, type Para } from "../core/materialApi";

/** Etiqueta que se ve en la lista, en los avisos y al recibir. */
export function ParaChip({ para, grande = false }: { para: Para | null; grande?: boolean }) {
  if (!para) return null;
  const t = grande ? "gap-2.5 rounded-xl px-4 py-2.5 text-[19px]" : "gap-1.5 rounded-lg px-2.5 py-1 text-[15px]";
  return para.tipo === "cliente"
    ? <span className={`inline-flex max-w-full items-center bg-[#0f2a44] font-bold text-white ${t}`}><I name="user" className={`${grande ? "h-5 w-5" : "h-4 w-4"} shrink-0`} strokeWidth={2.4} /><span className="min-w-0 break-words text-left">Para {para.nombre}</span></span>
    : <span className={`inline-flex items-center bg-slate-100 font-semibold text-slate-600 ${t}`}>Para el taller</span>;
}

const inicial = (n: string) => n.trim().charAt(0).toUpperCase();
function Circulo({ children }: { children: React.ReactNode }) {
  return <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[18px] font-extrabold text-[#0f2a44]">{children}</span>;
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
  const buscando = eligiendo && value?.tipo !== "taller";
  const cliente = value?.tipo === "cliente" || buscando;
  const mal = falta && !value;
  const opcion = (si: boolean) => `flex h-12 items-center justify-center rounded-lg text-[17px] font-bold transition ${si ? "bg-[#0f2a44] text-white" : "text-slate-600 hover:bg-slate-50"}`;
  const fila = "flex w-full items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50";

  return (
    <section>
      <p className="mb-2 text-[20px] font-extrabold text-[#0f2a44]">¿Para quién es?</p>
      <div className={`grid grid-cols-2 gap-1 rounded-xl border bg-white p-1 ${mal ? "border-red-400" : "border-slate-300"}`}>
        <button type="button" aria-pressed={cliente} className={opcion(cliente)} onClick={() => { if (value?.tipo === "taller") onChange(null); setEligiendo(true); }}>Un cliente</button>
        <button type="button" aria-pressed={value?.tipo === "taller"} className={opcion(value?.tipo === "taller")} onClick={() => elegir({ tipo: "taller" })}>El taller</button>
      </div>
      {mal && <p className="mt-2 text-[16px] font-semibold text-red-600">Di si es para un cliente o para el taller.</p>}
      {value?.tipo === "cliente" && !buscando && (
        <div className="mt-3 flex items-center gap-3 rounded-xl border border-slate-300 bg-white px-3.5 py-3">
          <Circulo>{inicial(value.nombre)}</Circulo>
          <div className="min-w-0 flex-1">
            <p className="break-words text-[17px] font-bold leading-snug text-[#0f2a44]">{value.nombre}</p>
            {leido ? <p className="text-[15px] font-semibold text-amber-700">Leído en la foto: comprueba que es él</p>
              : !value.clienteId && <p className="text-[15px] text-slate-500">No está en la base de clientes</p>}
          </div>
          <button type="button" className="shrink-0 px-1 py-2 text-[16px] font-bold text-slate-600 underline underline-offset-4" onClick={() => setEligiendo(true)}>Cambiar</button>
        </div>
      )}
      {buscando && (
        <div className="mt-3 overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:border-[#0f2a44]">
          <label className="flex items-center gap-3 px-4 py-3.5">
            <I name="search" className="h-5 w-5 shrink-0 text-slate-500" />
            <input className="w-full min-w-0 bg-transparent text-[17px] font-normal text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-500 focus:shadow-none" style={{ boxShadow: "none" }} autoFocus autoComplete="off" aria-label="Buscar el cliente" placeholder="Nombre, matrícula o teléfono" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          {texto.length >= 2 && (
            <div className="divide-y divide-slate-100 border-t border-slate-200">
              {res.q !== texto ? <p className="px-4 py-4 text-[16px] text-slate-500">Buscando…</p> : res.lista.slice(0, 5).map((c) => (
                <button key={c.id} type="button" onClick={() => elegir({ tipo: "cliente", clienteId: c.id, nombre: c.nombre })} className={fila}>
                  <Circulo>{inicial(c.nombre)}</Circulo>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[16px] font-bold leading-snug text-[#0f2a44]">{c.nombre}</span>
                    {(c.poblacion || c.matriculas.length > 0) && <span className="block truncate text-[15px] text-slate-500">{[c.poblacion, ...c.matriculas].filter(Boolean).join(" · ")}</span>}
                  </span>
                </button>
              ))}
              {res.q === texto && texto.length >= 3 && (
                <button type="button" onClick={() => elegir({ tipo: "cliente", clienteId: null, nombre: texto })} className={fila}>
                  <Circulo><I name="plus" className="h-5 w-5" strokeWidth={2.4} /></Circulo>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] font-bold text-[#0f2a44]">Usar «{texto}»</span>
                    <span className="block text-[15px] text-slate-500">{res.lista.length ? "Si no es ninguno de estos" : "No está en la base de clientes"}</span>
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
