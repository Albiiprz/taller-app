import { apiFetch } from "./pushApi";

export type Aviso = { id: string; type: string; title: string; body: string; url: string | null; createdAt: string; read: boolean };
export type PrefAviso = { tipo: string; label: string; on: boolean };
export type CitaManana = {
  id: string; workOrderId: string | null; hora: string; cliente: string | null; telefono: string | null;
  matricula: string | null; trabajo: string; tecnico: string | null; enviado: boolean; whatsappUrl: string | null;
};

export const listAvisos = () => apiFetch<{ unread: number; items: Aviso[] }>("/avisos");
export const avisosSinLeer = () => apiFetch<{ unread: number }>("/avisos/sin-leer");
export const marcarAvisosLeidos = () => apiFetch<{ unread: number }>("/avisos/leidos", { method: "POST", body: "{}" });
export const prefsAvisos = () => apiFetch<PrefAviso[]>("/avisos/preferencias");
export const setPrefAviso = (tipo: string, on: boolean) =>
  apiFetch<PrefAviso[]>("/avisos/preferencias", { method: "PUT", body: JSON.stringify({ tipo, on }) });
export const citasManana = () =>
  apiFetch<{ day: string; label: string; fecha: string; items: CitaManana[] }>("/avisos/citas-manana");
export const marcarRecordatorio = (id: string, enviado: boolean) =>
  apiFetch<{ ok: boolean }>(`/avisos/citas-manana/${id}/enviado`, { method: "POST", body: JSON.stringify({ enviado }) });
