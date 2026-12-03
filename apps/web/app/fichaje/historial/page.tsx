'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Empty, Field, I, inputCls, PageHeader, Shell } from "../../components/ds";
import { useSession } from "../../components/useSession";
import { getHistorial, type FichajeHistorial, type Historial, type OrigenHistorial, type TipoHistorial } from "../../core/historialApi";

const TZ = "Europe/Madrid";
const ymd = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
const hora = (iso: string, segundos = false) =>
  new Date(iso).toLocaleTimeString("es-ES", { timeZone: TZ, hour: "2-digit", minute: "2-digit", ...(segundos ? { second: "2-digit" } : {}) });
const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString("es-ES", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
const diaLargo = (d: string) => {
  const t = new Date(`${d}T12:00:00Z`).toLocaleDateString("es-ES", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const metros = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace(".", ",")} km` : `${m} m`);
const mapa = (f: FichajeHistorial) => `https://www.google.com/maps?q=${f.lat},${f.lon}`;

const TIPO: Record<TipoHistorial, { t: string; c: string }> = {
  entrada: { t: "Entrada", c: "bg-green-50 text-green-800" },
  pausa: { t: "Inicio de pausa", c: "bg-amber-50 text-amber-800" },
  vuelta: { t: "Vuelta de la pausa", c: "bg-sky-50 text-sky-800" },
  salida: { t: "Salida", c: "bg-red-50 text-red-700" },
  peticion: { t: "Pide una corrección", c: "bg-slate-100 text-slate-700" },
  rechazo: { t: "Corrección rechazada", c: "bg-slate-100 text-slate-700" },
  otro: { t: "Otro", c: "bg-slate-100 text-slate-700" },
};
const ORIGEN: Record<OrigenHistorial, string> = {
  app: "Fichado en la app del taller",
  automatico: "Cerrado solo por la app",
  correccion: "Corrección",
  anotado: "Anotado por la oficina",
  tolday: "Desde Tolday",
};
const ESTADO = { pending: "pendiente", approved: "aprobada", rejected: "rechazada", cancelled: "anulada" } as const;

type Filtro = "todos" | "sin" | "fuera" | "cambiados";
/** Lo hizo la persona con su aparato (lo demás no lleva ubicación por su propia naturaleza). */
const esPropio = (f: FichajeHistorial) => f.origen === "app" && f.tipo !== "peticion" && f.tipo !== "rechazo";
const cumple = (f: FichajeHistorial, filtro: Filtro) =>
  filtro === "todos" ? true
  : filtro === "sin" ? esPropio(f) && f.lat === null
  : filtro === "fuera" ? f.enZona === false
  : f.origen !== "app" || f.tipo === "peticion" || f.tipo === "rechazo";

const origen = (f: FichajeHistorial) => (f.tipo === "peticion" ? "Pedido desde la app" : ORIGEN[f.origen]);

function donde(f: FichajeHistorial): string {
  if (f.lat === null) return esPropio(f) ? "Sin ubicación" : "";
  const precision = f.precision !== null ? ` (±${f.precision} m)` : "";
  if (f.distancia === null) return `Con ubicación${precision}`;
  return `${f.enZona ? "En el taller" : "Fuera del taller"} · a ${metros(f.distancia)}${precision}`;
}
function detalle(f: FichajeHistorial): string[] {
  const out: string[] = [];
  if (f.tipo === "peticion" || f.tipo === "rechazo") {
    for (const c of f.pide) out.push(`${TIPO[c.tipo].t}: ${c.antes ? hora(c.antes) : "sin fichar"} → ${hora(c.propuesta)}`);
    if (f.estado) out.push(`Solicitud ${ESTADO[f.estado]}`);
  } else if (f.origen === "correccion" || f.origen === "anotado") {
    out.push(`Antes: ${f.antes ? hora(f.antes) : "sin fichar"}`);
  }
  if (f.motivo) out.push(`Motivo: ${f.motivo}`);
  if (f.nota) out.push(f.nota);
  if (f.revision) out.push(`Revisión: ${f.revision}`);
  return out;
}

/** Texto para el CSV: sin fórmulas de Excel y con las comillas dobladas. */
const celda = (v: string | number | null) => {
  if (typeof v === "number") return String(v).replace(".", ",");
  const s = v ?? "";
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** Historial de fichajes: cuándo y dónde ha fichado cada persona, y todo lo que se ha corregido. */
export default function HistorialFichajesPage() {
  const { hasRole } = useSession();
  const isAdmin = hasRole("Administración");
  const hoy = ymd(new Date());
  const [desde, setDesde] = useState(() => ymd(new Date(Date.now() - 6 * 86_400_000)));
  const [hasta, setHasta] = useState(hoy);
  const [persona, setPersona] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [data, setData] = useState<Historial | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const pedido = useRef(0);

  const load = useCallback(async () => {
    const n = ++pedido.current;
    setCargando(true);
    setError("");
    try {
      const r = await getHistorial(desde, hasta, persona || undefined);
      if (n === pedido.current) setData(r);
    } catch (e) {
      if (n === pedido.current) {
        setData((d) => (d ? { ...d, fichajes: [] } : d));
        setError(e instanceof Error ? e.message : "No pude cargar el historial.");
      }
    } finally {
      if (n === pedido.current) setCargando(false);
    }
  }, [desde, hasta, persona]);
  useEffect(() => { if (isAdmin && desde && hasta) void load(); }, [isAdmin, desde, hasta, load]);

  const todos = useMemo(() => data?.fichajes ?? [], [data]);
  const lista = useMemo(() => todos.filter((f) => cumple(f, filtro)), [todos, filtro]);
  const dias = useMemo(() => {
    const m = new Map<string, FichajeHistorial[]>();
    for (const f of lista) {
      const d = ymd(new Date(f.hora));
      m.set(d, [...(m.get(d) ?? []), f]);
    }
    return [...m.entries()];
  }, [lista]);

  if (!isAdmin) {
    return <Shell back="/fichaje"><PageHeader title="Historial de fichajes" /><Empty>Solo Administración puede entrar aquí.</Empty></Shell>;
  }

  const mesActual = `${hoy.slice(0, 7)}-01`;
  const finMesAnterior = ymd(new Date(new Date(`${mesActual}T12:00:00Z`).getTime() - 86_400_000));
  const atajos = [
    { t: "Hoy", d: hoy, h: hoy },
    { t: "7 días", d: ymd(new Date(Date.now() - 6 * 86_400_000)), h: hoy },
    { t: "Este mes", d: mesActual, h: hoy },
    { t: "Mes anterior", d: `${finMesAnterior.slice(0, 7)}-01`, h: finMesAnterior },
  ];
  const filtros: Array<{ v: Filtro; t: string }> = [
    { v: "todos", t: "Todo" },
    { v: "sin", t: "Sin ubicación" },
    { v: "fuera", t: "Fuera del taller" },
    { v: "cambiados", t: "Cambios y automáticos" },
  ];

  function descargar() {
    const cab = ["Persona", "Fecha", "Hora", "Fichaje", "Origen", "Dónde", "Distancia al taller (m)", "Precisión (m)", "Latitud", "Longitud", "Registrado el", "Detalle"];
    const filas = lista.map((f) => [
      f.persona, fechaCorta(f.hora), hora(f.hora, true), TIPO[f.tipo].t, origen(f), donde(f),
      f.distancia, f.precision, f.lat, f.lon, `${fechaCorta(f.registrado)} ${hora(f.registrado, true)}`, detalle(f).join(" · "),
    ]);
    const csv = "﻿" + [cab, ...filas].map((r) => r.map(celda).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `historial-fichajes-${desde}-a-${hasta}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <Shell back="/fichaje" wide>
      <style>{`@media print { header, nav, .no-print { display: none !important; } }`}</style>
      <PageHeader title="Historial de fichajes" subtitle="Cuándo y dónde ha fichado cada persona" />

      <div className="no-print space-y-3">
        <div className="flex flex-wrap gap-2">
          {atajos.map((a) => (
            <button key={a.t} type="button" onClick={() => { setDesde(a.d); setHasta(a.h); }}
              className={`rounded-xl border px-3 py-2 text-[15px] font-bold ${desde === a.d && hasta === a.h ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-200 bg-slate-50 text-[#0f2a44]"}`}>
              {a.t}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Field label="Desde"><input type="date" className={inputCls} value={desde} max={hasta || hoy} onChange={(e) => setDesde(e.target.value)} /></Field>
          <Field label="Hasta"><input type="date" className={inputCls} value={hasta} min={desde} max={hoy} onChange={(e) => setHasta(e.target.value)} /></Field>
          <div className="col-span-2 lg:col-span-1">
            <Field label="Persona">
              <select className={inputCls} value={persona} onChange={(e) => setPersona(e.target.value)}>
                <option value="">Todas</option>
                {data?.personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </Field>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {filtros.map((f) => (
            <button key={f.v} type="button" onClick={() => setFiltro(f.v)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[15px] font-semibold ${filtro === f.v ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-200 bg-white text-[#0f2a44]"}`}>
              {f.t}
              <span className={`min-w-6 rounded-full px-1.5 text-center text-[13px] font-bold leading-6 ${filtro === f.v ? "bg-white text-[#0f2a44]" : "bg-slate-100"}`}>{todos.filter((x) => cumple(x, f.v)).length}</span>
            </button>
          ))}
        </div>
      </div>

      <p className="mt-4 hidden text-[14px] print:block">
        TALLERES MALU · del {fechaCorta(`${desde}T12:00:00Z`)} al {fechaCorta(`${hasta}T12:00:00Z`)}
        {persona ? ` · ${data?.personas.find((p) => p.id === persona)?.nombre ?? ""}` : ""}
      </p>

      {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {data?.recortado && !error && (
        <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-[16px] font-semibold text-amber-900">Hay demasiados fichajes y faltan los más antiguos. Elige menos días o una sola persona.</p>
      )}
      {cargando && <Empty>Cargando…</Empty>}
      {!cargando && !error && data && lista.length === 0 && <Empty>No hay fichajes con estos filtros.</Empty>}

      {!cargando && dias.map(([d, filas]) => (
        <section key={d} className="mt-6">
          <h2 className="border-b-2 border-slate-300 pb-2 text-[18px] font-extrabold text-[#0f2a44]">{diaLargo(d)}</h2>
          {filas.map((f) => {
            const sitio = donde(f);
            const extra = detalle(f);
            const aviso = f.enZona === false || (esPropio(f) && f.lat === null);
            const otroDia = ymd(new Date(f.registrado)) !== ymd(new Date(f.hora));
            return (
              <div key={f.id} className="flex items-start gap-3 border-b border-slate-200 py-3 break-inside-avoid">
                <span className="w-[58px] shrink-0 pt-0.5 text-[18px] font-extrabold tabular-nums text-[#0f2a44]">{hora(f.hora)}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[17px] font-bold text-[#0f2a44]">{f.persona}</span>
                    <span className={`rounded-lg px-2 py-0.5 text-[14px] font-bold ${TIPO[f.tipo].c}`}>{TIPO[f.tipo].t}</span>
                  </p>
                  {sitio && (
                    <p className={`mt-1 flex flex-wrap items-center gap-x-2 text-[15px] ${aviso ? "font-semibold text-red-600" : "text-slate-700"}`}>
                      <span className="inline-flex items-center gap-1"><I name="pin" className="h-4 w-4 shrink-0" strokeWidth={2.2} />{sitio}</span>
                      {f.lat !== null && <a href={mapa(f)} target="_blank" rel="noreferrer" className="no-print font-semibold text-[#0f2a44] underline underline-offset-2">Ver en el mapa</a>}
                    </p>
                  )}
                  {extra.map((t, i) => <p key={i} className="mt-0.5 break-words text-[14px] text-slate-600">{t}</p>)}
                  <p className="mt-0.5 text-[13px] text-slate-400">
                    {origen(f)} · registrado {otroDia ? `el ${fechaCorta(f.registrado)} ` : ""}a las {hora(f.registrado, true)}
                  </p>
                </div>
              </div>
            );
          })}
        </section>
      ))}

      {!cargando && lista.length > 0 && (
        <div className="no-print mt-6 grid gap-3 sm:grid-cols-2">
          <Button full kind="outline" icon="download" onClick={descargar}>Descargar para Excel</Button>
          <Button full kind="outline" icon="doc" onClick={() => window.print()}>Guardar en PDF o imprimir</Button>
        </div>
      )}
      <p className="no-print mt-5 text-[14px] text-slate-500">
        Es el registro oficial guardado en Tolday: aquí solo se consulta, no se puede cambiar ni borrar.
        {data?.zona ? ` «En el taller» es a menos de ${data.zona.radio} m (más el margen del GPS, hasta 100 m), según la zona marcada ahora.` : " No hay zona del taller marcada, así que no se calcula la distancia."}
      </p>
    </Shell>
  );
}
