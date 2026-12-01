'use client';

import { useEffect, useState } from "react";
import { Button, Empty, Field, inputCls, PageHeader, Shell, Toast } from "../../components/ds";
import { FotoPersona } from "../../components/Fichaje";
import { useSession } from "../../components/useSession";
import { getEquipoFichaje, type AccionFichaje } from "../../core/fichajeApi";
import { anadirFichaje, type PersonaEquipo } from "../../core/fichajeEquipoApi";

const TIPOS: Array<{ v: AccionFichaje; t: string }> = [
  { v: "entrada", t: "Entrada" },
  { v: "pausa", t: "Inicio de pausa" },
  { v: "vuelta", t: "Vuelta de la pausa" },
  { v: "salida", t: "Salida" },
];
const hoyYmd = () => new Date().toLocaleDateString("en-CA");

/** Oficina anota un fichaje de otra persona (se le olvidó, no tenía el móvil…). Queda en Tolday con quién lo anotó. */
export default function AnadirFichajePage() {
  const { hasRole, activeUser } = useSession();
  const oficina = hasRole("Administración") || hasRole("Oficina");
  const [personas, setPersonas] = useState<PersonaEquipo[] | null>(null);
  const [persona, setPersona] = useState("");
  const [tipo, setTipo] = useState<AccionFichaje>("entrada");
  const [fecha, setFecha] = useState(hoyYmd);
  const [hora, setHora] = useState("");
  const [obs, setObs] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    if (!oficina) return;
    const p = new URLSearchParams(window.location.search).get("persona");
    if (p) setPersona(p);
    getEquipoFichaje().then((r) => setPersonas(r.personas as PersonaEquipo[])).catch((e) => setError(e instanceof Error ? e.message : "No pude cargar el equipo."));
  }, [oficina]);

  // Nadie se anota fichajes a sí mismo (lo suyo va por «Mis registros»).
  const elegibles = (personas ?? []).filter((p) => p.id !== String(activeUser?.id ?? ""));
  const elegida = elegibles.find((p) => p.id === persona);

  async function guardar() {
    if (!elegida) return;
    setBusy(true);
    setError("");
    try {
      await anadirFichaje(elegida.id, { tipo, fecha, hora, observaciones: obs.trim() || undefined });
      setToast(`Guardado en Tolday: ${TIPOS.find((t) => t.v === tipo)?.t.toLowerCase()} de ${elegida.nombre} a las ${hora}.`);
      setTimeout(() => setToast(""), 4000);
      setHora("");
      setObs("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  }

  if (!oficina) {
    return (
      <Shell back="/fichaje">
        <PageHeader title="Añadir fichaje" />
        <Empty>Solo oficina y Administración pueden anotar fichajes de otras personas.</Empty>
      </Shell>
    );
  }

  return (
    <Shell back="/fichaje">
      <PageHeader title="Añadir fichaje" subtitle="Para cuando alguien no pudo fichar" />
      <div className="mx-auto max-w-md space-y-4">
        {!personas && !error && <Empty>Cargando…</Empty>}
        {personas && (
          <>
            {elegida ? (
              <button type="button" onClick={() => setPersona("")} className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left shadow-sm">
                <FotoPersona p={elegida} />
                <span className="flex-1 text-[19px] font-bold text-[#0f2a44]">{elegida.nombre}</span>
                <span className="text-[15px] font-semibold text-slate-500 underline underline-offset-4">Cambiar</span>
              </button>
            ) : (
              <Field label="Persona">
                <select className={inputCls} value={persona} onChange={(e) => setPersona(e.target.value)}>
                  <option value="">Elige a quién…</option>
                  {elegibles.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
              </Field>
            )}
            <Field label="Tipo de fichaje">
              <select className={inputCls} value={tipo} onChange={(e) => setTipo(e.target.value as AccionFichaje)}>
                {TIPOS.map((t) => <option key={t.v} value={t.v}>{t.t}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Fecha">
                <input type="date" className={inputCls} value={fecha} max={hoyYmd()} onChange={(e) => setFecha(e.target.value)} />
              </Field>
              <Field label="Hora">
                <input type="time" className={inputCls} value={hora} onChange={(e) => setHora(e.target.value)} />
              </Field>
            </div>
            <Field label="Observaciones (opcional)">
              <textarea className={inputCls} rows={2} value={obs} placeholder="Por ejemplo: se olvidó de fichar al llegar" onChange={(e) => setObs(e.target.value)} />
            </Field>
            {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
            <Button full size="lg" disabled={busy || !elegida || !hora || !fecha} onClick={() => void guardar()}>
              {busy ? "Guardando…" : "Guardar"}
            </Button>
            <p className="text-[13px] text-slate-500">Queda en Tolday con tu nombre como quien lo anota. A la persona le llega un aviso. Lo que ya estaba fichado no se borra.</p>
          </>
        )}
      </div>
      <Toast message={toast} />
    </Shell>
  );
}
