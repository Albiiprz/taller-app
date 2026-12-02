'use client';

// Alertas bien visibles de mensajes del chat en el ordenador: tarjeta arriba a la derecha que se queda
// hasta que la cierren, un pitido, el título de la pestaña parpadeando y, con la pestaña en segundo
// plano, aviso del sistema.

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { getAccessToken } from "../core/authApi";
import { getChatSummary, type ChatSummary } from "../core/chatApi";
import { activarAvisos } from "../core/pushApi";

type Alerta = { key: string; channel: string; who: string; text: string };

function pitido() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.18].forEach((t, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = i ? 1046 : 784;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.16);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.17);
    });
    window.setTimeout(() => void ctx.close(), 600);
  } catch { /* el navegador no deja sonar hasta que se toque la página */ }
}

export default function ChatAlertas() {
  const pathname = usePathname();
  const [desktop, setDesktop] = useState(false);
  const [logged, setLogged] = useState(false);
  const [alertas, setAlertas] = useState<Alerta[]>([]);
  const [permiso, setPermiso] = useState<NotificationPermission | "no">("no");
  const prev = useRef<Map<string, number> | null>(null);
  const abierto = useRef<string | null>(null);
  const tituloBase = useRef("");

  useEffect(() => {
    const mq = window.matchMedia("(pointer: fine) and (min-width: 900px)");
    const on = () => setDesktop(mq.matches);
    on();
    mq.addEventListener("change", on);
    setPermiso("Notification" in window ? Notification.permission : "no");
    const st = (e: Event) => { abierto.current = (e as CustomEvent<string | null>).detail; };
    window.addEventListener("ds-chat-state", st);
    return () => { mq.removeEventListener("change", on); window.removeEventListener("ds-chat-state", st); };
  }, []);
  useEffect(() => { setLogged(!!getAccessToken() && !pathname?.startsWith("/login") && !pathname?.startsWith("/firmar")); }, [pathname]);

  const avisoSistema = useCallback(async (a: Alerta) => {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    // Si este ordenador recibe push, el aviso del sistema ya llega por ahí.
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg && (await reg.pushManager.getSubscription())) return;
    const opts = { body: a.text, icon: "/icon-192.png", tag: `chat-${a.channel}`, requireInteraction: true, data: { url: `/inicio?chat=${a.channel}` } };
    if (reg) await reg.showNotification(a.who, opts);
    else new Notification(a.who, opts);
  }, []);

  const revisar = useCallback(async () => {
    let s: ChatSummary;
    try { s = await getChatSummary(); } catch { return; }
    const now = new Map<string, number>([["taller", s.taller.unread], ...s.people.map((p) => [`dm:${p.id}`, p.unread] as [string, number])]);
    const before = prev.current;
    prev.current = now;
    if (!before) return; // primera vez: solo se toma nota
    const nuevas: Alerta[] = [];
    for (const [ch, n] of now) {
      if (n <= (before.get(ch) ?? 0)) continue;
      if (abierto.current === ch && document.visibilityState === "visible") continue;
      const p = ch === "taller" ? null : s.people.find((x) => `dm:${x.id}` === ch);
      const extra = n - (before.get(ch) ?? 0);
      nuevas.push({
        key: `${ch}-${Date.now()}`,
        channel: ch,
        who: p ? `${p.name} · mensaje privado` : `${s.taller.lastSender ?? "Alguien"} · chat del Taller`,
        text: `${(p ? p.lastBody : s.taller.lastBody) || "📷 Foto"}${extra > 1 ? ` (+${extra - 1} más)` : ""}`,
      });
    }
    if (!nuevas.length) return;
    setAlertas((cur) => [...nuevas, ...cur.filter((c) => !nuevas.some((x) => x.channel === c.channel))].slice(0, 3));
    pitido();
    if (document.visibilityState !== "visible" || !document.hasFocus()) nuevas.forEach((a) => void avisoSistema(a));
  }, [avisoSistema]);

  // Cada 8 s (también con la pestaña en segundo plano) y al instante si llega un push del chat.
  useEffect(() => {
    if (!desktop || !logged) { prev.current = null; return; }
    void revisar();
    const t = window.setInterval(() => void revisar(), 8000);
    const fromSw = (e: MessageEvent) => { if (e.data?.type === "chat-nuevo") void revisar(); };
    navigator.serviceWorker?.addEventListener("message", fromSw);
    return () => { window.clearInterval(t); navigator.serviceWorker?.removeEventListener("message", fromSw); };
  }, [desktop, logged, revisar]);

  // Título de la pestaña parpadeando mientras haya mensajes sin ver.
  useEffect(() => {
    if (!alertas.length) return;
    if (!tituloBase.current) tituloBase.current = document.title;
    let flip = false;
    const t = window.setInterval(() => {
      flip = !flip;
      document.title = flip ? `💬 ${alertas[0].who.split(" · ")[0]} te escribe` : tituloBase.current;
    }, 1000);
    return () => { window.clearInterval(t); document.title = tituloBase.current; tituloBase.current = ""; };
  }, [alertas]);

  if (!desktop || !logged || !alertas.length) return null;

  function abrir(a: Alerta) {
    window.dispatchEvent(new CustomEvent("ds-chat-open", { detail: a.channel }));
    setAlertas((cur) => cur.filter((c) => c.channel !== a.channel));
  }

  return (
    <div className="fixed right-5 top-20 z-[90] flex w-[380px] flex-col gap-3" role="region" aria-label="Mensajes nuevos" aria-live="assertive">
      {alertas.map((a) => (
        <div key={a.key} role="alert" className="chat-alerta rounded-2xl bg-[#0f2a44] p-4 text-white shadow-2xl ring-4 ring-lime-300/70">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 text-[26px] leading-none" aria-hidden>💬</span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-lime-300">Mensaje nuevo</p>
              <p className="truncate text-[17px] font-extrabold">{a.who}</p>
              <p className="mt-1 line-clamp-3 text-[16px] text-white/90">{a.text}</p>
            </div>
            <button type="button" aria-label="Cerrar" onClick={() => setAlertas((cur) => cur.filter((c) => c.key !== a.key))}
              className="-mr-1 -mt-1 rounded-full px-2 text-[22px] leading-none text-white/70 hover:text-white">×</button>
          </div>
          <button type="button" onClick={() => abrir(a)} className="mt-3 w-full rounded-xl bg-white px-4 py-2.5 text-[16px] font-bold text-[#0f2a44] hover:bg-lime-100">
            Abrir y responder
          </button>
          {permiso === "default" && (
            <button type="button" onClick={async () => { await activarAvisos().catch(() => undefined); setPermiso(Notification.permission); }}
              className="mt-2 w-full text-[14px] text-white/80 underline underline-offset-2">
              Avisarme también con la pestaña cerrada o en segundo plano
            </button>
          )}
        </div>
      ))}
      <style>{`
        .chat-alerta { animation: chatAlertaIn 260ms ease-out, chatAlertaPulse 1.6s ease-in-out 260ms 3; }
        @keyframes chatAlertaIn { from { opacity: 0; transform: translateX(24px); } to { opacity: 1; transform: none; } }
        @keyframes chatAlertaPulse { 50% { box-shadow: 0 0 0 10px rgba(190, 242, 100, 0.35); } }
        @media (prefers-reduced-motion: reduce) { .chat-alerta { animation: none; } }
      `}</style>
    </div>
  );
}
