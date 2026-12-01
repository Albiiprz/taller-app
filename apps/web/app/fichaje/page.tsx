'use client';

import Link from "next/link";
import { Empty, I, PageHeader, Shell } from "../components/ds";
import { AvisoUbicacionBloqueada, BotonFichar, hora, QuienEsta, rangoHorario, SalidaProvisional, textoHorario, useJornada } from "../components/Fichaje";
import { useSession } from "../components/useSession";

/** Mi jornada: fichar entrada, pausa y salida en grande (queda en Tolday con la ubicación). */
export default function MiJornadaPage() {
  const j = useJornada(false);
  const { me, fase, busy } = j;
  const { hasRole } = useSession();
  const oficina = hasRole("Administración") || hasRole("Oficina");
  const admin = hasRole("Administración");

  const tarjeta = {
    sin: "bg-slate-100",
    ausente: "bg-slate-100",
    trabajando: "bg-green-100/70",
    pausa: "bg-amber-100/70",
    fin: "bg-sky-50",
  }[fase];

  return (
    <Shell>
      <PageHeader title="Fichaje" subtitle="Mi jornada" />
      {!me && !j.error && <Empty>Cargando…</Empty>}
      {j.error && !me && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{j.error}</p>}
      {me && !me.activo && <Empty>El fichaje no está activado.</Empty>}
      {me?.activo && !me.enlazado && <Empty>Tu usuario no está enlazado con Tolday. Avisa a Administración.</Empty>}

      {me?.enlazado && (
        <div className="mx-auto max-w-md">
          <div key={fase} className={`ds-fade rounded-3xl px-6 py-8 text-center transition-colors duration-300 ${tarjeta}`}>
            {fase === "sin" && (
              <>
                <I name="calendar" className="mx-auto h-14 w-14 text-slate-500" strokeWidth={1.8} />
                <p className="mt-3 text-[18px] text-slate-600">Hoy</p>
                {me.horario.length > 0 && <p className="text-[18px] text-slate-600">{rangoHorario(me.horario)}</p>}
                <p className="mt-1 text-[38px] font-extrabold leading-tight text-[#0f2a44]">Sin fichar</p>
              </>
            )}
            {fase === "ausente" && (
              <>
                <I name="umbrella" className="mx-auto h-14 w-14 text-slate-500" strokeWidth={1.8} />
                <p className="mt-3 text-[18px] text-slate-600">Hoy</p>
                <p className="mt-1 text-[38px] font-extrabold leading-tight text-[#0f2a44]">{me.ausencia}</p>
                <p className="mt-1 text-[17px] text-slate-600">No hace falta fichar.</p>
              </>
            )}
            {fase === "trabajando" && (
              <>
                <I name="clock" className="mx-auto h-16 w-16 text-green-600" strokeWidth={2} />
                <p className="mt-3 text-[38px] font-extrabold leading-tight text-[#0f2a44]">Trabajando</p>
                <p className="text-[19px] text-slate-700">Desde las {hora(me.entrada ?? me.desde)}</p>
              </>
            )}
            {fase === "pausa" && (
              <>
                <I name="cup" className="mx-auto h-16 w-16 text-amber-500" strokeWidth={2} />
                <p className="mt-3 text-[38px] font-extrabold leading-tight text-[#0f2a44]">En pausa</p>
                <p className="text-[19px] text-slate-700">Desde las {hora(me.desde)}</p>
              </>
            )}
            {fase === "fin" && (
              <>
                <I name="checkCircle" className="mx-auto h-16 w-16 text-green-600" strokeWidth={2} />
                <p className="mt-3 text-[32px] font-extrabold leading-tight text-[#0f2a44]">Jornada finalizada</p>
                {me.jornadaHoy && (
                  <div className="mx-auto mt-4 max-w-xs space-y-2 rounded-2xl bg-white/70 px-5 py-4 text-left text-[20px] text-[#0f2a44]">
                    <p className="flex items-center gap-3"><I name="login" className="h-6 w-6 shrink-0" strokeWidth={2} />Entrada: <b className="font-semibold">{hora(me.jornadaHoy.entrada)}</b></p>
                    <p className="flex items-center gap-3"><I name="logout" className="h-6 w-6 shrink-0" strokeWidth={2} />Salida: <b className="font-semibold">{hora(me.jornadaHoy.salida)}</b>{me.jornadaHoy.salidaProvisional && <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[13px] font-bold text-amber-800">provisional</span>}</p>
                    <p className="flex items-center gap-2 pt-1 text-[14px] font-semibold text-green-700"><I name="checkCircle" className="h-4 w-4 shrink-0" strokeWidth={2.2} />Guardado en Tolday</p>
                  </div>
                )}
              </>
            )}
          </div>

          {j.estadoGuardado}
          <div className="mt-5 space-y-3">
            {fase === "sin" && <BotonFichar tono="green" icon="play" disabled={busy} onClick={() => j.act("entrada")}>Fichar entrada</BotonFichar>}
            {fase === "fin" && me.jornadaHoy?.salidaProvisional && <SalidaProvisional />}
            {fase === "fin" && (
              <button type="button" disabled={busy} onClick={() => j.act("entrada")}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border-2 border-slate-300 bg-white px-5 py-3.5 text-[19px] font-bold text-[#0f2a44] transition active:scale-[0.97] disabled:opacity-40">
                <I name="play" className="h-6 w-6" strokeWidth={2.2} />Abrir otro tramo
              </button>
            )}
            {fase === "trabajando" && (
              <>
                <BotonFichar tono="amber" icon="cup" disabled={busy} onClick={() => j.act("pausa")}>Pausa</BotonFichar>
                <BotonFichar tono="red" icon="logout" disabled={busy} onClick={j.pedirSalida}>Fichar salida</BotonFichar>
              </>
            )}
            {fase === "pausa" && (
              <>
                <BotonFichar tono="green" icon="play" disabled={busy} onClick={() => j.act("vuelta")}>Volver al trabajo</BotonFichar>
                <BotonFichar tono="red" icon="logout" disabled={busy} onClick={j.pedirSalida}>Fichar salida</BotonFichar>
              </>
            )}
            <Link href="/fichaje/horas" className="flex items-center gap-3 rounded-2xl border border-slate-300 px-5 py-4 text-[19px] font-semibold text-[#0f2a44] transition hover:bg-slate-50">
              <I name="calendar" className="h-7 w-7 shrink-0" strokeWidth={1.9} />
              <span className="flex-1">Ver mis fichajes</span>
              <I name="chevron" className="h-6 w-6" strokeWidth={2.2} />
            </Link>
          </div>

          {j.error && <p className="mt-3 text-[16px] font-semibold text-red-600">{j.error}</p>}
          {j.ubicacionBloqueada && fase !== "fin" && <AvisoUbicacionBloqueada />}

          <div className="mt-5 space-y-1 text-[15px] text-slate-500">
            {me.horario.length > 0 && (
              <p>
                Tu horario hoy: <b className="font-semibold text-slate-700">{textoHorario(me.horario)}</b>
                {(fase === "trabajando" || fase === "pausa") && <> · recuerda fichar la salida a las {me.horario[me.horario.length - 1]!.fin}</>}
              </p>
            )}
            <p>
              Se guarda en Tolday (registro oficial de jornada) con tu ubicación en el momento de fichar.
              {me.zonaRadio ? ` Solo se puede fichar en el taller (a menos de ${me.zonaRadio} m).` : ""}
            </p>
          </div>
        </div>
      )}
      {oficina && (
        <div className="mx-auto mt-10 max-w-md border-t border-slate-200 pt-2">
          <QuienEsta />
          {admin && [
            { href: "/fichaje/correcciones", icon: "clipboard" as const, texto: "Correcciones pendientes" },
            { href: "/ajustes/fichaje", icon: "settings" as const, texto: "Dónde se puede fichar" },
          ].map((l) => (
            <Link key={l.href} href={l.href} className="mt-3 flex items-center gap-3 rounded-2xl border border-slate-300 px-5 py-4 text-[17px] font-semibold text-[#0f2a44] transition hover:bg-slate-50">
              <I name={l.icon} className="h-6 w-6 shrink-0" strokeWidth={1.9} />
              <span className="flex-1">{l.texto}</span>
              <I name="chevron" className="h-5 w-5" strokeWidth={2.2} />
            </Link>
          ))}
        </div>
      )}
      {j.dialogos}
    </Shell>
  );
}
