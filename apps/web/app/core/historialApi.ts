import { apiFetch, unwrap } from "./ordersApi";

type ApiWrapped<T> = { statusCode: number; data: T; error?: string | null };

export type TipoHistorial = "entrada" | "pausa" | "vuelta" | "salida" | "peticion" | "rechazo" | "otro";
export type OrigenHistorial = "app" | "automatico" | "correccion" | "anotado" | "tolday";
export type FichajeHistorial = {
  id: string; persona: string; tipo: TipoHistorial; origen: OrigenHistorial; hora: string; registrado: string;
  lat: number | null; lon: number | null; precision: number | null; distancia: number | null; enZona: boolean | null;
  nota: string | null; antes: string | null; motivo: string | null; revision: string | null;
  estado: "pending" | "approved" | "rejected" | "cancelled" | null;
  pide: Array<{ tipo: TipoHistorial; antes: string | null; propuesta: string }>;
};
export type Historial = { activo: boolean; personas: Array<{ id: string; nombre: string }>; zona: { radio: number } | null; recortado: boolean; fichajes: FichajeHistorial[] };

/** Historial de fichajes (solo Administración). */
export async function getHistorial(desde: string, hasta: string, persona?: string): Promise<Historial> {
  const q = new URLSearchParams({ desde, hasta, ...(persona ? { persona } : {}) });
  return unwrap(await apiFetch<Historial | ApiWrapped<Historial>>(`/fichaje/historial?${q}`));
}
