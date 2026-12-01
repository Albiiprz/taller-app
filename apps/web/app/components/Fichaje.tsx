'use client';

import { useCallback, useEffect, useState } from "react";
import { Button, Sheet, TextLink } from "./ds";
import { fichar, getEquipoFichaje, getMiFichaje, pedirUbicacion, type AccionFichaje, type MiFichaje, type PersonaFichaje, type TramoHorario } from "../core/fichajeApi";

const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "");
const corta = (t: string) => (t.endsWith(":00") ? String(Number(t.slice(0, 2))) : t);
const textoHorario = (h: TramoHorario[]) => h.map((t) => `${corta(t.inicio)}–${corta(t.fin)}`).join(" y ") + " h";
const minutos = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const ahoraMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

/**
 * Tarjeta para fichar entrada / pausa / salida (queda registrado en Tolday, con la ubicación).
 * Con `preguntarAlEntrar`, si aún no ha fichado y es su horario, pregunta nada más abrir la app.
 */
export function FichajeCard({ preguntarAlEntrar = false }: { preguntarAlEntrar?: boolean }) {
  const [me, setMe] = useState<MiFichaje | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [pregunta, setPregunta] = useState(false);
  const [ubicacionBloqueada, setUbicacionBloqueada] = useState(false);

  const load = useCallback(async () => {
    try { setMe(await getMiFichaje()); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "No pude ver tu fichaje."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // La ubicación se pide sola al abrir la app (el móvil pregunta una única vez); después
  // cada fichaje la manda sin que la persona tenga que hacer nada.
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
    if (!preguntarAlEntrar || !me?.enlazado || me.estado !== "out" || me.hoyFichado || me.ausencia || !me.horario.length) return;
    const now = ahoraMin();
    if (now < minutos(me.horario[0]!.inicio) - 60 || now >= minutos(me.horario[me.horario.length - 1]!.fin)) return;
    const key = `fichaje-pregunta-${new Date().toISOString().slice(0, 10)}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch { /* ignore */ }
    setPregunta(true);
  }, [preguntarAlEntrar, me]);

  async function act(accion: AccionFichaje) {
    setBusy(true);
    setError("");
    setAviso("");
    try {
      // La ubicación se guarda en cada fichaje. Si el móvil no la da, se avisa y se pregunta.
      const ubicacion = await pedirUbicacion();
      // Con zona del taller marcada, sin ubicación no se puede fichar.
      if (!ubicacion && me?.zonaRadio) {
        setError("No llega la ubicación del móvil. Activa la ubicación del teléfono y vuelve a pulsar.");
        return;
      }
      if (!ubicacion && !window.confirm("No se ha podido obtener tu ubicación (revisa el permiso de ubicación del navegador). ¿Fichar igualmente sin ubicación?")) return;
      setMe(await fichar(accion, ubicacion));
      setAviso(ubicacion ? "Fichaje guardado con tu ubicación." : "Fichaje guardado sin ubicación.");
      setPregunta(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo fichar.");
    } finally {
      setBusy(false);
    }
  }

  if (!me && !error) return null;
  if (me && !me.activo) return null;

  const estado = me?.estado ?? "out";
  const color = estado === "working" ? "bg-green-600" : estado === "break" ? "bg-amber-500" : "bg-slate-400";
  const texto = !me?.enlazado
    ? "Tu usuario no está enlazado con Tolday. Avisa a Administración."
    : estado === "working" ? `Trabajando desde las ${hora(me.desde)}`
    : estado === "break" ? `En pausa desde las ${hora(me.desde)}`
    : me.ausencia ? `Hoy: ${me.ausencia}. No hace falta fichar.`
    : "Fuera · todavía no has fichado la entrada";

  return (
    <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-3">
        <span className={`h-3.5 w-3.5 shrink-0 rounded-full ${color}`} />
        <p className="flex-1 text-[18px] font-bold text-[#0f2a44]">Fichaje</p>
        {me?.entrada && estado !== "out" && <span className="text-[14px] text-slate-500">Entrada {hora(me.entrada)}</span>}
      </div>
      <p className="mt-1 text-[16px] text-slate-600">{texto}</p>
      {me?.enlazado && (
        <div className="mt-3 flex gap-2">
          {estado === "out" && <Button full size="lg" kind="success" disabled={busy} onClick={() => void act("entrada")}>Fichar entrada</Button>}
          {estado === "working" && (
            <>
              <Button full kind="outline" disabled={busy} onClick={() => void act("pausa")}>Pausa</Button>
              <Button full kind="danger" disabled={busy} onClick={() => { if (window.confirm("¿Fichar la salida? Se cierra tu jornada de hoy.")) void act("salida"); }}>Fichar salida</Button>
            </>
          )}
          {estado === "break" && <Button full size="lg" disabled={busy} onClick={() => void act("vuelta")}>Volver de la pausa</Button>}
        </div>
      )}
      {me?.enlazado && me.horario.length > 0 && (
        <p className="mt-2 text-[15px] text-slate-600">
          Tu horario hoy: <b className="font-semibold text-[#0f2a44]">{textoHorario(me.horario)}</b>
          {estado !== "out" && <> · salida automática a las {me.horario[me.horario.length - 1]!.fin}</>}
        </p>
      )}
      {ubicacionBloqueada && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[14px] text-amber-800">
          La ubicación está bloqueada para esta app. Se arregla una sola vez: en el navegador, toca el candado junto a la dirección → Permisos → Ubicación → Permitir.
        </p>
      )}
      {aviso && <p className="mt-2 text-[15px] font-semibold text-green-700">{aviso}</p>}
      {error && <p className="mt-2 text-[15px] font-semibold text-red-600">{error}</p>}
      <p className="mt-2 text-[13px] text-slate-400">
        Se guarda en Tolday (registro oficial de jornada) con tu ubicación en el momento de fichar.
        {me?.zonaRadio ? ` Solo se puede fichar en el taller (a menos de ${me.zonaRadio} m).` : ""}
      </p>
      {me?.enlazado && <div className="mt-2"><TextLink href="/fichaje/horas">Mis horas y correcciones</TextLink></div>}

      <Sheet open={pregunta} title="¿Fichas la entrada?" onClose={() => setPregunta(false)}>
        <p className="text-[18px] text-slate-700">
          Todavía no has fichado hoy.{me?.horario.length ? <> Tu horario: <b>{textoHorario(me.horario)}</b>.</> : null}
        </p>
        <p className="mt-2 text-[15px] text-slate-500">Se guardará tu ubicación en este momento.</p>
        <div className="mt-5 space-y-2">
          <Button full size="lg" kind="success" disabled={busy} onClick={() => void act("entrada")}>Fichar entrada</Button>
          <Button full kind="outline" onClick={() => setPregunta(false)}>Ahora no</Button>
        </div>
        {error && <p className="mt-3 text-[15px] font-semibold text-red-600">{error}</p>}
      </Sheet>
    </div>
  );
}

/** Quién está dentro, en pausa o fuera (para oficina). */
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
  const dentro = personas.filter((p) => p.estado !== "out").length;
  return (
    <div className="mt-4 rounded-xl border border-slate-200 px-4 py-3">
      <p className="text-[15px] font-bold text-slate-600">Quién está · <span className="text-[#0f2a44]">{dentro} de {personas.length} dentro</span></p>
      <div className="mt-2 flex flex-wrap gap-2">
        {personas.map((p) => (
          <span key={p.id} title={p.estado === "out" ? "Fuera" : `${p.estado === "break" ? "En pausa" : "Dentro"} desde las ${hora(p.desde)}`}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[15px] font-semibold ${p.estado === "working" ? "bg-green-50 text-green-800" : p.estado === "break" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-500"}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${p.estado === "working" ? "bg-green-600" : p.estado === "break" ? "bg-amber-500" : "bg-slate-400"}`} />
            {p.nombre}{p.estado === "break" ? " · pausa" : ""}
          </span>
        ))}
      </div>
    </div>
  );
}
