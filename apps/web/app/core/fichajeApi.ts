import { apiFetch, unwrap } from "./ordersApi";

type ApiWrapped<T> = { statusCode: number; data: T; error?: string | null };

/** Fichajes con Tolday (registro oficial de jornada). */
export type EstadoFichaje = "out" | "working" | "break";
export type MiFichaje = { activo: boolean; enlazado: boolean; estado: EstadoFichaje; desde: string | null; entrada: string | null };
export type AccionFichaje = "entrada" | "pausa" | "vuelta" | "salida";
export type PersonaFichaje = { id: string; nombre: string; estado: EstadoFichaje; desde: string | null; entrada: string | null };

export async function getMiFichaje(): Promise<MiFichaje> {
  return unwrap(await apiFetch<MiFichaje | ApiWrapped<MiFichaje>>("/fichaje/yo"));
}

export async function fichar(accion: AccionFichaje): Promise<MiFichaje> {
  return unwrap(await apiFetch<MiFichaje | ApiWrapped<MiFichaje>>("/fichaje/yo", { method: "POST", body: JSON.stringify({ accion }) }));
}

export async function getEquipoFichaje(): Promise<{ activo: boolean; personas: PersonaFichaje[] }> {
  return unwrap(await apiFetch<{ activo: boolean; personas: PersonaFichaje[] } | ApiWrapped<{ activo: boolean; personas: PersonaFichaje[] }>>("/fichaje/equipo"));
}
