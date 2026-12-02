'use client';

// Chat del taller: botón redondo abajo a la izquierda (como el chat de ayuda de las webs).
// Pestañas «Taller» (todos) y «Privados» (entre dos personas). En el móvil ocupa toda la pantalla.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { getAccessToken } from "../core/authApi";
import { activarAvisos, estadoAvisos, type EstadoAvisos } from "../core/pushApi";
import {
  getChatMessages, getChatSummary, markChatRead, sendChatMessage, setChatPrefs,
  type ChatMessage, type ChatSummary,
} from "../core/chatApi";

const QUICK = ["Voy", "Listo ✅", "Necesito ayuda", "Falta pieza"];
const NAME_COLORS = ["#2563eb", "#059669", "#ea580c", "#9333ea", "#db2777", "#0891b2", "#ca8a04", "#16a34a"];
const nameColor = (name: string) => NAME_COLORS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % NAME_COLORS.length];

function when(iso: string) {
  const d = new Date(iso);
  const hm = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? hm : `${d.toLocaleDateString("es-ES", { day: "numeric", month: "short" })} ${hm}`;
}

async function compress(file: File, maxW = 1280, q = 0.72): Promise<string> {
  const url = await new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ko(new Error("No se pudo leer la foto")); r.readAsDataURL(file); });
  const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error("No se pudo abrir la foto")); i.src = url; });
  const scale = Math.min(1, maxW / img.width);
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", q);
}

const Icon = ({ d, className = "h-6 w-6" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
const P = {
  chat: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.3A8 8 0 1 1 21 12z",
  close: "M6 6l12 12M18 6L6 18",
  back: "M15 18l-6-6 6-6",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z",
  camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6",
  ban: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM5.6 5.6l12.8 12.8",
};

/** Icono del chat en la cabecera, junto a la campanita: abre y cierra la ventana del chat. */
export function ChatHeaderButton() {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    try { setUnread(Number(sessionStorage.getItem("ds_chat_unread") || 0)); } catch { /* ignore */ }
    const on = (e: Event) => setUnread((e as CustomEvent<number>).detail);
    window.addEventListener("ds-chat-unread", on);
    return () => window.removeEventListener("ds-chat-unread", on);
  }, []);
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event("ds-chat-toggle"))}
      aria-label={unread ? `Chat del taller, ${unread} sin leer` : "Chat del taller"} title="Chat del taller"
      className="relative inline-flex p-1 text-[#0f2a44] transition hover:scale-105 active:scale-95">
      <Icon d={P.chat} className="h-7 w-7" />
      {unread > 0 && (
        <span className="absolute -right-1 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-red-600 px-1 text-[11px] font-bold text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </button>
  );
}

export default function ChatWidget() {
  const pathname = usePathname();
  const [logged, setLogged] = useState(false);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"taller" | "privados">("taller");
  const [channel, setChannel] = useState<string | null>("taller");
  const [summary, setSummary] = useState<ChatSummary | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [bigPhoto, setBigPhoto] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastId = messages.length ? messages[messages.length - 1].id : "";

  // Solo con sesión iniciada y fuera de la pantalla de entrar.
  useEffect(() => { setLogged(!!getAccessToken() && !pathname?.startsWith("/login") && !pathname?.startsWith("/firmar")); }, [pathname]);

  // Si se abre desde un aviso del móvil (…?chat=dm:5 o ?chat=taller).
  useEffect(() => {
    if (!logged) return;
    const want = new URLSearchParams(window.location.search).get("chat");
    if (want) { setOpen(true); setTab(want === "taller" ? "taller" : "privados"); setChannel(want); }
  }, [logged]);

  useEffect(() => {
    const toggle = () => setOpen((v) => !v);
    window.addEventListener("ds-chat-toggle", toggle);
    return () => window.removeEventListener("ds-chat-toggle", toggle);
  }, []);

  // Abrir una conversación concreta (desde la alerta de mensaje nuevo del ordenador).
  useEffect(() => {
    const openCh = (e: Event) => {
      const ch = String((e as CustomEvent<string>).detail || "taller");
      setOpen(true); setTab(ch === "taller" ? "taller" : "privados"); setChannel(ch);
    };
    window.addEventListener("ds-chat-open", openCh);
    return () => window.removeEventListener("ds-chat-open", openCh);
  }, []);
  // Para que la alerta no salte con la conversación ya abierta delante.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("ds-chat-state", { detail: open ? channel : null }));
  }, [open, channel]);

  const loadSummary = useCallback(async () => {
    try { setSummary(await getChatSummary()); } catch { /* sin conexión: se reintenta */ }
  }, []);

  useEffect(() => {
    if (!logged) return;
    void loadSummary();
    const t = setInterval(() => { if (document.visibilityState === "visible") void loadSummary(); }, open ? 5000 : 10000);
    return () => clearInterval(t);
  }, [logged, open, loadSummary]);

  // Mensajes de la conversación abierta (cada 3 s solo los nuevos).
  useEffect(() => {
    if (!logged || !open || !channel) return;
    let stop = false;
    setMessages([]);
    void getChatMessages(channel).then((m) => { if (!stop) setMessages(m); }).catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar el chat"));
    return () => { stop = true; };
  }, [logged, open, channel]);

  useEffect(() => {
    if (!logged || !open || !channel) return;
    const t = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const fresh = await getChatMessages(channel, lastId || undefined);
        if (fresh.length) setMessages((cur) => [...cur, ...fresh.filter((f) => !cur.some((c) => c.id === f.id))]);
      } catch { /* reintenta */ }
    }, 3000);
    return () => clearInterval(t);
  }, [logged, open, channel, lastId]);

  // Al ver mensajes nuevos: bajar al final y marcarlos como leídos.
  useEffect(() => {
    if (!open || !channel || !lastId) return;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
    void markChatRead(channel, lastId).then(loadSummary).catch(() => undefined);
  }, [open, channel, lastId, loadSummary]);

  const unreadPrivados = useMemo(() => (summary?.people ?? []).reduce((n, p) => n + p.unread, 0), [summary]);
  const totalUnread = (summary?.taller.unread ?? 0) + unreadPrivados;

  // ¿Este móvil/ordenador tiene los avisos activados? Si no, el chat lo pide.
  const [avisos, setAvisos] = useState<EstadoAvisos | null>(null);
  const [activando, setActivando] = useState(false);
  useEffect(() => {
    if (!open) return;
    void estadoAvisos().then(setAvisos).catch(() => setAvisos("no-soportado"));
  }, [open]);

  // Con la app abierta en el móvil (Android): vibra al llegar un mensaje nuevo.
  const prevUnread = useRef<number | null>(null);
  useEffect(() => {
    if (prevUnread.current !== null && totalUnread > prevUnread.current && document.visibilityState === "visible") {
      try { navigator.vibrate?.([200, 100, 200]); } catch { /* el navegador no deja */ }
    }
    prevUnread.current = totalUnread;
  }, [totalUnread]);
  useEffect(() => {
    try { sessionStorage.setItem("ds_chat_unread", String(totalUnread)); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent("ds-chat-unread", { detail: totalUnread }));
  }, [totalUnread]);
  const other = channel?.startsWith("dm:") ? summary?.people.find((p) => `dm:${p.id}` === channel) : null;

  async function send(body: string, photo?: string | null) {
    if (!channel || (!body.trim() && !photo)) return;
    setBusy(true); setError("");
    try {
      await sendChatMessage(channel, body.trim(), photo);
      setText("");
      const fresh = await getChatMessages(channel, lastId || undefined);
      setMessages((cur) => [...cur, ...fresh.filter((f) => !cur.some((c) => c.id === f.id))]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar");
    } finally { setBusy(false); }
  }

  if (!logged) return null;

  const header = (
    <div className="flex items-start gap-2.5 border-b border-slate-200 px-4 py-3.5">
      {channel && tab === "privados" ? (
        <button type="button" onClick={() => setChannel(null)} aria-label="Volver" className="-ml-1 rounded-lg p-1 text-[#0f2a44] hover:bg-slate-100"><Icon d={P.back} /></button>
      ) : (
        <button type="button" onClick={() => setOpen(false)} aria-label="Salir del chat" className="-ml-1 rounded-lg p-1 text-[#0f2a44] hover:bg-slate-100 lg:hidden"><Icon d={P.back} /></button>
      )}
      {!(channel && tab === "privados") && <Icon d={P.chat} className="hidden h-6 w-6 text-[#0f2a44] lg:block" />}
      {channel && tab === "privados" && other && (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[14px] font-bold text-white" style={{ backgroundColor: nameColor(other.name) }}>{other.name.slice(0, 1).toUpperCase()}</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[19px] font-extrabold leading-tight text-[#0f2a44]">
          {channel === "taller" || (tab === "taller") ? "Chat del taller" : other ? other.name : "Mensajes privados"}
        </p>
        {channel === "taller" && summary && (
          <label className="mt-1 flex w-fit cursor-pointer items-center gap-2 text-[13px] text-slate-500">
            <input type="checkbox" className="h-4 w-4 accent-[#0f2a44]" checked={summary.notifyAllTaller}
              onChange={(e) => { const v = e.target.checked; setSummary({ ...summary, notifyAllTaller: v }); void setChatPrefs(v); }} />
            Avisarme de todos los mensajes
          </label>
        )}
      </div>
      <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar" className="hidden rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-[#0f2a44] lg:inline-flex"><Icon d={P.close} /></button>
    </div>
  );

  const tabs = (
    <div className="flex border-b border-slate-200 px-2">
      {([["taller", "Taller", summary?.taller.unread ?? 0], ["privados", "Privados", unreadPrivados]] as const).map(([key, label, n]) => (
        <button key={key} type="button"
          onClick={() => { setTab(key); setChannel(key === "taller" ? "taller" : null); }}
          className={`relative flex flex-1 items-center justify-center gap-2 py-2.5 text-[16px] ${tab === key ? "font-extrabold text-[#0f2a44]" : "text-slate-500"}`}>
          {label}
          {n > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[12px] font-bold text-white">{n}</span>}
          {tab === key && <span className="absolute inset-x-6 -bottom-px h-[3px] rounded-full bg-[#0f2a44]" />}
        </button>
      ))}
    </div>
  );

  const peopleList = (
    <div className="flex-1 overflow-y-auto">
      {(summary?.people ?? []).map((p) => (
        <button key={p.id} type="button" onClick={() => setChannel(`dm:${p.id}`)} className="flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[15px] font-bold text-white" style={{ backgroundColor: nameColor(p.name) }}>
            {p.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-[16px] text-[#0f2a44] ${p.unread ? "font-extrabold" : "font-semibold"}`}>{p.name}</span>
            <span className="block truncate text-[14px] text-slate-500">{p.lastBody ?? "Sin mensajes"}</span>
          </span>
          {p.lastAt && <span className="shrink-0 text-[12px] text-slate-400">{when(p.lastAt)}</span>}
          {p.unread > 0 && <span className="shrink-0 rounded-full bg-red-600 px-2 text-[12px] font-bold text-white">{p.unread}</span>}
        </button>
      ))}
      {summary && summary.people.length === 0 && <p className="p-6 text-center text-slate-500">No hay más personas activas.</p>}
    </div>
  );

  const meId = summary?.me.id;
  const conversation = (
    <>
      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {messages.length === 0 && <p className="py-10 text-center text-[15px] text-slate-400">Todavía no hay mensajes. ¡Escribe el primero!</p>}
        {messages.map((raw, i) => {
          const m = { ...raw, read: !!other && raw.senderId === meId && Number(raw.id) <= Number(other.otherReadUpTo ?? 0) };
          const mine = m.senderId === meId;
          const showName = !mine && channel === "taller" && (messages[i - 1]?.senderId !== m.senderId || !!m.photo);
          const color = nameColor(m.senderName);
          if (m.deleted) {
            return (
              <div key={m.id} className="flex justify-center">
                <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3.5 py-1.5 text-[13px] italic text-slate-500">
                  <Icon d={P.ban} className="h-4 w-4" /> Mensaje borrado <span className="not-italic text-slate-400">{when(m.createdAt)}</span>
                </span>
              </div>
            );
          }
          const time = (
            <span className={`ml-auto inline-flex shrink-0 items-center gap-1 self-end pl-2 text-[11px] tabular-nums ${mine ? "text-white/70" : "text-slate-400"}`}>
              {when(m.createdAt)}
              {mine && <span aria-label={m.read ? "Leído" : "Enviado"} className={m.read ? "text-sky-300" : ""}>{m.read ? "✓✓" : "✓"}</span>}
            </span>
          );
          return (
            <div key={m.id} className={`group flex items-center gap-2 ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[82%] rounded-2xl ${m.photo ? "p-1.5" : "px-3 py-2"} ${mine ? "rounded-br-md bg-[#0f2a44] text-white" : "rounded-bl-md bg-slate-100 text-[#0f2a44]"}`}>
                {showName && (
                  <span className={`mb-1 inline-block rounded-md px-1.5 py-0.5 text-[12px] font-bold ${m.photo ? "ml-1 mt-0.5" : ""}`} style={{ color, backgroundColor: `${color}1f` }}>{m.senderName}</span>
                )}
                {m.photo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.photo} alt="Foto" onClick={() => setBigPhoto(m.photo)} className="max-h-60 w-full cursor-zoom-in rounded-xl object-cover" />
                )}
                {m.body ? (
                  <p className={`flex flex-wrap items-end justify-between whitespace-pre-wrap break-words text-[15px] leading-snug ${m.photo ? "px-1.5 pt-1" : ""}`}><span>{m.body}</span>{time}</p>
                ) : (
                  <p className="flex justify-end px-1.5 pt-1">{time}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {error && <p className="mx-3 mb-1 rounded-lg bg-red-50 px-3 py-2 text-[14px] font-semibold text-red-600">{error}</p>}
      <div className="flex gap-1.5 overflow-x-auto px-3 pb-2">
        {QUICK.map((q) => (
          <button key={q} type="button" disabled={busy} onClick={() => void send(q)}
            className="shrink-0 rounded-full border border-slate-300 bg-white px-3.5 py-2 text-[14px] font-bold text-[#0f2a44] transition hover:bg-slate-50 active:scale-95 disabled:opacity-50">
            {q}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-2 border-t border-slate-200 p-3" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} aria-label="Enviar una foto" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100">
          <Icon d={P.camera} />
        </button>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden"
          onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { try { await send(text, await compress(f)); } catch (err) { setError(err instanceof Error ? err.message : "No se pudo enviar la foto"); } } }} />
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder={channel === "taller" ? "Mensaje al taller (@nombre)" : "Escribe un mensaje…"}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(text); } }}
          className="max-h-32 min-h-11 flex-1 resize-none rounded-full border border-slate-300 px-4 py-2.5 text-[16px] text-[#0f2a44] outline-none focus:border-[#0f2a44]" />
        <button type="button" onClick={() => void send(text)} disabled={busy || !text.trim()} aria-label="Enviar"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0f2a44] text-white transition disabled:opacity-40 active:scale-95">
          <Icon d={P.send} className="h-5 w-5" />
        </button>
      </div>
    </>
  );

  return (
    <>
      {open && (
        <div className="ds-sheet fixed inset-0 z-[90] flex flex-col bg-white print:hidden lg:inset-auto lg:right-6 lg:top-[84px] lg:h-[min(620px,calc(100vh-110px))] lg:w-[390px] lg:overflow-hidden lg:rounded-2xl lg:border lg:border-slate-200 lg:shadow-2xl"
          style={{ paddingTop: "env(safe-area-inset-top)" }} role="dialog" aria-label="Chat del taller">
          {header}
          {avisos && avisos !== "activos" && avisos !== "no-soportado" && (
            <div className="flex items-start gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3">
              <span aria-hidden className="text-[20px] leading-none">🔔</span>
              <div className="min-w-0 flex-1 text-[14px] text-amber-900">
                {avisos === "pendiente" && <p><b>Activa los avisos</b> para que te suene el móvil cuando te escriban. El móvil te preguntará: pulsa <b>Permitir</b>.</p>}
                {avisos === "bloqueados" && <p><b>Los avisos están bloqueados.</b> Ve a los ajustes del móvil → Notificaciones → esta app (o el navegador) y permítelas.</p>}
                {avisos === "iphone-sin-instalar" && <p><b>En iPhone</b>, para recibir avisos: pulsa Compartir → «Añadir a pantalla de inicio» y abre la app desde ese icono.</p>}
              </div>
              {avisos === "pendiente" && (
                <button type="button" disabled={activando}
                  onClick={async () => { setActivando(true); setAvisos(await activarAvisos().catch(() => "no-soportado" as const)); setActivando(false); }}
                  className="shrink-0 rounded-lg bg-[#0f2a44] px-3 py-2 text-[14px] font-bold text-white disabled:opacity-50">
                  {activando ? "…" : "Activar"}
                </button>
              )}
            </div>
          )}
          {!(tab === "privados" && channel) && tabs}
          {tab === "privados" && !channel ? peopleList : conversation}
        </div>
      )}
      {bigPhoto && (
        <div className="ds-fade fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/80 p-4 lg:p-12" onClick={() => setBigPhoto(null)} role="dialog" aria-label="Foto en grande">
          <div className="relative w-full max-w-5xl rounded-2xl bg-slate-800 p-4 pt-14 shadow-2xl lg:p-6 lg:pt-16" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setBigPhoto(null)} aria-label="Cerrar foto" className="absolute right-3 top-3 rounded-lg p-1.5 text-white/90 hover:bg-white/10"><Icon d={P.close} className="h-7 w-7" /></button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={bigPhoto} alt="Foto" className="mx-auto max-h-[75vh] rounded-lg object-contain" />
          </div>
        </div>
      )}
    </>
  );
}
