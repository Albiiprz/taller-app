import { apiFetch, unwrap } from "./ordersApi";

type ApiWrapped<T> = { statusCode: number; data: T; error?: string | null };

/** Fichajes con Tolday (registro oficial de jornada). */
export type EstadoFichaje = "out" | "working" | "break";
export type TramoHorario = { inicio: string; fin: string };
export type MiFichaje = { activo: boolean; enlazado: boolean; estado: EstadoFichaje; desde: string | null; entrada: string | null; hoyFichado: boolean; horario: TramoHorario[]; zonaRadio?: number | null };
export type Ubicacion = { lat: number; lon: number; precision: number };
export type AccionFichaje = "entrada" | "pausa" | "vuelta" | "salida";
export type PersonaFichaje = { id: string; nombre: string; estado: EstadoFichaje; desde: string | null; entrada: string | null };

export async function getMiFichaje(): Promise<MiFichaje> {
  return unwrap(await apiFetch<MiFichaje | ApiWrapped<MiFichaje>>("/fichaje/yo"));
}

export async function fichar(accion: AccionFichaje, ubicacion?: Ubicacion | null): Promise<MiFichaje> {
  return unwrap(await apiFetch<MiFichaje | ApiWrapped<MiFichaje>>("/fichaje/yo", { method: "POST", body: JSON.stringify({ accion, ...(ubicacion ?? {}) }) }));
}

export type ZonaFichaje = { lat: number; lon: number; radio: number } | null;

export async function getZonaFichaje(): Promise<ZonaFichaje> {
  return unwrap(await apiFetch<{ zona: ZonaFichaje } | ApiWrapped<{ zona: ZonaFichaje }>>("/fichaje/zona")).zona;
}

export async function guardarZonaFichaje(zona: { lat: number; lon: number; radio: number } | null): Promise<ZonaFichaje> {
  const body = zona ? zona : { quitar: true };
  return unwrap(await apiFetch<{ zona: ZonaFichaje } | ApiWrapped<{ zona: ZonaFichaje }>>("/fichaje/zona", { method: "PUT", body: JSON.stringify(body) })).zona;
}

/** Ubicación del móvil en este momento (null si no hay permiso o tarda demasiado). */
export function pedirUbicacion(): Promise<Ubicacion | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, precision: Math.round(pos.coords.accuracy) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}

export async function getEquipoFichaje(): Promise<{ activo: boolean; personas: PersonaFichaje[] }> {
  return unwrap(await apiFetch<{ activo: boolean; personas: PersonaFichaje[] } | ApiWrapped<{ activo: boolean; personas: PersonaFichaje[] }>>("/fichaje/equipo"));
}
