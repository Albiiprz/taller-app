import { apiFetch, unwrap } from "./ordersApi";

// Orden de reparación: fotos, presupuesto, autorizaciones, hoja (bloques A–G) y firmas.

export type OrdenPhoto = {
  id: string;
  tag: "Recepción" | "Avería" | "Reparación" | "Entrega" | "Material";
  dataUrl: string;
  actorRole: string | null;
  actorName: string | null;
  origin: "movil" | "web";
  createdAt: string;
};

export type BudgetLine = { id: string; concept: string; qty: number; price: number };
export type BudgetStatus = "BORRADOR" | "ENVIADO" | "APROBADO" | "RECHAZADO";
export type AuthVia = "Firma" | "Teléfono" | "WhatsApp" | "Email";
export const AUTH_VIAS: AuthVia[] = ["Firma", "Teléfono", "WhatsApp", "Email"];

export type ExtraWork = {
  id: string;
  description: string;
  amount: number | null;
  status: "PENDIENTE" | "AUTORIZADO" | "RECHAZADO";
  authorizedBy: string | null;
  authorizedVia: AuthVia | null;
  authorizedAt: string | null;
  recordedBy: string | null;
  createdBy: string | null;
  createdAt: string;
};

export type OrdenBudget = {
  status: BudgetStatus;
  lines: BudgetLine[];
  authorizedBy: string | null;
  authorizedVia: AuthVia | null;
  authorizedAt: string | null;
  recordedBy: string | null;
  internalApprovedBy: string | null;
  internalApprovedAt: string | null;
  updatedAt: string | null;
  exists: boolean;
  extras: ExtraWork[];
};

export type SheetSection = "recepcion" | "inspeccion" | "ejecucion" | "entrega";
export type SheetData = Record<string, string | boolean | string[] | null | undefined>;

export type OrdenSignature = {
  id: string;
  moment: "ENTRADA" | "ENTREGA";
  signerName: string;
  dataUrl: string;
  recordedBy: string | null;
  createdAt: string;
};

export type TachoReminder = {
  vehicleId: string;
  plate: string;
  model: string | null;
  nextRevision: string;
  overdue: boolean;
  clientName: string | null;
  clientPhone: string | null;
  clientCompany: string | null;
};

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

export async function listPhotos(id: string) {
  return unwrap(await apiFetch<OrdenPhoto[]>(`/work-orders/${id}/fotos`));
}
export async function addPhoto(id: string, input: { tag: OrdenPhoto["tag"]; dataUrl: string; origin?: "movil" | "web"; createdAt?: string }) {
  return unwrap(await apiFetch<{ id: string }>(`/work-orders/${id}/fotos`, { method: "POST", ...json(input) }));
}
export async function deletePhoto(id: string, photoId: string) {
  return unwrap(await apiFetch<{ deleted: true }>(`/work-orders/${id}/fotos/${photoId}`, { method: "DELETE" }));
}

export async function getBudget(id: string) {
  return unwrap(await apiFetch<OrdenBudget>(`/work-orders/${id}/presupuesto`));
}
export async function saveBudget(
  id: string,
  input: { status?: BudgetStatus; lines?: BudgetLine[]; authorizedBy?: string; authorizedVia?: AuthVia; authorizedAt?: string },
) {
  return unwrap(await apiFetch<OrdenBudget>(`/work-orders/${id}/presupuesto`, { method: "PATCH", ...json(input) }));
}
export async function setInternalApproval(id: string, approved: boolean) {
  return unwrap(await apiFetch<OrdenBudget>(`/work-orders/${id}/presupuesto/aprobacion-interna`, { method: "POST", ...json({ approved }) }));
}
export async function addExtraWork(id: string, input: { description: string; amount?: string }) {
  return unwrap(await apiFetch<OrdenBudget>(`/work-orders/${id}/trabajos-adicionales`, { method: "POST", ...json(input) }));
}
export async function decideExtraWork(
  id: string,
  extraId: string,
  input: { status: "AUTORIZADO" | "RECHAZADO"; authorizedBy: string; authorizedVia: AuthVia },
) {
  return unwrap(await apiFetch<OrdenBudget>(`/work-orders/${id}/trabajos-adicionales/${extraId}`, { method: "PATCH", ...json(input) }));
}

export async function getSheet(id: string) {
  return unwrap(await apiFetch<{ data: SheetData; updatedAt: string | null }>(`/work-orders/${id}/hoja`));
}
export async function saveSheet(id: string, section: SheetSection, fields: SheetData) {
  return unwrap(await apiFetch<{ data: SheetData; updatedAt: string | null }>(`/work-orders/${id}/hoja`, { method: "PATCH", ...json({ section, fields }) }));
}

export async function listSignatures(id: string) {
  return unwrap(await apiFetch<OrdenSignature[]>(`/work-orders/${id}/firmas`));
}
export async function addSignature(id: string, input: { moment: "ENTRADA" | "ENTREGA"; signerName: string; dataUrl: string }) {
  return unwrap(await apiFetch<OrdenSignature[]>(`/work-orders/${id}/firmas`, { method: "POST", ...json(input) }));
}

export async function listTachoReminders(days = 31) {
  return unwrap(await apiFetch<TachoReminder[]>(`/work-orders/avisos/revision-tacografo?dias=${days}`));
}
export async function markTachoReminderDone(vehicleId: string) {
  return unwrap(await apiFetch<{ done: true }>(`/work-orders/avisos/revision-tacografo/${vehicleId}/hecho`, { method: "POST" }));
}
