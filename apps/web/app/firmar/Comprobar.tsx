'use client';

// Antes de mandarle la hoja, el cliente comprueba en su pantalla su móvil o su correo. Si lo cambia, se queda en su ficha.

import { useEffect, useState } from "react";
import { IconoCorreo, IconoWhatsapp } from "../components/ContactoCliente";
import { getContacto, guardarContacto, verMovil } from "../core/hojaEnvioApi";
import type { Via } from "../core/pantallaCliente";

export default function Comprobar({ id, via, oficina, onSi }: { id: string; via: Via; oficina: string | null; onSi: (valor: string) => void }) {
  const [ficha, setFicha] = useState<string | null>(null);
  const [escrito, setEscrito] = useState<string | null>(null);
  const [vista, setVista] = useState(oficina);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wa = via === "WHATSAPP";

  // Si la oficina lo cambia, manda lo último que ha escrito.
  if (vista !== oficina) {
    setVista(oficina);
    setEscrito(null);
    setError("");
  }

  useEffect(() => {
    let vivo = true;
    getContacto(id)
      .then((c) => { if (vivo) setFicha(wa ? verMovil(c.movil) : c.email); })
      .catch(() => { if (vivo) setFicha(""); });
    return () => { vivo = false; };
  }, [id, wa]);

  const valor = escrito ?? oficina ?? ficha ?? "";

  async function si() {
    setBusy(true);
    setError("");
    try {
      if (valor.trim() !== ficha) await guardarContacto(id, wa ? { movil: valor } : { email: valor });
      onSi(valor.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se ha podido guardar. Avisa a la oficina.");
      setBusy(false);
    }
  }

  if (ficha === null && oficina === null) return <p className="text-center text-[22px] text-slate-500">Un momento…</p>;
  return (
    <div className="text-center">
      {wa ? <IconoWhatsapp className="mx-auto h-24 w-24" /> : <IconoCorreo className="mx-auto h-24 w-24 text-[#0f2a44]" />}
      <h1 className="mt-4 text-[38px] font-extrabold tracking-tight">
        {valor ? (wa ? "¿Es este tu WhatsApp?" : "¿Es este tu correo?") : wa ? "¿Cuál es tu WhatsApp?" : "¿Cuál es tu correo?"}
      </h1>
      <p className="mt-1 text-[20px] text-slate-600">Te vamos a mandar aquí la hoja de tu reparación.</p>
      <input className="mt-6 w-full rounded-2xl border-2 border-slate-300 px-5 text-center font-extrabold tabular-nums text-[#0f2a44] outline-none focus:border-[#0f2a44]" style={{ fontSize: wa ? 48 : 36, height: 92 }}
        type={wa ? "tel" : "email"} inputMode={wa ? "tel" : "email"} autoComplete="off" aria-label={wa ? "Móvil para WhatsApp" : "Correo electrónico"}
        placeholder={wa ? "Móvil" : "Correo"} value={valor} onChange={(e) => setEscrito(e.target.value)} />
      <p className="mt-2 text-[18px] text-slate-500">Si ha cambiado, escríbelo aquí o díselo a la oficina.</p>
      {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[18px] font-semibold text-red-600">{error}</p>}
      <button type="button" disabled={busy || !valor.trim()} onClick={() => void si()}
        className="mt-6 h-20 w-full rounded-2xl bg-[#0f2a44] text-[28px] font-bold text-white disabled:opacity-40">{busy ? "Un momento…" : "Sí, es correcto"}</button>
    </div>
  );
}
