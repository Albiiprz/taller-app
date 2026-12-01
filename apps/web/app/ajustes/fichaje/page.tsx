'use client';

import { useEffect, useState } from "react";
import { Button, Empty, I, PageHeader, Shell, Toast } from "../../components/ds";
import { useSession } from "../../components/useSession";
import { getZonaFichaje, guardarZonaFichaje, pedirUbicacion, type ZonaFichaje } from "../../core/fichajeApi";

const RADIOS = [100, 200, 300, 500, 1000];
const textoRadio = (r: number) => (r >= 1000 ? `${r / 1000} km` : `${r} m`);

/** Zona de fichaje: limitar el fichaje a un radio alrededor del taller (solo Administración). */
export default function AjustesFichajePage() {
  const { hasRole } = useSession();
  const isAdmin = hasRole("Administración");
  const [zona, setZona] = useState<ZonaFichaje>(null);
  const [cargado, setCargado] = useState(false);
  const [limitar, setLimitar] = useState(false);
  const [centro, setCentro] = useState<{ lat: number; lon: number; precision?: number } | null>(null);
  const [radio, setRadio] = useState(200);
  const [busy, setBusy] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    if (!isAdmin) return;
    getZonaFichaje()
      .then((z) => { setZona(z); setLimitar(Boolean(z)); if (z) { setCentro({ lat: z.lat, lon: z.lon }); setRadio(z.radio); } })
      .catch((e) => setError(e instanceof Error ? e.message : "No pude cargar la zona."))
      .finally(() => setCargado(true));
  }, [isAdmin]);

  function flash(msg: string) { setToast(msg); setTimeout(() => setToast(""), 3500); }

  async function usarAqui() {
    setError("");
    setBuscando(true);
    const u = await pedirUbicacion();
    setBuscando(false);
    if (!u) return setError("No se ha podido obtener tu ubicación. Activa el permiso de ubicación del navegador.");
    setCentro({ lat: u.lat, lon: u.lon, precision: u.precision });
  }

  async function guardar() {
    setError("");
    if (limitar && !centro) return setError("Marca primero la ubicación del taller.");
    if (!limitar && zona && !window.confirm("¿Quitar el límite? Se podrá fichar desde cualquier sitio.")) return;
    setBusy(true);
    try {
      const z = limitar && centro ? await guardarZonaFichaje({ lat: centro.lat, lon: centro.lon, radio }) : await guardarZonaFichaje(null);
      setZona(z);
      if (!z) setCentro(null);
      flash(z ? `Guardado. Solo se puede fichar a menos de ${textoRadio(z.radio)} del taller.` : "Guardado. Se puede fichar desde cualquier sitio.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  }

  if (!isAdmin) {
    return (
      <Shell back="/administracion">
        <PageHeader title="Zona de fichaje" />
        <Empty>Solo Administración puede cambiar esto.</Empty>
      </Shell>
    );
  }

  const mapa = centro ? `https://www.google.com/maps?q=${centro.lat},${centro.lon}` : "";
  const sinCambios = limitar ? Boolean(zona && centro && zona.lat === centro.lat && zona.lon === centro.lon && zona.radio === radio) : !zona;

  return (
    <Shell back="/administracion">
      <PageHeader title="Zona de fichaje" />
      {!cargado ? <Empty>Cargando…</Empty> : (
        <div className="mx-auto max-w-md space-y-5">
          <button type="button" role="switch" aria-checked={limitar} onClick={() => setLimitar((v) => !v)}
            className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 px-4 py-4 text-left">
            <I name="pin" className="h-7 w-7 shrink-0 text-[#0f2a44]" strokeWidth={1.9} />
            <span className="flex-1 text-[18px] font-semibold text-[#0f2a44]">Limitar fichaje al taller</span>
            <span className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${limitar ? "bg-blue-600" : "bg-slate-300"}`}>
              <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${limitar ? "left-7" : "left-1"}`} />
            </span>
          </button>

          {!limitar && <p className="rounded-xl bg-amber-50 px-4 py-3 text-[16px] text-amber-900">Se puede fichar desde cualquier sitio (la ubicación se sigue guardando).</p>}

          {limitar && (
            <>
              <div>
                <p className="text-[18px] font-bold text-[#0f2a44]">Ubicación del taller</p>
                <p className="mt-1 text-[15px] text-slate-600">Hazlo con el móvil estando en el taller.</p>
                <Button full kind="outline" className="mt-3" icon="pin" disabled={buscando} onClick={() => void usarAqui()}>
                  {buscando ? "Buscando tu ubicación…" : centro ? "Volver a marcar aquí" : "Usar mi ubicación actual"}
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
                <p className="text-[18px] font-bold text-[#0f2a44]">Radio permitido</p>
                <div className="mt-3 grid grid-cols-3 gap-3">
                  {RADIOS.map((r) => (
                    <button key={r} type="button" onClick={() => setRadio(r)} aria-pressed={radio === r}
                      className={`rounded-xl border px-3 py-3 text-[18px] font-semibold transition ${radio === r ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-300 bg-white text-[#0f2a44] hover:bg-slate-50"}`}>
                      {textoRadio(r)}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[14px] text-slate-500">Se da un margen por la precisión del GPS del móvil (como mucho 100 m).</p>
              </div>
            </>
          )}

          {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}

          <Button full size="lg" icon="check" disabled={busy || sinCambios || (limitar && !centro)} onClick={() => void guardar()}>Guardar</Button>
        </div>
      )}
      <Toast message={toast} />
    </Shell>
  );
}
