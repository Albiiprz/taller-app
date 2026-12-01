'use client';

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, I, Sheet, Toast, type IconName } from "./ds";
import {
  avisarProblemaFichaje, fichar, getEquipoFichaje, getMiFichaje, pedirUbicacion,
  type AccionFichaje, type MiFichaje, type PersonaFichaje, type TramoHorario, type Ubicacion,
} from "../core/fichajeApi";

export const hora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "");
const sinCero = (t: string) => (t.startsWith("0") ? t.slice(1) : t);
const corta = (t: string) => (t.endsWith(":00") ? String(Number(t.slice(0, 2))) : t);
export const textoHorario = (h: TramoHorario[]) => h.map((t) => `${corta(t.inicio)}–${corta(t.fin)}`).join(" y ") + " h";
/** «8:00 – 16:00»: del principio al final del horario de hoy. */
export const rangoHorario = (h: TramoHorario[]) => (h.length ? `${sinCero(h[0]!.inicio)} – ${sinCero(h[h.length - 1]!.fin)}` : "");
const minutos = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const ahoraMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

/** sin = aún no ha fichado · trabajando · pausa · fin = ya terminó hoy · ausente = vacaciones, baja… */
export type Fase = "sin" | "trabajando" | "pausa" | "fin" | "ausente";
export function faseDe(me: MiFichaje | null): Fase {
  if (!me) return "sin";
  if (me.estado === "working") return "trabajando";
  if (me.estado === "break") return "pausa";
  if (me.hoyFichado) return "fin";
  if (me.ausencia) return "ausente";
  return "sin";
}

/** Ventana centrada (confirmar salida, problema de ubicación). */
function Dialogo({ open, onClose, icon, iconClass, title, text, children }: {
  open: boolean; onClose: () => void; icon: IconName; iconClass: string; title: string; text: string; children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="ds-fade fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-5" onClick={onClose}>
      <div role="dialog" aria-label={title} className="ds-sheet relative w-full max-w-sm rounded-2xl bg-white px-6 pb-6 pt-8 text-center shadow-xl" onClick={(e) => e.stopPropagation()}>
        <button type="button" aria-label="Cerrar" onClick={onClose} className="absolute right-3 top-3 rounded-lg p-2 text-slate-500 hover:bg-slate-100">
          <I name="close" className="h-6 w-6" strokeWidth={2.2} />
        </button>
        <I name={icon} className={`mx-auto h-14 w-14 ${iconClass}`} strokeWidth={2} />
        <p className="mt-3 text-[24px] font-extrabold leading-tight text-[#0f2a44]">{title}</p>
        <p className="mt-2 text-[17px] text-slate-600">{text}</p>
        <div className="mt-6 space-y-3">{children}</div>
      </div>
    </div>
  );
}

/** Botón grande de fichar con su color. */
export function BotonFichar({ tono, icon, children, ...rest }: {
  tono: "navy" | "green" | "amber" | "red"; icon?: IconName; children: React.ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = {
    navy: "bg-[#0f2a44] text-white hover:bg-[#163a5c]",
    green: "bg-green-600 text-white hover:bg-green-700",
    amber: "border-2 border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100",
    red: "border-2 border-red-300 bg-red-50 text-red-600 hover:bg-red-100",
  }[tono];
  return (
    <button type="button" {...rest} className={`inline-flex w-full items-center justify-center gap-3 rounded-xl px-5 py-4 text-[21px] font-bold transition active:scale-[0.97] disabled:opacity-40 ${cls} ${rest.className ?? ""}`}>
      {icon && <I name={icon} className="h-7 w-7" strokeWidth={2.2} />}
      {children}
    </button>
  );
}

/**
 * Todo lo de fichar: estado, ubicación, confirmación de salida, problema de GPS y la
 * pregunta al abrir la app. La usan la tarjeta «Jornada» y la pantalla «Mi jornada».
 */
export function useJornada(preguntarAlEntrar = false) {
  const [me, setMe] = useState<MiFichaje | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [pregunta, setPregunta] = useState(false);
  const [confirmarSalida, setConfirmarSalida] = useState(false);
  const [sinGps, setSinGps] = useState<AccionFichaje | null>(null);
  const [ubicacionBloqueada, setUbicacionBloqueada] = useState(false);
  /** «Guardado en Tolday · 15:32» tras fichar bien. */
  const [guardado, setGuardado] = useState<{ hora: string; conUbicacion: boolean } | null>(null);
  /** El fichaje NO se ha guardado: qué se intentó y por qué. */
  const [fallo, setFallo] = useState<{ accion: AccionFichaje; mensaje: string } | null>(null);

  const load = useCallback(async () => {
    try { setMe(await getMiFichaje()); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "No pude ver tu fichaje."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // La ubicación se pide sola al abrir la app (el móvil pregunta una única vez).
  useEffect(() => {
    if (!me?.enlazado || typeof navigator === "undefined" || !navigator.geolocation) return;
    let cancel = false;
    const revisar = async () => {
      try {
        const perm = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
        if (cancel) return;
        if (perm?.state === "denied") { setUbicacionBloqueada(true); return; }
        if (perm?.state === "prompt" || !perm) await pedirUbicacion();
        if (perm) perm.onchange = () => setUbicacionBloqueada(perm.state === "denied");
      } catch { /* navegadores sin Permissions API: se pedirá al fichar */ }
    };
    void revisar();
    return () => { cancel = true; };
  }, [me?.enlazado]);

  // Al abrir la app: si es su horario y todavía no ha fichado hoy, se le pregunta (una vez al día).
  useEffect(() => {
    if (!preguntarAlEntrar || !me?.enlazado || faseDe(me) !== "sin" || !me.horario.length) return;
    const now = ahoraMin();
    if (now < minutos(me.horario[0]!.inicio) - 60 || now >= minutos(me.horario[me.horario.length - 1]!.fin)) return;
    const key = `fichaje-pregunta-${new Date().toISOString().slice(0, 10)}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch { /* ignore */ }
    setPregunta(true);
  }, [preguntarAlEntrar, me]);

  function flash(msg: string) { setToast(msg); setTimeout(() => setToast(""), 3500); }

  async function ejecutar(accion: AccionFichaje, ubicacion: Ubicacion | null) {
    setBusy(true);
    setError("");
    setFallo(null);
    try {
      setMe(await fichar(accion, ubicacion));
      setGuardado({ hora: hora(new Date().toISOString()), conUbicacion: Boolean(ubicacion) });
      flash("Guardado en Tolday.");
      setPregunta(false);
      setConfirmarSalida(false);
      setSinGps(null);
    } catch (e) {
      setGuardado(null);
      setSinGps(null);
      setPregunta(false);
      setFallo({ accion, mensaje: e instanceof Error ? e.message : "Tolday no ha respondido." });
    } finally {
      setBusy(false);
    }
  }

  /** Fichar: primero la ubicación; si el móvil no la da, se pregunta qué hacer. */
  async function act(accion: AccionFichaje) {
    setError("");
    setFallo(null);
    setBusy(true);
    const ubicacion = await pedirUbicacion();
    setBusy(false);
    if (!ubicacion) { setSinGps(accion); return; }
    await ejecutar(accion, ubicacion);
  }

  async function avisarAdmin() {
    try {
      await avisarProblemaFichaje();
      setSinGps(null);
      flash("Aviso enviado a Administración.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo avisar.");
    }
  }

  const dialogos = (
    <>
      <Sheet open={pregunta} title="¿Fichas la entrada?" onClose={() => setPregunta(false)}>
        <p className="text-[18px] text-slate-700">
          Todavía no has fichado hoy.{me?.horario.length ? <> Tu horario: <b>{textoHorario(me.horario)}</b>.</> : null}
        </p>
        <p className="mt-2 text-[15px] text-slate-500">Se guardará tu ubicación en este momento.</p>
        <div className="mt-5 space-y-2">
          <BotonFichar tono="green" icon="play" disabled={busy} onClick={() => void act("entrada")}>Fichar entrada</BotonFichar>
          <Button full kind="outline" onClick={() => setPregunta(false)}>Ahora no</Button>
        </div>
        {error && <p className="mt-3 text-[15px] font-semibold text-red-600">{error}</p>}
      </Sheet>

      <Dialogo open={confirmarSalida} onClose={() => setConfirmarSalida(false)} icon="logout" iconClass="text-red-600"
        title="¿Fichar la salida?" text="Se cerrará tu jornada de hoy.">
        <button type="button" disabled={busy} onClick={() => { setConfirmarSalida(false); void act("salida"); }}
          className="w-full rounded-xl bg-red-600 px-5 py-4 text-[20px] font-bold text-white transition hover:bg-red-700 active:scale-[0.97] disabled:opacity-40">
          Sí, fichar salida
        </button>
        <Button full kind="outline" onClick={() => setConfirmarSalida(false)}>Cancelar</Button>
      </Dialogo>

      <Dialogo open={Boolean(sinGps)} onClose={() => setSinGps(null)} icon="pin" iconClass="text-sky-600"
        title="No se ha podido obtener tu ubicación"
        text={me?.zonaRadio ? "Revisa el GPS o la conexión. Solo se puede fichar en el taller." : "Revisa el GPS o la conexión."}>
        {me?.zonaRadio ? (
          <Button full icon="pin" disabled={busy} onClick={() => { const a = sinGps; setSinGps(null); if (a) void act(a); }}>Volver a intentarlo</Button>
        ) : (
          <Button full icon="pin" disabled={busy} onClick={() => { if (sinGps) void ejecutar(sinGps, null); }}>Fichar de todas formas</Button>
        )}
        <Button full kind="outline" icon="chat" onClick={() => void avisarAdmin()}>Avisar a administración</Button>
        <button type="button" onClick={() => setSinGps(null)} className="w-full py-2 text-[17px] font-semibold text-[#0f2a44]">Cancelar</button>
        {error && <p className="text-[15px] font-semibold text-red-600">{error}</p>}
      </Dialogo>

      <Toast message={toast} />
    </>
  );

  const estadoGuardado = (
    <>
      {fallo && (
        <div role="alert" className="ds-fade mt-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-left">
          <p className="flex items-center gap-2 text-[17px] font-extrabold text-red-700"><I name="alert" className="h-5 w-5 shrink-0" strokeWidth={2.2} />NO se ha guardado tu fichaje</p>
          <p className="mt-1 text-[15px] text-red-800">{fallo.mensaje}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => { const a = fallo.accion; setFallo(null); if (a === "salida") setConfirmarSalida(true); else void act(a); }}
              className="rounded-lg bg-red-600 px-3 py-2.5 text-[16px] font-bold text-white active:scale-[0.97] disabled:opacity-40">Reintentar</button>
            <Link href="/fichaje/horas" className="rounded-lg border border-red-300 bg-white px-3 py-2.5 text-center text-[16px] font-bold text-red-700">Pedir corrección</Link>
          </div>
          <p className="mt-2 text-[13px] text-red-700">Si no se arregla, pide una corrección con la hora real o avisa a Administración.</p>
        </div>
      )}
      {!fallo && guardado && faseDe(me) !== "fin" && (
        <p className="ds-fade mt-3 flex items-center gap-1.5 text-[15px] font-semibold text-green-700">
          <I name="checkCircle" className="h-5 w-5 shrink-0" strokeWidth={2.2} />
          Guardado en Tolday · {guardado.hora}{guardado.conUbicacion ? "" : " · sin ubicación"}
        </p>
      )}
    </>
  );

  return {
    me, fase: faseDe(me), busy, error, ubicacionBloqueada, dialogos, estadoGuardado,
    act: (a: AccionFichaje) => void act(a),
    pedirSalida: () => { setError(""); setConfirmarSalida(true); },
  };
}

/** La salida la cerró la app sola porque no se fichó: hay que revisarla. */
export function SalidaProvisional() {
  return (
    <div className="mb-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-left">
      <p className="text-[16px] font-bold text-amber-900">Salida provisional · pendiente de revisión</p>
      <p className="mt-0.5 text-[14px] text-amber-900">No fichaste la salida y la app cerró tu jornada. Pon la hora real.</p>
      <Link href="/fichaje/horas" className="mt-2 inline-flex items-center gap-1 text-[15px] font-bold text-amber-900 underline underline-offset-4">
        Corregir mi salida <I name="chevron" className="h-4 w-4" strokeWidth={2.4} />
      </Link>
    </div>
  );
}

export function AvisoUbicacionBloqueada() {
  return (
    <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[14px] text-amber-800">
      La ubicación está bloqueada para esta app. Se arregla una sola vez: en el navegador, toca el candado junto a la dirección → Permisos → Ubicación → Permitir.
    </p>
  );
}

/**
 * Tarjeta «Jornada» de la pantalla principal: sin iniciar, trabajando, en pausa o
 * finalizada. Al pulsarla se abre «Mi jornada». Queda registrado en Tolday con la ubicación.
 */
export function FichajeCard({ preguntarAlEntrar = false }: { preguntarAlEntrar?: boolean }) {
  const j = useJornada(preguntarAlEntrar);
  const { me, fase, busy } = j;

  if (!me && !j.error) return null;
  if (me && !me.activo) return null;
  if (!me?.enlazado) {
    return (
      <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
        <p className="text-[20px] font-extrabold text-[#0f2a44]">Jornada</p>
        <p className="mt-1 text-[16px] text-slate-600">{me ? "Tu usuario no está enlazado con Tolday. Avisa a Administración." : j.error}</p>
      </div>
    );
  }

  const tono = {
    sin: "border-slate-200 bg-slate-50",
    ausente: "border-slate-200 bg-slate-50",
    trabajando: "border-green-200 bg-green-50",
    pausa: "border-amber-200 bg-amber-50",
    fin: "border-green-100 bg-green-50/60",
  }[fase];
  const icono =
    fase === "trabajando" ? <span className="h-6 w-6 rounded-full bg-green-600 shadow-[0_0_0_6px_rgba(22,163,74,0.15)]" />
    : fase === "pausa" ? <span className="h-6 w-6 rounded-full bg-amber-500 shadow-[0_0_0_6px_rgba(245,158,11,0.18)]" />
    : fase === "fin" ? <I name="checkCircle" className="h-11 w-11 text-green-600" strokeWidth={2} />
    : <I name={fase === "ausente" ? "umbrella" : "clock"} className="h-11 w-11 text-slate-500" strokeWidth={1.8} />;
  const sub =
    fase === "trabajando" ? `Trabajando desde ${hora(me.entrada ?? me.desde)}`
    : fase === "pausa" ? `En pausa desde ${hora(me.desde)}`
    : fase === "fin" ? (me.jornadaHoy ? `${hora(me.jornadaHoy.entrada)} – ${hora(me.jornadaHoy.salida)}` : "Hasta mañana")
    : fase === "ausente" ? `Hoy: ${me.ausencia}. No hace falta fichar.`
    : "Sin iniciar";

  return (
    <div className={`ds-fade mt-4 rounded-2xl border p-4 transition-colors duration-300 ${tono}`}>
      <Link href="/fichaje" className="flex items-center gap-4" aria-label="Abrir mi jornada">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center">{icono}</span>
        <span className="h-11 w-px shrink-0 bg-slate-300" />
        <span className="min-w-0 flex-1">
          <span className="block text-[23px] font-extrabold leading-tight text-[#0f2a44]">{fase === "fin" ? "Jornada finalizada" : "Jornada"}</span>
          <span className="block text-[17px] text-slate-700">{sub}</span>
        </span>
      </Link>

      <div className="mt-4">
        {fase === "sin" && <BotonFichar tono="green" icon="play" disabled={busy} onClick={() => j.act("entrada")}>Fichar entrada</BotonFichar>}
        {fase === "trabajando" && (
          <div className="grid grid-cols-2 gap-3">
            <button type="button" disabled={busy} onClick={() => j.act("pausa")}
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border-2 border-slate-300 bg-white px-2 py-3.5 text-[18px] font-bold text-[#0f2a44] transition active:scale-[0.97] disabled:opacity-40">
              <I name="cup" className="h-6 w-6" strokeWidth={2.1} />Pausa
            </button>
            <button type="button" disabled={busy} onClick={j.pedirSalida}
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border-2 border-red-300 bg-white px-2 py-3.5 text-[18px] font-bold text-red-600 transition active:scale-[0.97] disabled:opacity-40">
              <I name="logout" className="h-6 w-6" strokeWidth={2.1} />Fichar salida
            </button>
          </div>
        )}
        {fase === "pausa" && (
          <>
            <BotonFichar tono="navy" icon="play" disabled={busy} onClick={() => j.act("vuelta")}>Volver de la pausa</BotonFichar>
            <button type="button" disabled={busy} onClick={j.pedirSalida} className="mt-3 block w-full text-center text-[17px] font-semibold text-[#0f2a44] underline underline-offset-4">
              Finalizar jornada
            </button>
          </>
        )}
        {fase === "fin" && (
          <>
            {me.jornadaHoy?.salidaProvisional && <SalidaProvisional />}
            <div className="flex items-center justify-between gap-3">
              <Link href="/fichaje/horas" className="flex items-center gap-1 text-[18px] font-semibold text-[#0f2a44] underline underline-offset-4">
                Ver registro <I name="chevron" className="h-5 w-5" strokeWidth={2.4} />
              </Link>
              <button type="button" disabled={busy} onClick={() => j.act("entrada")}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-[15px] font-bold text-[#0f2a44] active:scale-[0.97] disabled:opacity-40">
                Abrir otro tramo
              </button>
            </div>
          </>
        )}
      </div>

      {j.estadoGuardado}
      {j.ubicacionBloqueada && fase !== "fin" && <AvisoUbicacionBloqueada />}
      {j.error && <p className="mt-3 text-[15px] font-semibold text-red-600">{j.error}</p>}
      {j.dialogos}
    </div>
  );
}

/** Texto y color de cada persona en «Quién está». */
export function estadoPersona(p: PersonaFichaje) {
  if (p.estado === "working") return { texto: "Trabajando", sub: `Desde ${hora(p.entrada ?? p.desde)}`, punto: "bg-green-600", pill: "bg-green-50 text-green-800" };
  if (p.estado === "break") return { texto: "En pausa", sub: `Desde ${hora(p.desde)}`, punto: "bg-amber-500", pill: "bg-amber-50 text-amber-800" };
  return { texto: "Fuera", sub: p.hoyFichado ? "Jornada terminada" : "Sin fichar hoy", punto: "bg-slate-300", pill: "bg-slate-100 text-slate-600" };
}

/** Foto de la persona (o su inicial) con un punto del color de su estado. */
export function FotoPersona({ p, size = "h-11 w-11" }: { p: PersonaFichaje; size?: string }) {
  const e = estadoPersona(p);
  const ini = (p.nombre.trim()[0] ?? "?").toUpperCase();
  return (
    <span className={`relative inline-flex shrink-0 ${size}`}>
      {p.foto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.foto} alt="" className={`${size} rounded-full object-cover`} />
      ) : (
        <span className={`flex ${size} items-center justify-center rounded-full bg-slate-100 text-[17px] font-bold text-[#0f2a44]`}>{ini}</span>
      )}
      <span className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white ${e.punto}`} />
    </span>
  );
}

const ORDEN_ESTADO: Record<PersonaFichaje["estado"], number> = { working: 0, break: 1, out: 2 };

/** Quién está: todas las personas hacia abajo, con su foto; primero las que están dentro. */
export function QuienEsta() {
  const [personas, setPersonas] = useState<PersonaFichaje[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => getEquipoFichaje().then((r) => { if (alive) setPersonas(r.activo ? r.personas : []); }).catch(() => { if (alive) setPersonas([]); });
    void load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  if (!personas || personas.length === 0) return null;
  const dentro = personas.filter((p) => p.estado !== "out");
  const trabajando = dentro.filter((p) => p.estado === "working").length;
  const pausa = dentro.length - trabajando;
  const resumen = [`${trabajando} trabajando`, pausa ? `${pausa} en pausa` : "", `${personas.length - dentro.length} fuera`].filter(Boolean).join(" · ");
  const lista = [...personas].sort((a, b) => ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado] || a.nombre.localeCompare(b.nombre));
  return (
    <Link href="/fichaje/equipo" className="mt-4 block rounded-2xl border border-slate-200 px-5 py-4 transition hover:bg-slate-50">
      <p className="text-[18px] font-bold leading-tight text-[#0f2a44]">Quién está</p>
      <p className="text-[14px] text-slate-500">{resumen}</p>
      <ul className="mt-3 space-y-2.5">
        {lista.map((p) => {
          const e = estadoPersona(p);
          return (
            <li key={p.id} className={`flex items-center gap-3 ${p.estado === "out" ? "opacity-55" : ""}`}>
              <FotoPersona p={p} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px] font-bold text-[#0f2a44]">{p.nombre}</span>
                <span className="block truncate text-[13px] text-slate-500">{p.estado === "out" ? e.sub : `${e.texto} · ${e.sub.toLowerCase()}`}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <span className="mt-3 flex items-center justify-end text-[15px] font-bold text-[#0f2a44]">Ver todos<I name="chevron" className="h-4 w-4" strokeWidth={2.4} /></span>
    </Link>
  );
}
