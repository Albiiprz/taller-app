'use client';

// Avisa al taller de que el cliente ha abierto su hoja o ha pulsado el PDF. Lo hace la página ya abierta y a la vista:
// las vistas previas de WhatsApp y los antivirus que siguen el enlace no cuentan, ni la oficina con su sesión.

import { useEffect } from "react";

export default function Visto({ token }: { token: string }) {
  useEffect(() => {
    try { if (localStorage.getItem("taller_access_token_v1")) return; } catch { /* sin almacenamiento */ }
    if (navigator.webdriver) return;
    const avisar = (que: "abierta" | "pdf") => {
      const url = `/h/${token}/visto?que=${que}`;
      if (!navigator.sendBeacon?.(url)) void fetch(url, { method: "POST", keepalive: true }).catch(() => undefined);
    };
    let hecho = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    const abierta = () => {
      if (hecho || document.visibilityState !== "visible") return;
      hecho = true;
      clearTimeout(t);
      avisar("abierta");
    };
    // Al tocar la página o, si solo la mira, a los 4 segundos de tenerla delante
    const mirar = () => { clearTimeout(t); if (document.visibilityState === "visible") t = setTimeout(abierta, 4000); };
    const gestos = ["pointerdown", "touchmove", "wheel", "keydown"] as const;
    const pulsar = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest(`a[href^="/h/${token}/pdf"]`)) return;
      abierta();
      avisar("pdf");
    };
    mirar();
    document.addEventListener("visibilitychange", mirar);
    gestos.forEach((g) => window.addEventListener(g, abierta, { passive: true }));
    document.addEventListener("click", pulsar);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", mirar);
      gestos.forEach((g) => window.removeEventListener(g, abierta));
      document.removeEventListener("click", pulsar);
    };
  }, [token]);
  return null;
}
