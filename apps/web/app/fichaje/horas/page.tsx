'use client';

import { useCallback, useEffect, useState } from "react";
import { Button, Empty, Field, I, inputCls, PageHeader, Sheet, Shell, Toast } from "../../components/ds";
import {
  getMisHoras, pedirCorreccion, textoMinutos, TEXTO_ACCION,
  type AccionFichaje, type Correccion, type DiaHoras, type MisHoras,
} from "../../core/fichajeApi";

const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "");
const diaTexto = (ymd: string) => {
  const t = new Date(`${ymd}T12:00:00`).toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const mesTexto = (m: string) => {
  const t = new Date(`${m}-01T12:00:00`).toLocaleDateString("es-ES", { month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const moverMes = (m: string, n: number) => {
  const d = new Date(`${m}-01T12:00:00`);
  d.setMonth(d.getMonth() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const ESTADO: Record<Correccion["estado"], { t: string; c: string }> = {
  pending: { t: "Pendiente", c: "bg-amber-50 text-amber-800" },
  approved: { t: "Aprobada", c: "bg-green-50 text-green-800" },
  rejected: { t: "Rechazada", c: "bg-red-50 text-red-700" },
  cancelled: { t: "Anulada", c: "bg-slate-100 text-slate-500" },
};

/** Mis registros: mis fichajes por semana o por mes, tiempo trabajado y saldo; pedir que se corrija un día. */
export default function MisHorasPage() {
  const [mes, setMes] = useState<string | undefined>(undefined);
  const [vista, setVista] = useState<"semana" | "mes">("semana");
  const [data, setData] = useState<MisHoras | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [corrigiendo, setCorrigiendo] = useState<DiaHoras | null>(null);
  const VACIO: Record<AccionFichaje, string> = { entrada: "", pausa: "", vuelta: "", salida: "" };
  const [orig, setOrig] = useState<Record<AccionFichaje, string>>(VACIO);
  const [horas, setHoras] = useState<Record<AccionFichaje, string>>(VACIO);
  const [verPausa, setVerPausa] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorForm, setErrorForm] = useState("");

  const load = useCallback(async () => {
    try { setData(await getMisHoras(mes)); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "No pude cargar tus horas."); }
  }, [mes]);
  useEffect(() => { void load(); }, [load]);

  function abrir(d: DiaHoras) {
    setCorrigiendo(d);
    const o = { entrada: hora(d.entrada), pausa: "", vuelta: "", salida: hora(d.salida) };
    setOrig(o);
    setHoras(o);
    setVerPausa(false);
    setMotivo("");
    setErrorForm("");
  }

  const cambios = (Object.keys(TEXTO_ACCION) as AccionFichaje[])
    .filter((k) => horas[k] && horas[k] !== orig[k])
    .map((k) => ({ tipo: k, hora: horas[k] }));

  async function enviar() {
    if (!corrigiendo) return;
    setBusy(true);
    setErrorForm("");
    try {
      await pedirCorreccion({ fecha: corrigiendo.fecha, cambios, motivo });
      setCorrigiendo(null);
      setToast("Corrección enviada. Te avisaremos cuando la revisen.");
      setTimeout(() => setToast(""), 3500);
      void load();
    } catch (e) {
      setErrorForm(e instanceof Error ? e.message : "No se pudo enviar.");
    } finally {
      setBusy(false);
    }
  }

  const actual = data?.mes ?? mes;
  const esMesActual = data?.hoy ? data.mes === data.hoy.slice(0, 7) : true;
  const semana = vista === "semana" && esMesActual;
  // La semana, de lunes a hoy; el mes, del más reciente al más antiguo.
  const dias = semana
    ? (data?.dias ?? []).filter((d) => d.fecha >= (data?.lunes ?? "")).reverse()
    : (data?.dias ?? []).filter((d) => d.fecha.startsWith(actual ?? ""));
  // Si Tolday aún no ha calculado un día ya cerrado, se calcula con la entrada, la salida y la pausa.
  const minutosDe = (d: DiaHoras) =>
    d.trabajado || (d.entrada && d.salida ? Math.max(0, Math.round((new Date(d.salida).getTime() - new Date(d.entrada).getTime()) / 60_000) - d.pausa) : 0);
  const trabajado = dias.reduce((n, d) => n + minutosDe(d), 0);
  const saldo = semana ? data?.semana : data?.totales;
  const signo = (saldo?.diferencia ?? 0) > 0 ? "+" : (saldo?.diferencia ?? 0) < 0 ? "−" : "";

  return (
    <Shell back="/fichaje">
      <PageHeader title="Mis registros" />
      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!data && !error && <Empty>Cargando…</Empty>}
      {data && !data.enlazado && <Empty>Tu usuario no está enlazado con Tolday. Avisa a Administración.</Empty>}
      {data?.enlazado && (
        <div className="mx-auto max-w-md space-y-4">
          <label className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <I name="calendar" className="h-6 w-6 shrink-0 text-[#0f2a44]" strokeWidth={1.9} />
            <select className="flex-1 bg-transparent text-[17px] font-bold text-[#0f2a44] outline-none" value={semana ? "semana" : "mes"}
              onChange={(e) => { setVista(e.target.value as "semana" | "mes"); if (e.target.value === "semana") setMes(undefined); }}>
              <option value="semana">Esta semana</option>
              <option value="mes">{esMesActual ? "Este mes" : mesTexto(actual!)}</option>
            </select>
          </label>
          {!semana && (
            <div className="flex items-center justify-between gap-2">
              <Button kind="outline" size="sm" aria-label="Mes anterior" disabled={Boolean(data.desde && `${actual}-01` <= data.desde)} onClick={() => setMes(moverMes(actual!, -1))}>‹</Button>
              <p className="whitespace-nowrap text-[17px] font-bold text-[#0f2a44]">{mesTexto(actual!)}</p>
              <Button kind="outline" size="sm" aria-label="Mes siguiente" disabled={esMesActual} onClick={() => setMes(moverMes(actual!, 1))}>›</Button>
            </div>
          )}

          <div className="grid grid-cols-2 divide-x divide-slate-200 rounded-2xl border border-slate-200 bg-white py-4 shadow-sm">
            <div className="px-4">
              <p className="flex items-center gap-1.5 text-[14px] text-slate-600"><I name="clock" className="h-5 w-5" strokeWidth={2} />Tiempo trabajado</p>
              <p className="mt-1 text-[24px] font-extrabold tabular-nums text-[#0f2a44]">{textoMinutos(trabajado)}</p>
            </div>
            <div className="px-4">
              <p className="flex items-center gap-1.5 text-[14px] text-slate-600"><I name="layers" className="h-5 w-5" strokeWidth={2} />Saldo</p>
              <p className={`mt-1 text-[24px] font-extrabold tabular-nums ${!saldo || saldo.previsto === 0 ? "text-slate-400" : saldo.diferencia >= 0 ? "text-green-600" : "text-red-600"}`}>
                {saldo && saldo.previsto > 0 ? `${signo}${textoMinutos(Math.abs(saldo.diferencia))}` : "—"}
              </p>
              <p className="text-[12px] text-slate-500">frente a tu horario, hasta ayer</p>
            </div>
          </div>

          <div>
            <p className="text-[18px] font-bold text-[#0f2a44]">Registro de fichajes</p>
            {dias.length === 0 && <Empty>No hay fichajes en estos días.</Empty>}
            <div className="mt-2 space-y-2">
              {dias.map((d) => {
                const esHoy = d.fecha === data.hoy;
                const [dia, ...resto] = diaTexto(d.fecha).split(" ");
                const sinFichar = !d.entrada && d.previsto > 0 && !esHoy && !d.ausencia;
                return (
                  <button key={d.fecha} type="button" onClick={() => abrir(d)}
                    className={`flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left transition hover:brightness-[0.98] ${esHoy ? "bg-sky-50" : "border border-slate-200 bg-white"}`}>
                    <span className="w-12 shrink-0 text-center leading-tight">
                      <b className="block text-[15px] text-[#0f2a44]">{dia}</b>
                      <span className="block text-[13px] text-slate-500">{resto.join(" ")}</span>
                    </span>
                    <span className="min-w-0 flex-1 space-y-0.5 text-[15px] text-[#0f2a44]">
                      {d.entrada && <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-green-600" />Entrada <b className="font-semibold tabular-nums">{hora(d.entrada)}</b></span>}
                      {d.pausa > 0 && <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-amber-500" />Pausa <b className="font-semibold tabular-nums">{textoMinutos(d.pausa)}</b></span>}
                      {d.salida && <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-red-500" />Salida <b className="font-semibold tabular-nums">{hora(d.salida)}</b>
                        {d.salidaAutomatica && <span className="rounded-md bg-amber-100 px-1.5 text-[12px] font-bold text-amber-800">provisional</span>}</span>}
                      {d.ausencia && <span className="block text-slate-600">{d.ausencia}</span>}
                      {sinFichar && <span className="block font-semibold text-red-600">Sin fichar</span>}
                      {!d.entrada && !d.ausencia && !sinFichar && <span className="block text-slate-500">Sin fichajes</span>}
                    </span>
                    <span className="shrink-0 text-right text-[15px] font-bold tabular-nums text-[#0f2a44]">
                      {d.abierta ? "En curso" : minutosDe(d) > 0 ? textoMinutos(minutosDe(d)) : ""}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[13px] text-slate-500">Toca un día para pedir que se corrija.</p>
          </div>

          {data.correcciones.length > 0 && (
            <div>
              <p className="text-[18px] font-bold text-[#0f2a44]">Mis correcciones</p>
              <div className="mt-2 space-y-2">
                {data.correcciones.slice(0, 5).map((c) => (
                  <div key={c.id} className="rounded-xl border border-slate-200 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <p className="flex-1 text-[16px] font-semibold text-[#0f2a44]">
                        {diaTexto(c.fecha)} · {c.cambios.map((x) => `${x.tipo ? TEXTO_ACCION[x.tipo].toLowerCase() : "fichaje"} ${hora(x.propuesta)}`).join(", ")}
                      </p>
                      <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-bold ${ESTADO[c.estado].c}`}>{ESTADO[c.estado].t}</span>
                    </div>
                    {c.respuesta && c.estado !== "pending" && <p className="mt-1 text-[14px] text-slate-500">{c.respuesta}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <Sheet open={Boolean(corrigiendo)} title="Pedir una corrección" onClose={() => setCorrigiendo(null)}>
        {corrigiendo && (
          <div className="space-y-4">
            <p className="text-[17px] text-slate-700">
              {diaTexto(corrigiendo.fecha)}
              {corrigiendo.entrada ? ` · fichaste ${hora(corrigiendo.entrada)} – ${corrigiendo.salida ? hora(corrigiendo.salida) : "…"}` : " · sin fichajes"}
            </p>
            <p className="text-[15px] text-slate-500">Pon la hora correcta en lo que esté mal.</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Entrada">
                <input type="time" className={inputCls} value={horas.entrada} onChange={(e) => setHoras({ ...horas, entrada: e.target.value })} />
              </Field>
              <Field label="Salida">
                <input type="time" className={inputCls} value={horas.salida} onChange={(e) => setHoras({ ...horas, salida: e.target.value })} />
              </Field>
            </div>
            {verPausa ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Inicio de pausa">
                  <input type="time" className={inputCls} value={horas.pausa} onChange={(e) => setHoras({ ...horas, pausa: e.target.value })} />
                </Field>
                <Field label="Vuelta de la pausa">
                  <input type="time" className={inputCls} value={horas.vuelta} onChange={(e) => setHoras({ ...horas, vuelta: e.target.value })} />
                </Field>
              </div>
            ) : (
              <button type="button" className="text-[15px] font-semibold text-[#0f2a44] underline underline-offset-4" onClick={() => setVerPausa(true)}>Corregir también la pausa</button>
            )}
            <Field label="Motivo">
              <textarea className={inputCls} rows={2} value={motivo} placeholder="Por ejemplo: me quedé terminando un coche" onChange={(e) => setMotivo(e.target.value)} />
            </Field>
            {errorForm && <p className="text-[15px] font-semibold text-red-600">{errorForm}</p>}
            <Button full size="lg" disabled={busy || cambios.length === 0 || motivo.trim().length < 3} onClick={() => void enviar()}>
              {busy ? "Enviando…" : "Enviar a Administración"}
            </Button>
            <p className="text-[13px] text-slate-500">Administración la revisa. El fichaje original no se borra: queda anotada la corrección.</p>
          </div>
        )}
      </Sheet>
      <Toast message={toast} />
    </Shell>
  );
}
