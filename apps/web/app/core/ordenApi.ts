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

export type BudgetLine = { id: string; concept: string; qty: number; price: number; productId?: string | null };
export type AuthVia = "Firma" | "Teléfono" | "WhatsApp" | "Email";
export const AUTH_VIAS: AuthVia[] = ["Teléfono", "WhatsApp", "Firma", "Email"];

export type ExtraWork = {
  id: string;
  description: string;
  amount: number | null;
  productId: string | null;
  qty: number;
  status: "PENDIENTE" | "AUTORIZADO" | "RECHAZADO";
  authorizedBy: string | null;
  authorizedVia: AuthVia | null;
  authorizedAt: string | null;
  recordedBy: string | null;
  createdBy: string | null;
  createdAt: string;
};

export type OrdenBudget = {
  status: string;
  lines: BudgetLine[];
  total: number;
  totalWithExtras: number;
  accepted: boolean;
  authorizedBy: string | null;
  authorizedVia: AuthVia | null;
  authorizedAt: string | null;
  exists: boolean;
  extras: ExtraWork[];
};

export type OrdenStep = "citado" | "en_taller" | "listo" | "entregado";
export const STEP_LABEL: Record<OrdenStep, string> = {
  citado: "Citado",
  en_taller: "En taller",
  listo: "Listo",
  entregado: "Entregado",
};

export function stepOf(status: string): OrdenStep {
  if (status === "PROGRAMADA" || status === "PRE_ENTRADA") return "citado";
  if (status === "LISTO_ENTREGA") return "listo";
  if (status === "ENTREGADO" || status === "FACTURADO" || status === "CERRADO") return "entregado";
  return "en_taller";
}

export type OrdenSummary = {
  id: string;
  step: OrdenStep;
  status: string;
  seconds: number;
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  stockDiscountedAt: string | null;
  garantia: string;
};

/** Lo que el cliente marca antes de firmar la entrega. */
export type Elecciones = { piezas: "SI" | "NO"; imprevisto: "AVISO" | "PROCEDER"; autorizo: true };
export type OrdenSignature = {
  id: string;
  moment: "ENTRADA" | "ENTREGA";
  signerName: string;
  dataUrl: string;
  acceptedText: string | null;
  elecciones: Elecciones | null;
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

export async function getSummary(id: string) {
  return unwrap(await apiFetch<OrdenSummary>(`/work-orders/${id}/resumen`));
}
export async function empezar(id: string) {
  return unwrap(await apiFetch<OrdenSummary>(`/work-orders/${id}/empezar`, { method: "POST" }));
}
export async function terminar(id: string) {
  return unwrap(await apiFetch<OrdenSummary>(`/work-orders/${id}/terminar`, { method: "POST" }));
}

export async function getBudget(id: string) {
  return unwrap(await apiFetch<OrdenBudget>(`/work-orders/${id}/presupuesto`));
}
export async function saveBudgetLines(id: string, lines: BudgetLine[]) {
  return unwrap(await apiFetch<OrdenBudget>(`/work-orders/${id}/presupuesto`, { method: "PATCH", ...json({ lines }) }));
}
export async function addExtraWork(id: string, input: { description?: string; amount?: string; productId?: string; qty?: number }) {
  return unwrap(await apiFetch<OrdenBudget>(`/work-orders/${id}/trabajos-adicionales`, { method: "POST", ...json(input) }));
}
export async function decideExtraWork(id: string, extraId: string, input: { status: "AUTORIZADO" | "RECHAZADO"; authorizedBy?: string; authorizedVia: AuthVia }) {
  return unwrap(await apiFetch<OrdenBudget>(`/work-orders/${id}/trabajos-adicionales/${extraId}`, { method: "PATCH", ...json(input) }));
}

export async function listSignatures(id: string) {
  return unwrap(await apiFetch<OrdenSignature[]>(`/work-orders/${id}/firmas`));
}
export async function addSignature(id: string, input: { moment: "ENTRADA" | "ENTREGA"; signerName: string; dataUrl: string; elecciones?: Elecciones | null }) {
  return unwrap(await apiFetch<OrdenSignature[]>(`/work-orders/${id}/firmas`, { method: "POST", ...json(input) }));
}

export async function listTachoReminders(days = 31) {
  return unwrap(await apiFetch<TachoReminder[]>(`/work-orders/avisos/revision-tacografo?dias=${days}`));
}
export async function markTachoReminderDone(vehicleId: string) {
  return unwrap(await apiFetch<{ done: true }>(`/work-orders/avisos/revision-tacografo/${vehicleId}/hecho`, { method: "POST" }));
}

// ── IVA: el catálogo y el presupuesto van sin IVA; al cliente se le enseña con IVA ──
export const IVA_PCT = 21;
export function conIva(base: number) {
  const b = Math.round(base * 100) / 100;
  const iva = Math.round(b * IVA_PCT) / 100;
  return { base: b, iva, total: Math.round((b + iva) * 100) / 100 };
}
export function eur(n: number) {
  return `${n.toFixed(2).replace(".", ",")} €`;
}

// ── Por facturar: entregados que aún no se han facturado ──
export type PorFacturar = {
  id: string;
  plate: string;
  clientName: string | null;
  deliveredAt: string;
  base: number;
  iva: number;
  total: number;
};

export async function listPorFacturar() {
  return unwrap(await apiFetch<PorFacturar[]>(`/work-orders/facturacion/pendientes`));
}
export async function marcarFacturado(id: string) {
  return unwrap(await apiFetch<{ invoiced: true }>(`/work-orders/${id}/facturado`, { method: "POST" }));
}
