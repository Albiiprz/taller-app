// Hoja de presupuesto (ver apps/api/src/presupuesto): con número y respuesta solo antes de empezar el trabajo; después, solo una copia de la orden.
import { apiFetch, unwrap } from "./ordersApi";
import type { AuthVia } from "./ordenApi";

export type HojaPresupuesto = {
  /** Por qué ya no se puede hacer ('' = sí). */
  cerrado: string;
  /** La orden a la que corresponde. */
  orden: string;
  /** El trabajo ya está terminado. */
  hecho: boolean;
  /** Lo que suma la orden importada, si no coincide con los conceptos. */
  importeOrden: number | null;
  numero: string | null;
  fecha: string | null;
  valido: string | null;
  caducado: boolean;
  estado: "PENDIENTE" | "ACEPTADO" | "NO_ACEPTADO";
  decididoPor: string | null;
  decididoVia: string | null;
  decididoEl: string | null;
  motivo: string | null;
  firma: string | null;
  cita: string | null;
  trabajo: string;
  entrega: string | null;
  cliente: { nombre: string; direccion: string; poblacion: string; nif: string; telefono: string };
  vehiculo: { matricula: string; modelo: string; bastidor: string };
};

export async function getHojaPresupuesto(id: string) {
  return unwrap(await apiFetch<HojaPresupuesto>(`/work-orders/${id}/hoja-presupuesto`));
}
export async function crearHojaPresupuesto(id: string) {
  return unwrap(await apiFetch<HojaPresupuesto>(`/work-orders/${id}/hoja-presupuesto`, { method: "POST" }));
}
export async function decidirPresupuesto(id: string, b: { acepta: boolean; via: AuthVia; nombre?: string; motivo?: string; firma?: string; total?: number }) {
  return unwrap(await apiFetch<HojaPresupuesto>(`/work-orders/${id}/hoja-presupuesto/decidir`, { method: "POST", body: JSON.stringify(b) }));
}
export const textoAcepto = (matricula: string, total: string) => `Acepto el presupuesto de ${total} IVA incluido para ${matricula ? `el vehículo ${matricula}` : "el vehículo"}.`;
