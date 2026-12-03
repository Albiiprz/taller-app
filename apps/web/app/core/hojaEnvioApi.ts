// Mandar la hoja al cliente (WhatsApp o correo) y tener al día su móvil y su correo (ver apps/api/src/hoja-envio).
import { apiFetch, unwrap } from "./ordersApi";

export type Contacto = { movil: string; email: string; correoListo: boolean };
export type Envio = { canal: "WHATSAPP" | "EMAIL"; para: string; por: string | null; cuando: string };

const post = (body: unknown) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export async function getContacto(id: string): Promise<Contacto> {
  return unwrap(await apiFetch<Contacto>(`/work-orders/${id}/contacto`));
}
export async function guardarContacto(id: string, c: { movil?: string; email?: string }): Promise<Contacto & { guardado: boolean }> {
  return unwrap(await apiFetch<Contacto & { guardado: boolean }>(`/work-orders/${id}/contacto`, post(c)));
}
export async function getEnvios(id: string): Promise<Envio[]> {
  return unwrap(await apiFetch<Envio[]>(`/work-orders/${id}/hoja/envios`));
}
export async function enviarPorCorreo(id: string, email: string): Promise<Envio[]> {
  return unwrap(await apiFetch<Envio[]>(`/work-orders/${id}/hoja/email`, post({ email })));
}
export type Whatsapp = { numero: string; texto: string; imagen: string; envios: Envio[] };
export async function prepararWhatsapp(id: string, movil: string): Promise<Whatsapp> {
  return unwrap(await apiFetch<Whatsapp>(`/work-orders/${id}/hoja/whatsapp`, post({ movil })));
}

/** 612345678 → «612 345 678» */
export function verMovil(m: string) {
  return /^\d{9}$/.test(m) ? `${m.slice(0, 3)} ${m.slice(3, 6)} ${m.slice(6)}` : m;
}
