'use client';

import { useCallback, useEffect, useState } from "react";
import { Button } from "./ds";
import { fichar, getEquipoFichaje, getMiFichaje, type AccionFichaje, type MiFichaje, type PersonaFichaje } from "../core/fichajeApi";

const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "");

/** Tarjeta para fichar entrada / pausa / salida (queda registrado en Tolday). */
export function FichajeCard() {
  const [me, setMe] = useState<MiFichaje | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try { setMe(await getMiFichaje()); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "No pude ver tu fichaje."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function act(accion: AccionFichaje) {
    setBusy(true);
    setError("");
    try { setMe(await fichar(accion)); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo fichar."); } finally { setBusy(false); }
  }

  if (!me && !error) return null;
  if (me && !me.activo) return null;

  const estado = me?.estado ?? "out";
  const color = estado === "working" ? "bg-green-600" : estado === "break" ? "bg-amber-500" : "bg-slate-400";
  const texto = !me?.enlazado
    ? "Tu usuario no está enlazado con Tolday. Avisa a Administración."
    : estado === "working" ? `Trabajando desde las ${hora(me.desde)}`
    : estado === "break" ? `En pausa desde las ${hora(me.desde)}`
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
      {error && <p className="mt-2 text-[15px] font-semibold text-red-600">{error}</p>}
      <p className="mt-2 text-[13px] text-slate-400">Queda registrado en Tolday, el registro oficial de jornada.</p>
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
