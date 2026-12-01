import { apiFetch, unwrap } from "./ordersApi";
import type { AccionFichaje, PersonaFichaje } from "./fichajeApi";

type ApiWrapped<T> = { statusCode: number; data: T; error?: string | null };

/** Persona en «Quién está», con su ausencia de hoy (vacaciones, médico, baja, formación). */
export type PersonaEquipo = PersonaFichaje & { ausencia?: string | null };

/** Oficina anota un fichaje de otra persona (queda en Tolday como corrección aprobada por quien la anota). */
export async function anadirFichaje(userId: string, body: { tipo: AccionFichaje; fecha: string; hora: string; observaciones?: string }): Promise<void> {
  unwrap(await apiFetch<{ ok: boolean } | ApiWrapped<{ ok: boolean }>>(`/fichaje/equipo/${userId}/fichaje`, { method: "POST", body: JSON.stringify(body) }));
}
