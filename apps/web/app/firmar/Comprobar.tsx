'use client';

// Antes de mandarle la hoja, el cliente comprueba en su pantalla su móvil o su correo. En su pantalla no se escribe: lo cambia la oficina y él lo ve al momento.

import { useEffect, useState } from "react";
import { IconoCorreo, IconoWhatsapp } from "../components/ContactoCliente";
import { getContacto, guardarContacto, verMovil } from "../core/hojaEnvioApi";
import { decirFirma, type Via } from "../core/pantallaCliente";

export default function Comprobar({ id, via, oficina, onSi, onNo }: { id: string; via: Via; oficina: string | null; onSi: (valor: string) => void; onNo: () => void }) {
  const [ficha, setFicha] = useState<string | null>(null);
  const [no, setNo] = useState(false);
  const [vista, setVista] = useState(oficina);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wa = via === "WHATSAPP";

  // Si la oficina lo cambia, manda lo último que ha escrito.
  if (vista !== oficina) {
    setVista(oficina);
    setNo(false);
    setError("");
  }

  useEffect(() => {
    let vivo = true;
    getContacto(id)
      .then((c) => { if (!vivo) return; setFicha(wa ? verMovil(c.movil) : c.email); decirFirma({ tipo: "dame", id }); })
      .catch(() => { if (vivo) setFicha(""); });
    return () => { vivo = false; };
  }, [id, wa]);

  const valor = oficina ?? ficha ?? "";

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
      <p className={`mt-6 flex min-h-28 items-center justify-center rounded-2xl border-2 border-slate-300 px-5 py-4 font-extrabold tabular-nums break-all ${wa ? "text-[52px]" : "text-[36px]"}`}>{valor || <span className="font-normal text-slate-300">—</span>}</p>
      <p className={`mt-3 text-[22px] ${no || !valor ? "font-bold" : "text-slate-500"}`}>{no || !valor ? "Dile a la oficina el correcto. Lo verás cambiar aquí." : "Si no es correcto, lo cambia la oficina."}</p>
      {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[18px] font-semibold text-red-600">{error}</p>}
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <button type="button" disabled={busy || no || !valor} onClick={() => { setNo(true); onNo(); }}
          className="h-20 rounded-2xl border-2 border-slate-300 text-[26px] font-bold disabled:opacity-40">No, ha cambiado</button>
        <button type="button" disabled={busy || no || !valor.trim()} onClick={() => void si()}
          className="h-20 rounded-2xl bg-[#0f2a44] text-[26px] font-bold text-white disabled:opacity-40">{busy ? "Un momento…" : "Sí, es correcto"}</button>
      </div>
    </div>
  );
}
