'use client';

import Link from "next/link";
import { useEffect, useState } from "react";
import { Empty, I, PageHeader, Shell } from "../components/ds";
import { AvisoUbicacionBloqueada, hora, QuienEsta, SalidaProvisional, textoHorario, useJornada } from "../components/Fichaje";
import { QuienEstaLista } from "../components/QuienEstaLista";
import { useSession } from "../components/useSession";
import { getCorrecciones, type TramoHorario } from "../core/fichajeApi";

/** «08:00 – 16:00» (o «08:00 – 13:00 · 15:00 – 18:00» en jornada partida). */
const horarioTexto = (h: TramoHorario[]) => h.map((t) => `${t.inicio.slice(0, 5)} – ${t.fin.slice(0, 5)}`).join(" · ");
/** «3 h 27 min», «45 min». */
const duracion = (min: number) => {
  const m = Math.max(0, Math.floor(min));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};
const hoyTexto = () => {
  const t = new Date().toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" }).replace(",", "").replace(".", "");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Minutos desde una hora (se actualiza solo cada 20 s). */
function useAhora() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function Pastilla({ icon, children, tono = "text-[#0f2a44]" }: { icon: "calendar" | "clock"; children: React.ReactNode; tono?: string }) {
  return (
    <span className={`mt-4 inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-2.5 text-[19px] font-bold tabular-nums shadow-sm ${tono}`}>
      <I name={icon} className="h-5 w-5" strokeWidth={2.2} />{children}
    </span>
  );
}

function Baldosa({ tono, icon, children, ...rest }: { tono: "amber" | "red" | "green"; icon: "cup" | "logout" | "play"; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = {
    amber: "bg-amber-100 text-amber-800 hover:bg-amber-200/70",
    red: "bg-red-100 text-red-700 hover:bg-red-200/70",
    green: "bg-green-100 text-green-800 hover:bg-green-200/70",
  }[tono];
  return (
    <button type="button" {...rest} className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl px-3 py-5 text-[20px] font-bold transition active:scale-[0.97] disabled:opacity-40 ${cls}`}>
      <I name={icon} className="h-8 w-8" strokeWidth={2.2} />{children}
    </button>
  );
}

/** Fichaje: estado de hoy, fichar (entrada, pausa, salida) y mis registros. Queda en Tolday con la ubicación. */
export default function FichajePage() {
  const j = useJornada(false);
  const { me, fase, busy } = j;
  const now = useAhora();
  const { hasRole } = useSession();
  const oficina = hasRole("Administración") || hasRole("Oficina");
  const admin = hasRole("Administración");

  const minDesde = (iso: string | null | undefined) => (iso ? (now - new Date(iso).getTime()) / 60_000 : 0);
  // Trabajado hoy = desde la entrada, menos las pausas ya hechas.
  const trabajado = minDesde(me?.entrada) - (me?.jornadaHoy?.pausa ?? 0);
  const horario = me?.horario ?? [];

  const tarjeta = {
    sin: "bg-slate-50",
    ausente: "bg-slate-50",
    trabajando: "bg-green-50",
    pausa: "bg-amber-50",
    fin: "bg-sky-50",
  }[fase];

  // Gestión del equipo: accesos de oficina; solicitudes, añadir fichaje e historial, solo Administración.
  const [pendientes, setPendientes] = useState(0);
  useEffect(() => {
    if (!admin) return;
    getCorrecciones(false).then((r) => setPendientes(r.correcciones.length)).catch(() => setPendientes(0));
  }, [admin]);
  const accesos = oficina && (
    <div className={admin ? "" : "lg:hidden"}>
      <p className="mb-3 text-[18px] font-bold text-[#0f2a44]">Gestión del equipo</p>
      {pendientes > 0 && (
        <Link href="/fichaje/correcciones" className="mb-3 flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3.5 text-[17px] font-bold text-amber-900 transition hover:bg-amber-100">
          <I name="alert" className="h-6 w-6 shrink-0" strokeWidth={2.2} />
          <span className="flex-1">{pendientes === 1 ? "1 solicitud pendiente" : `${pendientes} solicitudes pendientes`}</span>
          <I name="chevron" className="h-5 w-5" strokeWidth={2.4} />
        </Link>
      )}
      <div className="grid grid-cols-2 gap-3">
        {[
          { href: "/fichaje/equipo", icon: "user" as const, texto: "Equipo", sub: "Quién está", solo: "lg:hidden" },
          ...(admin ? [{ href: "/fichaje/correcciones", icon: "clipboard" as const, texto: "Solicitudes", sub: "Aprobar o rechazar", solo: "" }] : []),
          ...(admin ? [{ href: "/fichaje/anadir", icon: "plus" as const, texto: "Añadir fichaje", sub: "A otra persona", solo: "" }] : []),
          ...(admin ? [{ href: "/fichaje/historial", icon: "history" as const, texto: "Historial", sub: "Cuándo y dónde", solo: "" }] : []),
          ...(admin ? [{ href: "/ajustes/fichaje", icon: "settings" as const, texto: "Zona", sub: "Dónde se puede fichar", solo: "" }] : []),
        ].map((l) => (
          <Link key={l.href} href={l.href} className={`flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-4 shadow-sm transition hover:bg-slate-50 ${l.solo}`}>
            <I name={l.icon} className="h-7 w-7 text-[#0f2a44]" strokeWidth={1.9} />
            <span className="flex items-center justify-between gap-1 text-[17px] font-bold text-[#0f2a44]">{l.texto}<I name="chevron" className="h-4 w-4 shrink-0" strokeWidth={2.4} /></span>
            <span className="-mt-1.5 text-[13px] text-slate-500">{l.sub}</span>
          </Link>
        ))}
      </div>
    </div>
  );

  return (
    <Shell wide={oficina}>
      <PageHeader title="Fichaje" />
      {!me && !j.error && <Empty>Cargando…</Empty>}
      {j.error && !me && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{j.error}</p>}
      {me && !me.activo && <Empty>El fichaje no está activado.</Empty>}
      {/* La cuenta compartida de oficina no ficha: solo ve el equipo. */}
      {me?.activo && !me.enlazado && !oficina && <Empty>Tu usuario no está enlazado con Tolday. Avisa a Administración.</Empty>}

      <div className={oficina ? "lg:grid lg:grid-cols-[400px_minmax(0,1fr)] lg:items-start lg:gap-12" : ""}>
      <div className="space-y-6">
      {me?.enlazado && (
        <div className="mx-auto max-w-md lg:mx-0">
          <div key={fase} className={`ds-fade rounded-3xl px-6 py-8 text-center transition-colors duration-300 ${tarjeta}`}>
            {fase === "sin" && (
              <>
                <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-slate-200/70">
                  <I name="clock" className="h-11 w-11 text-slate-600" strokeWidth={1.8} />
                </span>
                <p className="mt-4 text-[34px] font-extrabold leading-tight text-[#0f2a44]">Sin fichar</p>
                {horario.length > 0 ? (
                  <>
                    <p className="mt-1 text-[18px] text-slate-600">Horario de hoy</p>
                    <Pastilla icon="calendar">{horarioTexto(horario)}</Pastilla>
                  </>
                ) : <p className="mt-1 text-[18px] text-slate-600">Hoy no tienes horario</p>}
              </>
            )}
            {fase === "ausente" && (
              <>
                <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-slate-200/70">
                  <I name="umbrella" className="h-11 w-11 text-slate-600" strokeWidth={1.8} />
                </span>
                <p className="mt-4 text-[34px] font-extrabold leading-tight text-[#0f2a44]">{me.ausencia}</p>
                <p className="mt-1 text-[18px] text-slate-600">Hoy no hace falta fichar.</p>
              </>
            )}
            {fase === "trabajando" && (
              <>
                <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border-[3px] border-green-600">
                  <I name="play" className="ml-1 h-10 w-10 text-green-600" strokeWidth={2.2} />
                </span>
                <p className="mt-4 text-[34px] font-extrabold leading-tight text-[#0f2a44]">Trabajando</p>
                <p className="mt-1 text-[18px] text-slate-600">Desde las {hora(me.entrada ?? me.desde)}</p>
                <Pastilla icon="clock" tono="text-green-700">{duracion(trabajado)}</Pastilla>
              </>
            )}
            {fase === "pausa" && (
              <>
                <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border-[3px] border-amber-500">
                  <I name="cup" className="h-10 w-10 text-amber-500" strokeWidth={2.2} />
                </span>
                <p className="mt-4 text-[34px] font-extrabold leading-tight text-[#0f2a44]">En pausa</p>
                <p className="mt-1 text-[18px] text-slate-600">Desde las {hora(me.desde)}</p>
                <Pastilla icon="clock" tono="text-amber-700">{duracion(minDesde(me.desde))}</Pastilla>
              </>
            )}
            {fase === "fin" && (
              <>
                <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-green-100">
                  <I name="checkCircle" className="h-11 w-11 text-green-600" strokeWidth={2} />
                </span>
                <p className="mt-4 text-[30px] font-extrabold leading-tight text-[#0f2a44]">Jornada finalizada</p>
                {me.jornadaHoy && (
                  <div className="mx-auto mt-4 max-w-xs space-y-1.5 rounded-2xl bg-white/80 px-5 py-4 text-left text-[18px] text-[#0f2a44]">
                    <p className="flex items-center gap-3"><span className="h-2.5 w-2.5 rounded-full bg-green-600" />Entrada <b className="ml-auto font-semibold tabular-nums">{hora(me.jornadaHoy.entrada)}</b></p>
                    <p className="flex items-center gap-3"><span className="h-2.5 w-2.5 rounded-full bg-red-500" />Salida
                      {me.jornadaHoy.salidaProvisional && <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[12px] font-bold text-amber-800">provisional</span>}
                      <b className="ml-auto font-semibold tabular-nums">{hora(me.jornadaHoy.salida)}</b>
                    </p>
                    <p className="flex items-center gap-2 pt-1 text-[14px] font-semibold text-green-700"><I name="checkCircle" className="h-4 w-4 shrink-0" strokeWidth={2.2} />Guardado en Tolday</p>
                  </div>
                )}
              </>
            )}
          </div>

          {j.estadoGuardado}
          <div className="mt-4">
            {fase === "sin" && (
              <button type="button" disabled={busy} onClick={() => j.act("entrada")}
                className="inline-flex w-full items-center justify-center gap-3 rounded-2xl bg-green-600 px-5 py-5 text-[24px] font-extrabold text-white shadow-sm transition hover:bg-green-700 active:scale-[0.98] disabled:opacity-40">
                <I name="play" className="h-7 w-7" strokeWidth={2.4} />Entrar
              </button>
            )}
            {fase === "trabajando" && (
              <div className="grid grid-cols-2 gap-3">
                <Baldosa tono="amber" icon="cup" disabled={busy} onClick={() => j.act("pausa")}>Pausa</Baldosa>
                <Baldosa tono="red" icon="logout" disabled={busy} onClick={j.pedirSalida}>Salir</Baldosa>
              </div>
            )}
            {fase === "pausa" && (
              <div className="grid grid-cols-2 gap-3">
                <Baldosa tono="green" icon="play" disabled={busy} onClick={() => j.act("vuelta")}>Volver</Baldosa>
                <Baldosa tono="red" icon="logout" disabled={busy} onClick={j.pedirSalida}>Salir</Baldosa>
              </div>
            )}
            {fase === "fin" && me.jornadaHoy?.salidaProvisional && <SalidaProvisional />}
            {fase === "fin" && (
              <button type="button" disabled={busy} onClick={() => j.act("entrada")}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-slate-300 bg-white px-5 py-3.5 text-[19px] font-bold text-[#0f2a44] transition active:scale-[0.97] disabled:opacity-40">
                <I name="play" className="h-6 w-6" strokeWidth={2.2} />Abrir otro tramo
              </button>
            )}
          </div>

          {j.error && <p className="mt-3 text-[16px] font-semibold text-red-600">{j.error}</p>}
          {j.ubicacionBloqueada && fase !== "fin" && <AvisoUbicacionBloqueada />}

          {/* Hoy → mis registros */}
          <Link href="/fichaje/horas" className="mt-4 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm transition hover:bg-slate-50">
            <I name="calendar" className="h-7 w-7 shrink-0 text-[#0f2a44]" strokeWidth={1.9} />
            <span className="flex-1">
              <span className="block text-[17px] font-bold text-[#0f2a44]">Hoy</span>
              <span className="block text-[14px] text-slate-500">{hoyTexto()}</span>
            </span>
            {horario.length > 0 && <span className="whitespace-nowrap rounded-xl bg-slate-100 px-3 py-1.5 text-[15px] font-semibold tabular-nums text-[#0f2a44]">{textoHorario(horario)}</span>}
            <I name="chevron" className="h-5 w-5 shrink-0 text-slate-500" strokeWidth={2.2} />
          </Link>
          <Link href="/fichaje/horas" className="mt-3 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm transition hover:bg-slate-50">
            <I name="list" className="h-7 w-7 shrink-0 text-[#0f2a44]" strokeWidth={1.9} />
            <span className="flex-1 text-[17px] font-bold text-[#0f2a44]">Mis registros</span>
            <I name="chevron" className="h-5 w-5 shrink-0 text-slate-500" strokeWidth={2.2} />
          </Link>

          <p className="mt-5 text-[14px] text-slate-500">
            Se guarda en Tolday (registro oficial de jornada) con tu ubicación en el momento de fichar.
            {me.zonaRadio ? ` Solo se puede fichar en el taller (a menos de ${me.zonaRadio} m).` : ""}
          </p>
        </div>
      )}
      {oficina && (
        <div className={`mx-auto max-w-md lg:mx-0 lg:border-0 lg:pt-0 ${me?.enlazado ? "border-t border-slate-200 pt-6" : ""}`}>
          {accesos}
          {/* Móvil: resumen de quién está; en el ordenador va la lista completa a la derecha. */}
          <div className="lg:hidden"><QuienEsta /></div>
        </div>
      )}
      </div>
      {oficina && (
        <div className="hidden lg:block">
          <h2 className="mb-4 text-[28px] font-extrabold tracking-tight text-[#0f2a44]">Quién está</h2>
          <QuienEstaLista />
        </div>
      )}
      </div>
      {j.dialogos}
    </Shell>
  );
}
