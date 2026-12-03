'use client';

// Móvil (WhatsApp) y correo del cliente, para comprobarlos al firmar. Si cambian, se quedan en su ficha.

import { useEffect, useRef, useState } from "react";
import { getContacto, guardarContacto, verMovil } from "../core/hojaEnvioApi";
import { canalFirma, decirFirma } from "../core/pantallaCliente";

export function IconoWhatsapp({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="#25D366">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.3.3-.9.9-.9 2.2s.9 2.5 1.1 2.7c.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.7 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.2-.3-.2-.5-.3z" />
    </svg>
  );
}

export function IconoCorreo({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" />
    </svg>
  );
}

/**
 * Los datos del cliente de una orden. En su pantalla (`enCliente`) no se puede escribir: sale lo que cambia la oficina, al momento.
 * `guardar` se llama antes de guardar la firma: si algo está mal escrito, avisa y no sigue. */
export function useContacto(id: string | null, enCliente = false) {
  const [cargado, setCargado] = useState("");
  const [movil, setMovil] = useState("");
  const [email, setEmail] = useState("");
  const [inicial, setInicial] = useState({ movil: "", email: "" });

  useEffect(() => {
    if (!id) return;
    let vivo = true;
    getContacto(id)
      .then((c) => {
        if (!vivo) return;
        const m = verMovil(c.movil);
        setMovil(m);
        setEmail(c.email);
        setInicial({ movil: m, email: c.email });
        setCargado(id);
        if (enCliente) decirFirma({ tipo: "dame", id });
      })
      .catch(() => { if (vivo) setCargado(""); });
    return () => { vivo = false; };
  }, [id, enCliente]);

  const escrito = useRef<{ id: string; movil: string; email: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    const c = canalFirma((m) => {
      if (!("id" in m) || m.id !== id) return;
      if (enCliente && m.tipo === "contacto") { setMovil(m.movil); setEmail(m.email); }
      if (!enCliente && m.tipo === "dame" && escrito.current?.id === id) c.decir({ tipo: "contacto", ...escrito.current });
    });
    return () => { escrito.current = null; c.cerrar(); };
  }, [id, enCliente]);

  function escribir(m: string, e: string) {
    setMovil(m);
    setEmail(e);
    if (!id) return;
    escrito.current = { id, movil: m, email: e };
    decirFirma({ tipo: "contacto", ...escrito.current });
  }

  async function guardar() {
    if (!id || cargado !== id) return;
    const cambios = {
      ...(movil.trim() && movil !== inicial.movil ? { movil } : {}),
      ...(email.trim() && email !== inicial.email ? { email } : {}),
    };
    if (Object.keys(cambios).length > 0) await guardarContacto(id, cambios);
  }

  return { listo: !!id && cargado === id, movil, setMovil: (v: string) => escribir(v, email), email, setEmail: (v: string) => escribir(movil, v), guardar };
}

export default function ContactoCliente({ contacto, enCliente = false }: { contacto: ReturnType<typeof useContacto>; enCliente?: boolean }) {
  if (!contacto.listo) return null;
  if (enCliente) {
    const dato = "flex items-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-[20px] font-semibold";
    return (
      <div className="mb-4">
        <p className="mb-1.5 text-[18px] font-semibold text-slate-700">¿Son correctos? Si han cambiado, díselo a la oficina.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <p className={dato}><IconoWhatsapp className="h-7 w-7 shrink-0" />{contacto.movil ? <span className="tabular-nums">{contacto.movil}</span> : <span className="font-normal text-slate-400">Sin móvil</span>}</p>
          <p className={dato}><IconoCorreo className="h-7 w-7 shrink-0" />{contacto.email ? <span className="min-w-0 break-all">{contacto.email}</span> : <span className="font-normal text-slate-400">Sin correo</span>}</p>
        </div>
      </div>
    );
  }
  const fila = "flex items-center gap-3 rounded-xl border border-slate-300 bg-white px-3 py-1.5";
  const campo = "min-w-0 flex-1 bg-transparent text-[17px] font-semibold text-[#0f2a44] outline-none placeholder:font-normal placeholder:text-slate-400";
  return (
    <div className="mb-4">
      <p className="mb-1.5 text-[15px] font-semibold text-slate-700">¿Son correctos? Si han cambiado, escríbelos aquí.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={fila}>
          <IconoWhatsapp className="h-7 w-7 shrink-0" />
          <input className={campo} type="tel" inputMode="tel" autoComplete="off" aria-label="Móvil para WhatsApp" placeholder="Móvil" value={contacto.movil} onChange={(e) => contacto.setMovil(e.target.value)} />
        </label>
        <label className={fila}>
          <IconoCorreo className="h-7 w-7 shrink-0 text-[#0f2a44]" />
          <input className={campo} type="email" inputMode="email" autoComplete="off" aria-label="Correo electrónico" placeholder="Correo" value={contacto.email} onChange={(e) => contacto.setEmail(e.target.value)} />
        </label>
      </div>
    </div>
  );
}
