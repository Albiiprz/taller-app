'use client';

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { getAccessToken } from "../core/authApi";
import { activarAvisos, estadoAvisos, type EstadoAvisos } from "../core/pushApi";

const LATER_KEY = "avisos_activar_luego_hasta";

const TEXTOS: Record<Exclude<EstadoAvisos, "activos">, string> = {
  pendiente: "Activa los avisos para enterarte al momento de los mensajes del chat, tus citas y lo que necesita cada trabajo.",
  bloqueados: "Los avisos están bloqueados en este navegador. Ve a los ajustes del navegador o del móvil, busca «Notificaciones» y permite las de esta app.",
  "iphone-sin-instalar": "En iPhone los avisos solo llegan con la app instalada: pulsa Compartir (el cuadrado con la flecha), luego «Añadir a pantalla de inicio», y abre la app desde ese icono.",
  "no-soportado": "Este navegador no puede recibir avisos. Usa Chrome o instala la app en el móvil.",
};

function useEstado(dep?: string | null) {
  const [estado, setEstado] = useState<EstadoAvisos | null>(null);
  useEffect(() => {
    if (!getAccessToken()) return setEstado(null);
    void estadoAvisos().then(setEstado).catch(() => setEstado("no-soportado"));
  }, [dep]);
  return [estado, setEstado] as const;
}

/** Tarjeta para la pantalla Avisos: dice cómo están los avisos en este dispositivo. */
export function AvisosEstado() {
  const [estado, setEstado] = useEstado();
  const [busy, setBusy] = useState(false);
  if (!estado) return null;
  if (estado === "activos") {
    return <p className="rounded-xl bg-green-50 px-4 py-3 text-[16px] font-semibold text-green-700">Los avisos están activados en este dispositivo.</p>;
  }
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
      <p className="text-[16px] font-semibold text-amber-900">{TEXTOS[estado]}</p>
      {estado === "pendiente" && (
        <button type="button" disabled={busy}
          onClick={async () => { setBusy(true); setEstado(await activarAvisos().catch(() => "no-soportado" as const)); setBusy(false); }}
          className="mt-3 w-full rounded-xl bg-[#0f2a44] px-4 py-3 text-[17px] font-bold text-white disabled:opacity-50">
          {busy ? "Activando…" : "Activar avisos"}
        </button>
      )}
    </div>
  );
}

/** Aviso flotante después de entrar, hasta que se activen los avisos en este dispositivo. */
export default function AvisosActivar() {
  const pathname = usePathname();
  const [estado, setEstado] = useEstado(pathname);
  const [hidden, setHidden] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try { setHidden(Number(localStorage.getItem(LATER_KEY) ?? 0) > Date.now()); } catch { setHidden(false); }
  }, []);

  if (hidden || estado !== "pendiente" || pathname?.startsWith("/login") || pathname?.startsWith("/firmar") || pathname?.startsWith("/h/") || pathname?.startsWith("/avisos")) return null;

  function later() {
    try { localStorage.setItem(LATER_KEY, String(Date.now() + 3 * 86_400_000)); } catch { /* ignore */ }
    setHidden(true);
  }

  return (
    <aside role="dialog" aria-label="Activar avisos"
      className="fixed left-1/2 top-[4.75rem] z-[75] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl lg:top-[5.25rem]">
      <p className="text-[17px] font-extrabold text-[#0f2a44]">Activa los avisos</p>
      <p className="mt-1 text-[15px] text-slate-600">{TEXTOS.pendiente}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={busy}
          onClick={async () => { setBusy(true); setEstado(await activarAvisos().catch(() => "no-soportado" as const)); setBusy(false); }}
          className="flex-1 rounded-xl bg-[#0f2a44] px-4 py-3 text-[16px] font-bold text-white disabled:opacity-50">
          {busy ? "Activando…" : "Activar"}
        </button>
        <button type="button" onClick={later} className="rounded-xl border border-slate-300 px-4 py-3 text-[16px] font-semibold text-slate-600">Ahora no</button>
      </div>
    </aside>
  );
}
