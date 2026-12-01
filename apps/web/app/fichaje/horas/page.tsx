'use client';

import { useCallback, useEffect, useState } from "react";
import { Button, Empty, Field, inputCls, PageHeader, Sheet, Shell, Toast } from "../../components/ds";
import {
  getMisHoras, pedirCorreccion, textoMinutos, TEXTO_ACCION,
  type AccionFichaje, type Correccion, type DiaHoras, type MisHoras, type TotalHoras,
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

function Resumen({ titulo, t }: { titulo: string; t: TotalHoras }) {
  const signo = t.diferencia > 0 ? "+" : t.diferencia < 0 ? "−" : "";
  const color = t.diferencia >= 0 ? "text-green-700" : "text-red-600";
  return (
    <div className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-[15px] font-semibold text-slate-500">{titulo}</p>
      <p className="mt-1 text-[24px] font-extrabold tabular-nums text-[#0f2a44]">{textoMinutos(t.trabajado)}</p>
      <p className="text-[15px] text-slate-600">de {textoMinutos(t.previsto)} según tu horario</p>
      {t.previsto > 0 && <p className={`mt-1 text-[16px] font-bold ${color}`}>{signo}{textoMinutos(t.diferencia)}</p>}
    </div>
  );
}

/** Mis horas: lo fichado frente a mi horario, y pedir que se corrija un fichaje. */
export default function MisHorasPage() {
  const [mes, setMes] = useState<string | undefined>(undefined);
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

  return (
    <Shell back="/">
      <PageHeader title="Mis horas" subtitle="Lo que has fichado frente a tu horario" />
      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!data && !error && <Empty>Cargando…</Empty>}
      {data && !data.enlazado && <Empty>Tu usuario no está enlazado con Tolday. Avisa a Administración.</Empty>}
      {data?.enlazado && (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-2">
            <Button kind="outline" size="sm" aria-label="Mes anterior" disabled={Boolean(data.desde && `${actual}-01` <= data.desde)} onClick={() => setMes(moverMes(actual!, -1))}>‹</Button>
            <p className="whitespace-nowrap text-[18px] font-bold text-[#0f2a44]">{mesTexto(actual!)}</p>
            <Button kind="outline" size="sm" aria-label="Mes siguiente" disabled={esMesActual} onClick={() => setMes(moverMes(actual!, 1))}>›</Button>
          </div>

          {data.totales && (data.totales.previsto > 0 || data.totales.trabajado > 0) ? (
            <div className="flex flex-col gap-3 sm:flex-row">
              {data.semana && (data.semana.previsto > 0 || data.semana.trabajado > 0) && <Resumen titulo="Esta semana (hasta ayer)" t={data.semana} />}
              <Resumen titulo={esMesActual ? "Este mes (hasta ayer)" : "Todo el mes"} t={data.totales} />
            </div>
          ) : (
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-[15px] text-slate-600">El resumen de horas aparece a partir del primer día completo fichado con la app.</p>
          )}

          {data.correcciones.length > 0 && (
            <div>
              <p className="text-[17px] font-bold text-[#0f2a44]">Mis correcciones</p>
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

          <div>
            <p className="text-[17px] font-bold text-[#0f2a44]">Día a día</p>
            {data.dias.length === 0 && <Empty>No hay fichajes en este mes.</Empty>}
            <div className="mt-1">
              {data.dias.map((d) => {
                const sub = [
                  d.ausencia,
                  d.pausa ? `pausa ${textoMinutos(d.pausa)}` : null,
                  d.salidaAutomatica ? "salida provisional · pendiente de revisión" : null,
                  d.abierta ? "jornada abierta" : null,
                  d.previsto ? `horario ${textoMinutos(d.previsto)}` : null,
                ].filter(Boolean).join(" · ");
                const horas = d.entrada ? `${hora(d.entrada)} – ${d.salida ? hora(d.salida) : "…"}` : d.previsto && d.fecha < (data.hoy ?? "") && !d.ausencia ? "Sin fichar" : "";
                return (
                  <div key={d.fecha} className="flex items-center gap-3 border-b border-slate-200 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-baseline justify-between gap-2 text-[17px] font-bold text-[#0f2a44]">
                        <span>{diaTexto(d.fecha)}</span>
                        {d.trabajado > 0 && <span className="tabular-nums">{textoMinutos(d.trabajado)}</span>}
                      </p>
                      <p className="text-[15px] text-slate-600">
                        {horas && <span className={`font-semibold tabular-nums ${horas === "Sin fichar" ? "text-red-600" : "text-slate-800"}`}>{horas}</span>}
                        {horas && sub ? " · " : ""}{sub}
                      </p>
                    </div>
                    <Button kind="outline" size="sm" onClick={() => abrir(d)}>Corregir</Button>
                  </div>
                );
              })}
            </div>
          </div>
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
