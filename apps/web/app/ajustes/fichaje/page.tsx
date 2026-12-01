'use client';

import { useEffect, useState } from "react";
import { Button, Empty, Field, inputCls, PageHeader, Shell, Toast } from "../../components/ds";
import { useSession } from "../../components/useSession";
import { getZonaFichaje, guardarZonaFichaje, pedirUbicacion, type ZonaFichaje } from "../../core/fichajeApi";

const RADIOS = [100, 200, 300, 500, 1000];

/** Dónde se puede fichar: la ubicación del taller y un radio alrededor (solo Administración). */
export default function AjustesFichajePage() {
  const { hasRole } = useSession();
  const isAdmin = hasRole("Administración");
  const [zona, setZona] = useState<ZonaFichaje>(null);
  const [cargado, setCargado] = useState(false);
  const [centro, setCentro] = useState<{ lat: number; lon: number; precision?: number } | null>(null);
  const [radio, setRadio] = useState(200);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    if (!isAdmin) return;
    getZonaFichaje()
      .then((z) => { setZona(z); if (z) { setCentro({ lat: z.lat, lon: z.lon }); setRadio(z.radio); } })
      .catch((e) => setError(e instanceof Error ? e.message : "No pude cargar la zona."))
      .finally(() => setCargado(true));
  }, [isAdmin]);

  function flash(msg: string) { setToast(msg); setTimeout(() => setToast(""), 3500); }

  async function usarAqui() {
    setError("");
    setBusy(true);
    const u = await pedirUbicacion();
    setBusy(false);
    if (!u) return setError("No se ha podido obtener tu ubicación. Activa el permiso de ubicación del navegador.");
    setCentro({ lat: u.lat, lon: u.lon, precision: u.precision });
  }

  async function guardar() {
    if (!centro) return;
    setBusy(true);
    setError("");
    try {
      const z = await guardarZonaFichaje({ lat: centro.lat, lon: centro.lon, radio });
      setZona(z);
      flash("Guardado. Ya solo se puede fichar en el taller.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  }

  async function quitar() {
    if (!window.confirm("¿Quitar el límite? Se podrá fichar desde cualquier sitio.")) return;
    setBusy(true);
    try {
      await guardarZonaFichaje(null);
      setZona(null);
      setCentro(null);
      flash("Límite quitado.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo quitar.");
    } finally {
      setBusy(false);
    }
  }

  if (!isAdmin) {
    return (
      <Shell back="/administracion">
        <PageHeader title="Fichaje" />
        <Empty>Solo Administración puede cambiar esto.</Empty>
      </Shell>
    );
  }

  const mapa = centro ? `https://www.google.com/maps?q=${centro.lat},${centro.lon}` : "";

  return (
    <Shell back="/administracion">
      <PageHeader title="Fichaje" subtitle="Dónde se puede fichar" />
      {!cargado ? <Empty>Cargando…</Empty> : (
        <div className="space-y-5">
          <div className={`rounded-xl px-4 py-3 text-[16px] ${zona ? "bg-green-50 text-green-900" : "bg-amber-50 text-amber-900"}`}>
            {zona
              ? <>Solo se puede fichar a menos de <b>{zona.radio} m</b> del taller.</>
              : <>Ahora mismo <b>se puede fichar desde cualquier sitio</b>. Marca la ubicación del taller para limitarlo.</>}
          </div>

          <div>
            <p className="text-[17px] font-bold text-[#0f2a44]">1. Ubicación del taller</p>
            <p className="mt-1 text-[15px] text-slate-600">Hazlo con el móvil estando en el taller.</p>
            <Button full className="mt-3" icon="clock" disabled={busy} onClick={() => void usarAqui()}>
              {busy ? "Buscando tu ubicación…" : "Usar mi ubicación actual"}
            </Button>
            {centro && (
              <p className="mt-2 text-[15px] text-slate-600">
                {centro.lat.toFixed(5)}, {centro.lon.toFixed(5)}
                {centro.precision ? ` · precisión ±${centro.precision} m` : ""} ·{" "}
                <a href={mapa} target="_blank" rel="noreferrer" className="font-semibold text-[#0f2a44] underline">ver en el mapa</a>
              </p>
            )}
          </div>

          <div>
            <p className="text-[17px] font-bold text-[#0f2a44]">2. Distancia permitida</p>
            <Field label="Radio alrededor del taller">
              <select className={inputCls} value={radio} onChange={(e) => setRadio(Number(e.target.value))}>
                {RADIOS.map((r) => <option key={r} value={r}>{r >= 1000 ? `${r / 1000} km` : `${r} m`}</option>)}
              </select>
            </Field>
            <p className="mt-1 text-[14px] text-slate-500">Se da un margen por la precisión del GPS del móvil (como mucho 100 m).</p>
          </div>

          {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}

          <Button full size="lg" disabled={busy || !centro} onClick={() => void guardar()}>Guardar</Button>
          {zona && <Button full kind="outline" disabled={busy} onClick={() => void quitar()}>Quitar el límite</Button>}
        </div>
      )}
      <Toast message={toast} />
    </Shell>
  );
}
