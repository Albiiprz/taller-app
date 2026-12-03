import type { OtItem, OtPriority, OtStatus } from "./workflow";
import { getAccessToken, handleSessionExpired, refreshAccessToken } from "./authApi";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "/api";

export type AppRole =
  | "Administración"
  | "Oficina"
  | "Jefe de Taller"
  | "Técnico"
  | "Contabilidad"
  | "Inventario";

type ApiWorkOrder = {
  id: string;
  plate: string;
  title: string;
  priority: OtPriority;
  status: OtStatus;
  clientName?: string | null;
  clientPhone?: string | null;
  clientEmail?: string | null;
  vehicleModel?: string | null;
  appointmentStart?: string | null;
  appointmentEnd?: string | null;
  appointmentWorkType?: string | null;
  appointmentNotes?: string | null;
  appointmentId?: string | null;
  technicianName?: string | null;
  assignedToUserId?: number | null;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

type ApiAuditEvent = {
  id: string;
  workOrderId: string;
  eventType: string;
  message: string;
  actorRole: AppRole | null;
  actorName: string | null;
  origin: string;
  reason: string | null;
  beforeData: unknown | null;
  afterData: unknown | null;
  createdAt: string;
};

export type WorkOrderAuditEvent = {
  id: string;
  type: "estado" | "nota" | "checklist" | "tiempo" | "presupuesto" | "material";
  message: string;
  actorRole: AppRole | null;
  actorName: string | null;
  origin: string;
  reason: string | null;
  beforeData: unknown | null;
  afterData: unknown | null;
  createdAt: string;
};

type ApiWorkOrderNote = {
  id: string;
  workOrderId: string;
  text: string;
  actorRole: AppRole | null;
  actorName: string | null;
  origin: string;
  createdAt: string;
};

type ApiWorkOrderChecklist = {
  workOrderId: string;
  km: string;
  fuel: "Vacío" | "1/4" | "1/2" | "3/4" | "Lleno";
  damages: boolean;
  damagesText: string;
  hasKeys: boolean;
  hasDocs: boolean;
  hasTachoCard: boolean;
  tachoIssue: boolean;
  extra: string;
  updatedAt: string;
};

type ApiWorkOrderTime = {
  workOrderId: string;
  totalSeconds: number;
  running: boolean;
  startedAt: string | null;
  updatedAt: string;
  sessions: ApiWorkOrderTimeSession[];
};

type ApiWorkOrderTimeSession = {
  id: string;
  workOrderId: string;
  startedAt: string;
  endedAt: string | null;
  totalSeconds: number;
  actorRole: AppRole | null;
  actorName: string | null;
  origin: string;
  reason: string | null;
  createdAt: string;
};

type ApiInventoryProduct = {
  id: string;
  name: string;
  description: string;
  stock: number;
  minStock: number;
  unit: "ud" | "l" | "m";
  location: string;
  barcode: string | null;
  /** Precio de venta sin IVA (tarifa). null = sin precio. */
  price: number | null;
  /** 'pieza' lleva stock; 'servicio' (mano de obra) solo precio. */
  kind: "pieza" | "servicio";
  /** Servicio: minutos de mano de obra a mano (null = la media de las órdenes), su media y en cuántas órdenes. */
  laborMinutes: number | null;
  laborAvgMinutes: number | null;
  laborOrders: number;
  createdAt: string;
  updatedAt: string;
};

type ApiConsumeMaterialResponse = {
  product: ApiInventoryProduct;
  move: {
    id: string;
    productId: string;
    qty: number;
    reason: string;
    label: string;
    workOrderId: string | null;
    actorRole: AppRole | null;
    actorName: string | null;
    origin: string;
    createdAt: string;
  };
};

type ApiInventoryMove = {
  id: string;
  productId: string;
  productName: string;
  productUnit: "ud" | "l" | "m";
  qty: number;
  reason: string;
  label: string;
  workOrderId: string | null;
  workOrderPlate: string | null;
  actorName: string | null;
  origin: string;
  createdAt: string;
};

export type WorkOrderNote = {
  id: string;
  text: string;
  actorRole: AppRole | null;
  actorName: string | null;
  origin: string;
  createdAt: string;
};

export type WorkOrderChecklist = {
  km: string;
  fuel: "Vacío" | "1/4" | "1/2" | "3/4" | "Lleno";
  damages: boolean;
  damagesText: string;
  hasKeys: boolean;
  hasDocs: boolean;
  hasTachoCard: boolean;
  tachoIssue: boolean;
  extra: string;
  updatedAt: string;
};

export type WorkOrderTime = {
  totalSeconds: number;
  running: boolean;
  startedAt: string | null;
  updatedAt: string;
  sessions: WorkOrderTimeSession[];
};

export type WorkOrderTimeSession = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  totalSeconds: number;
  actorRole: AppRole | null;
  actorName: string | null;
  origin: string;
  reason: string | null;
  createdAt: string;
};

export type InventoryProduct = {
  id: string;
  name: string;
  description: string;
  stock: number;
  minStock: number;
  unit: "ud" | "l" | "m";
  location: string;
  barcode: string | null;
  /** Precio de venta sin IVA (tarifa). null = sin precio. */
  price: number | null;
  /** 'pieza' lleva stock; 'servicio' (mano de obra) solo precio. */
  kind: "pieza" | "servicio";
  /** Servicio: minutos de mano de obra a mano (null = la media de las órdenes), su media y en cuántas órdenes. */
  laborMinutes: number | null;
  laborAvgMinutes: number | null;
  laborOrders: number;
  createdAt: string;
  updatedAt: string;
};

export type InventoryMove = {
  id: string;
  productId: string;
  productName: string;
  productUnit: "ud" | "l" | "m";
  qty: number;
  reason: string;
  label: string;
  workOrderId: string | null;
  workOrderPlate: string | null;
  actorName: string | null;
  origin: string;
  createdAt: string;
};

// Citas de Google sin datos: llevan un código interno de matrícula y un cliente de relleno.
export const NO_PLATE = "Sin matrícula";
export function hasNoPlate(plate?: string | null): boolean {
  return !plate?.trim() || plate === NO_PLATE || /^(GCAL-|SIN[ -]*MATR)/i.test(plate.trim());
}
export function cleanClientName(name?: string | null): string | null {
  return !name?.trim() || name.trim().toLowerCase() === "cliente google" ? null : name;
}
/** «el vehículo 1234ABC», o solo «el vehículo» si la cita no trae matrícula. */
export function vehicleText(plate?: string | null): string {
  return hasNoPlate(plate) ? "el vehículo" : `el vehículo ${plate}`;
}

function mapApiOrderToOtItem(row: ApiWorkOrder): OtItem {
  return {
    id: row.id,
    plate: hasNoPlate(row.plate) ? NO_PLATE : row.plate,
    title: row.title,
    clientName: cleanClientName(row.clientName),
    clientPhone: row.clientPhone ?? null,
    clientEmail: row.clientEmail ?? null,
    vehicleModel: row.vehicleModel ?? null,
    appointmentStart: row.appointmentStart ?? null,
    appointmentEnd: row.appointmentEnd ?? null,
    appointmentWorkType: row.appointmentWorkType ?? null,
    appointmentNotes: row.appointmentNotes ?? null,
    appointmentId: row.appointmentId ?? null,
    technicianName: row.technicianName ?? null,
    prio: row.priority,
    stage: row.status,
    assignedToUserId: row.assignedToUserId ? String(row.assignedToUserId) : null,
    scheduledStart: row.scheduledStart ?? null,
    scheduledEnd: row.scheduledEnd ?? null,
    archivedAt: row.archivedAt ?? null,
    createdAt: row.createdAt ?? null,
  };
}

function mapAuditType(eventType: string): WorkOrderAuditEvent["type"] {
  if (eventType === "estado") return "estado";
  if (eventType === "nota") return "nota";
  if (eventType === "checklist") return "checklist";
  if (eventType === "tiempo") return "tiempo";
  if (eventType === "presupuesto") return "presupuesto";
  if (eventType === "material") return "material";
  return "nota";
}

function humanizeApiMessage(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("deb es indicar el motivo") || lower.includes("debes indicar el motivo")) {
    return message;
  }
  if (lower.includes("no se pudo conectar")) {
    return "No se pudo hablar con el sistema. Revisa internet o que el servidor esté encendido.";
  }
  if (lower.includes("not found") || lower.includes("no encontrada")) {
    return "No hemos encontrado ese dato.";
  }
  if (lower.includes("invalid") || lower.includes("inválid")) {
    return "Hay un dato que no es válido. Revísalo y vuelve a intentarlo.";
  }
  if (lower.startsWith("error api")) {
    return "Ha habido un problema al guardar o cargar los datos.";
  }
  return message;
}

export async function apiFetch<T>(path: string, init?: RequestInit, triedRefresh = false): Promise<T> {
  const token = getAccessToken();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
  } catch {
    throw new Error("No se pudo hablar con el sistema. Revisa internet o que el servidor esté encendido.");
  }

  if (!res.ok) {
    if (res.status === 401) {
      if (!triedRefresh && (await refreshAccessToken())) return apiFetch<T>(path, init, true);
      handleSessionExpired(Boolean(token));
    }
    let message = `Error API ${res.status}`;
    try {
      const body = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(body?.message)) message = body.message.join(", ");
      else if (typeof body?.message === "string") message = body.message;
    } catch {
      // ignore body parse errors
    }
    throw new Error(humanizeApiMessage(message));
  }

  return (await res.json()) as T;
}

type ApiWrapped<T> = { statusCode: number; data: T; error?: string | null };

export function unwrap<T>(payload: T | ApiWrapped<T>): T {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "statusCode" in (payload as Record<string, unknown>) &&
    "data" in (payload as Record<string, unknown>)
  ) {
    return (payload as ApiWrapped<T>).data;
  }
  return payload as T;
}

export async function listWorkOrders(status?: OtStatus): Promise<OtItem[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  const rows = await apiFetch<ApiWorkOrder[]>(`/work-orders${query}`);
  return rows.map(mapApiOrderToOtItem);
}

export async function getWorkOrderById(id: string): Promise<OtItem> {
  const row = await apiFetch<ApiWorkOrder>(`/work-orders/${encodeURIComponent(id)}`);
  return mapApiOrderToOtItem(row);
}

export async function createWorkOrder(input: {
  plate: string;
  title: string;
  priority: OtPriority;
  clientName?: string;
  clientPhone?: string;
  actorRole?: AppRole;
  actorName?: string;
}): Promise<OtItem> {
  const row = await apiFetch<ApiWorkOrder>("/work-orders", {
    method: "POST",
    body: JSON.stringify({
      plate: input.plate,
      title: input.title,
      priority: input.priority,
      clientName: input.clientName,
      clientPhone: input.clientPhone,
      actorRole: input.actorRole,
      actorName: input.actorName,
    }),
  });
  return mapApiOrderToOtItem(row);
}

export async function updateWorkOrderStatus(input: {
  id: string;
  toStatus: OtStatus;
  actorRole: AppRole;
  actorName?: string;
  reason: string;
  force?: boolean;
  origin?: string;
}): Promise<OtItem> {
  const row = await apiFetch<ApiWorkOrder>(`/work-orders/${encodeURIComponent(input.id)}/status`, {
    method: "PATCH",
    body: JSON.stringify({
      toStatus: input.toStatus,
      actorRole: input.actorRole,
      actorName: input.actorName,
      reason: input.reason,
      force: input.force ?? false,
      origin: input.origin ?? "web",
    }),
  });
  return mapApiOrderToOtItem(row);
}

export async function getWorkOrderAudit(id: string): Promise<WorkOrderAuditEvent[]> {
  const rows = await apiFetch<ApiAuditEvent[]>(`/work-orders/${encodeURIComponent(id)}/audit`);
  return rows.map((row) => ({
    id: row.id,
    type: mapAuditType(row.eventType),
    message: row.message,
    actorRole: row.actorRole,
    actorName: row.actorName,
    origin: row.origin,
    reason: row.reason,
    beforeData: row.beforeData,
    afterData: row.afterData,
    createdAt: row.createdAt,
  }));
}

export async function getWorkOrderNotes(id: string): Promise<WorkOrderNote[]> {
  const rows = await apiFetch<ApiWorkOrderNote[]>(`/work-orders/${encodeURIComponent(id)}/notes`);
  return rows.map((row) => ({
    id: row.id,
    text: row.text,
    actorRole: row.actorRole,
    actorName: row.actorName,
    origin: row.origin,
    createdAt: row.createdAt,
  }));
}

export async function createWorkOrderNote(input: {
  id: string;
  text: string;
  actorRole?: AppRole;
  actorName?: string;
  origin?: string;
}): Promise<WorkOrderNote> {
  const row = await apiFetch<ApiWorkOrderNote>(`/work-orders/${encodeURIComponent(input.id)}/notes`, {
    method: "POST",
    body: JSON.stringify({
      text: input.text,
      actorRole: input.actorRole,
      actorName: input.actorName,
      origin: input.origin ?? "web",
    }),
  });
  return {
    id: row.id,
    text: row.text,
    actorRole: row.actorRole,
    actorName: row.actorName,
    origin: row.origin,
    createdAt: row.createdAt,
  };
}

export async function getWorkOrderChecklist(id: string): Promise<WorkOrderChecklist> {
  const row = await apiFetch<ApiWorkOrderChecklist>(`/work-orders/${encodeURIComponent(id)}/checklist`);
  return {
    km: row.km,
    fuel: row.fuel,
    damages: row.damages,
    damagesText: row.damagesText,
    hasKeys: row.hasKeys,
    hasDocs: row.hasDocs,
    hasTachoCard: row.hasTachoCard,
    tachoIssue: row.tachoIssue,
    extra: row.extra,
    updatedAt: row.updatedAt,
  };
}

export async function upsertWorkOrderChecklist(input: {
  id: string;
  checklist: Partial<WorkOrderChecklist>;
  actorRole?: AppRole;
  actorName?: string;
  reason?: string;
  origin?: string;
}): Promise<WorkOrderChecklist> {
  const row = await apiFetch<ApiWorkOrderChecklist>(`/work-orders/${encodeURIComponent(input.id)}/checklist`, {
    method: "PATCH",
    body: JSON.stringify({
      ...input.checklist,
      actorRole: input.actorRole,
      actorName: input.actorName,
      reason: input.reason,
      origin: input.origin ?? "web",
    }),
  });

  return {
    km: row.km,
    fuel: row.fuel,
    damages: row.damages,
    damagesText: row.damagesText,
    hasKeys: row.hasKeys,
    hasDocs: row.hasDocs,
    hasTachoCard: row.hasTachoCard,
    tachoIssue: row.tachoIssue,
    extra: row.extra,
    updatedAt: row.updatedAt,
  };
}

export async function getWorkOrderTime(id: string): Promise<WorkOrderTime> {
  const row = await apiFetch<ApiWorkOrderTime>(`/work-orders/${encodeURIComponent(id)}/time`);
  return {
    totalSeconds: row.totalSeconds,
    running: row.running,
    startedAt: row.startedAt,
    updatedAt: row.updatedAt,
    sessions: row.sessions.map((session) => ({
      id: session.id,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      totalSeconds: session.totalSeconds,
      actorRole: session.actorRole,
      actorName: session.actorName,
      origin: session.origin,
      reason: session.reason,
      createdAt: session.createdAt,
    })),
  };
}

export async function startWorkOrderTime(input: {
  id: string;
  actorRole?: AppRole;
  actorName?: string;
  reason?: string;
  origin?: string;
}): Promise<WorkOrderTime> {
  const row = await apiFetch<ApiWorkOrderTime>(`/work-orders/${encodeURIComponent(input.id)}/time/start`, {
    method: "POST",
    body: JSON.stringify({
      actorRole: input.actorRole,
      actorName: input.actorName,
      reason: input.reason,
      origin: input.origin ?? "web",
    }),
  });
  return {
    totalSeconds: row.totalSeconds,
    running: row.running,
    startedAt: row.startedAt,
    updatedAt: row.updatedAt,
    sessions: row.sessions.map((session) => ({
      id: session.id,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      totalSeconds: session.totalSeconds,
      actorRole: session.actorRole,
      actorName: session.actorName,
      origin: session.origin,
      reason: session.reason,
      createdAt: session.createdAt,
    })),
  };
}

export async function stopWorkOrderTime(input: {
  id: string;
  actorRole?: AppRole;
  actorName?: string;
  reason?: string;
  origin?: string;
}): Promise<WorkOrderTime> {
  const row = await apiFetch<ApiWorkOrderTime>(`/work-orders/${encodeURIComponent(input.id)}/time/stop`, {
    method: "POST",
    body: JSON.stringify({
      actorRole: input.actorRole,
      actorName: input.actorName,
      reason: input.reason,
      origin: input.origin ?? "web",
    }),
  });
  return {
    totalSeconds: row.totalSeconds,
    running: row.running,
    startedAt: row.startedAt,
    updatedAt: row.updatedAt,
    sessions: row.sessions.map((session) => ({
      id: session.id,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      totalSeconds: session.totalSeconds,
      actorRole: session.actorRole,
      actorName: session.actorName,
      origin: session.origin,
      reason: session.reason,
      createdAt: session.createdAt,
    })),
  };
}

export async function listInventoryProducts(): Promise<InventoryProduct[]> {
  const raw = await apiFetch<ApiInventoryProduct[] | ApiWrapped<ApiInventoryProduct[]>>("/work-orders/inventory/products");
  return unwrap(raw);
}

export async function findInventoryProductByBarcode(barcode: string): Promise<InventoryProduct> {
  const raw = await apiFetch<ApiInventoryProduct | ApiWrapped<ApiInventoryProduct>>(
    `/work-orders/inventory/products/by-barcode/${encodeURIComponent(barcode)}`,
  );
  return unwrap(raw);
}

export async function createInventoryProduct(input: {
  id: string;
  name: string;
  description?: string;
  stock?: number;
  minStock?: number;
  unit?: "ud" | "l" | "m";
  location?: string;
  barcode?: string;
  price?: number | null;
  kind?: "pieza" | "servicio";
  laborMinutes?: number | null;
}): Promise<InventoryProduct> {
  const raw = await apiFetch<ApiInventoryProduct | ApiWrapped<ApiInventoryProduct>>("/work-orders/inventory/products", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return unwrap(raw);
}

export async function updateInventoryProduct(input: {
  id: string;
  name?: string;
  description?: string;
  minStock?: number;
  unit?: "ud" | "l" | "m";
  location?: string;
  barcode?: string;
  price?: number | null;
  kind?: "pieza" | "servicio";
  laborMinutes?: number | null;
}): Promise<InventoryProduct> {
  const raw = await apiFetch<ApiInventoryProduct | ApiWrapped<ApiInventoryProduct>>(
    `/work-orders/inventory/products/${encodeURIComponent(input.id)}`,
    {
    method: "PATCH",
    body: JSON.stringify({
      name: input.name,
      description: input.description,
      minStock: input.minStock,
      unit: input.unit,
      location: input.location,
      barcode: input.barcode,
      price: input.price,
      kind: input.kind,
      laborMinutes: input.laborMinutes,
    }),
  });
  return unwrap(raw);
}

export async function deleteInventoryProduct(id: string): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>(`/work-orders/inventory/products/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function adjustInventoryStock(input: {
  id: string;
  delta: number;
  reason?: string;
  origin?: string;
}): Promise<{ product: InventoryProduct }> {
  const raw = await apiFetch<{ product: ApiInventoryProduct } | ApiWrapped<{ product: ApiInventoryProduct }>>(
    `/work-orders/inventory/products/${encodeURIComponent(input.id)}/adjust`,
    {
    method: "POST",
    body: JSON.stringify({
      delta: input.delta,
      reason: input.reason,
      origin: input.origin ?? "web",
    }),
  });
  const res = unwrap(raw);
  return {
    product: res.product,
  };
}

/** Pone la cantidad contada; la API apunta la diferencia como movimiento «recuento». */
export async function recountInventoryStock(id: string, quantity: number): Promise<{ product: InventoryProduct; difference: number }> {
  const raw = await apiFetch<{ product: ApiInventoryProduct; difference: number } | ApiWrapped<{ product: ApiInventoryProduct; difference: number }>>(
    `/work-orders/inventory/products/${encodeURIComponent(id)}/recount`,
    { method: "POST", body: JSON.stringify({ quantity }) },
  );
  return unwrap(raw);
}

export type InventoryImportResult = {
  created: number;
  updated: number;
  failed: number;
  lines: { line: number; code: string; status: "creado" | "actualizado" | "error"; message: string }[];
};

export async function importInventoryCsv(csv: string): Promise<InventoryImportResult> {
  const raw = await apiFetch<InventoryImportResult | ApiWrapped<InventoryImportResult>>("/work-orders/inventory/import", {
    method: "POST",
    body: JSON.stringify({ csv }),
  });
  return unwrap(raw);
}

export type AvailabilityTechnicianDay = {
  technicianId: string;
  name: string;
  dayStatus: "GREEN" | "YELLOW" | "RED";
  slots: {
    morning: Array<{ startAt: string; endAt: string }>;
    afternoon: Array<{ startAt: string; endAt: string }>;
  };
};

export type AvailabilityDayDetail = {
  date: string;
  status: "GREEN" | "YELLOW" | "RED";
  morningSlots: Array<{ startAt: string; endAt: string }>;
  afternoonSlots: Array<{ startAt: string; endAt: string }>;
};

export type AppointmentCreateInput = {
  client: { id?: number; newClient?: boolean; name: string; phone: string; email?: string; company?: string; type?: string };
  vehicle?: { plate?: string; vin?: string; model?: string; notes?: string };
  technicianId: string;
  startAt: string;
  endAt?: string;
  durationMinutes?: number;
  workType: string;
  notes?: string;
};

export type AppointmentCreateResponse = {
  appointment: {
    id: string;
    status: "ACTIVE" | "CANCELLED" | "DRAFT";
    technicianId: string;
    workOrderId: string;
    startAt: string;
    endAt: string;
  };
  workOrder: {
    id: string;
    status: string;
    assignedTo: string;
    scheduledStart: string;
    scheduledEnd: string;
  };
  whatsappUrl: string;
  whatsappAutoSent?: boolean;
  googleCalendar?: {
    enabled: boolean;
    synced: boolean;
    action: "created" | "updated" | "skipped" | "failed";
    eventId: string | null;
    eventUrl: string | null;
    error: string | null;
  };
};

export type AppointmentDraftInput = {
  client?: { id?: number; newClient?: boolean; name?: string; phone?: string; email?: string; company?: string; type?: string };
  vehicle?: { plate?: string; vin?: string; model?: string; notes?: string };
  workType?: string;
  notes?: string;
};

export type AppointmentDraftResponse = {
  appointment: AppointmentDetail;
  createdAsDraft: boolean;
};

export type AppointmentDetail = {
  id: string;
  status: "ACTIVE" | "CANCELLED" | "DRAFT";
  technicianId: string | null;
  workOrderId: string | null;
  startAt: string | null;
  endAt: string | null;
  workType: string | null;
  notes: string;
  client: {
    id: number | null;
    name: string | null;
    phone: string | null;
    email: string | null;
    company: string | null;
  };
  vehicle: {
    plate: string | null;
    vin: string | null;
    model: string | null;
    notes: string | null;
  };
  createdAt: string;
};

export type CalendarSummaryItem = {
  technicianId: string;
  name: string;
  /** Horario de ese día (solo en día/semana): para marcar las horas que no trabaja. */
  workHours?: Array<{ date: string; start: string; end: string }>;
  blocks: Array<{
    id: string;
    technicianId: string;
    type: "APPOINTMENT" | "VACATION" | "INTERNAL" | "MEDICAL" | "SICK_LEAVE" | "TRAINING";
    startAt: string;
    endAt: string;
    sourceId: string | null;
    isActive: boolean;
    note: string;
    createdAt: string;
    appointment?: {
      workType: string | null;
      notes: string | null;
      clientName: string | null;
      clientPhone: string | null;
      vehiclePlate: string | null;
      workOrderId: string | null;
      workOrderTitle: string | null;
      workOrderStatus: string | null;
    } | null;
  }>;
};

export type ApiUserRecord = {
  id: string;
  name: string;
  role: AppRole;
  roles?: AppRole[];
  login: string;
  mustChangePin?: boolean;
  phone?: string | null;
  email?: string | null;
  birthDate?: string | null;
  extra?: string | null;
  avatarDataUrl?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export async function getTechniciansAvailabilityByDate(input: {
  date: string;
  durationMinutes: number;
}): Promise<AvailabilityTechnicianDay[]> {
  const raw = await apiFetch<AvailabilityTechnicianDay[] | ApiWrapped<AvailabilityTechnicianDay[]>>(
    `/availability/technicians?date=${encodeURIComponent(input.date)}&durationMinutes=${encodeURIComponent(String(input.durationMinutes))}`,
  );
  return unwrap(raw);
}

export async function getTechnicianAvailabilityRange(input: {
  technicianId: string;
  from: string;
  to: string;
  durationMinutes: number;
}): Promise<AvailabilityDayDetail[]> {
  const raw = await apiFetch<AvailabilityDayDetail[] | ApiWrapped<AvailabilityDayDetail[]>>(
    `/availability/technicians/${encodeURIComponent(input.technicianId)}?from=${encodeURIComponent(input.from)}&to=${encodeURIComponent(input.to)}&durationMinutes=${encodeURIComponent(String(input.durationMinutes))}`,
  );
  return unwrap(raw);
}

export async function createAppointment(input: AppointmentCreateInput): Promise<AppointmentCreateResponse> {
  const raw = await apiFetch<AppointmentCreateResponse | ApiWrapped<AppointmentCreateResponse>>("/appointments", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return unwrap(raw);
}

export async function createAppointmentDraft(input: AppointmentDraftInput): Promise<AppointmentDraftResponse> {
  const raw = await apiFetch<AppointmentDraftResponse | ApiWrapped<AppointmentDraftResponse>>("/appointments/draft", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return unwrap(raw);
}

export type DraftAppointment = {
  id: number;
  createdAt: string;
  workType: string | null;
  notes: string | null;
  startAt: string | null;
  clientName: string | null;
  clientPhone: string | null;
  plate: string | null;
  later: { id: number; startAt: string; samePlate: boolean } | null;
};

export async function listDrafts(): Promise<DraftAppointment[]> {
  const res = await apiFetch<{ data: DraftAppointment[] }>("/appointments/borradores");
  return res.data ?? [];
}

export async function discardDraft(id: number): Promise<void> {
  await apiFetch(`/appointments/${id}/descartar`, { method: "POST" });
}

export async function cancelAppointment(input: { id: string; reason?: string }): Promise<{
  cancelled: boolean;
  googleCalendar?: {
    enabled: boolean;
    deleted: boolean;
    action: "deleted" | "skipped" | "failed";
    error: string | null;
  };
}> {
  const raw = await apiFetch<
    {
      cancelled: boolean;
      googleCalendar?: {
        enabled: boolean;
        deleted: boolean;
        action: "deleted" | "skipped" | "failed";
        error: string | null;
      };
    } |
    ApiWrapped<{
      cancelled: boolean;
      googleCalendar?: {
        enabled: boolean;
        deleted: boolean;
        action: "deleted" | "skipped" | "failed";
        error: string | null;
      };
    }>
  >(
    `/appointments/${encodeURIComponent(input.id)}/cancel`,
    {
      method: "POST",
      body: JSON.stringify({ reason: input.reason }),
    },
  );
  return unwrap(raw);
}

export async function getAppointment(input: { id: string }): Promise<AppointmentDetail> {
  const raw = await apiFetch<AppointmentDetail | ApiWrapped<AppointmentDetail>>(
    `/appointments/${encodeURIComponent(input.id)}`,
  );
  const appt = unwrap(raw);
  // Al editar, los datos de relleno salen vacíos para poder escribir los buenos.
  return {
    ...appt,
    client: { ...appt.client, name: cleanClientName(appt.client?.name) ?? "" },
    vehicle: { ...appt.vehicle, plate: hasNoPlate(appt.vehicle?.plate) ? "" : appt.vehicle.plate },
  };
}

export async function updateAppointment(input: {
  id: string;
  client?: { id?: number; newClient?: boolean; name?: string; phone?: string; email?: string; company?: string; type?: string };
  vehicle?: { plate?: string; vin?: string; model?: string; notes?: string };
  technicianId?: string;
  startAt?: string;
  endAt?: string;
  durationMinutes?: number;
  workType?: string;
  notes?: string;
}): Promise<{
  appointment: AppointmentDetail;
  whatsappUrl: string | null;
  whatsappAutoSent?: boolean;
  googleCalendar?: {
    enabled: boolean;
    synced: boolean;
    action: "created" | "updated" | "skipped" | "failed";
    eventId: string | null;
    eventUrl: string | null;
    error: string | null;
  };
}> {
  const raw = await apiFetch<
    {
      appointment: AppointmentDetail;
      whatsappUrl: string | null;
      whatsappAutoSent?: boolean;
      googleCalendar?: {
        enabled: boolean;
        synced: boolean;
        action: "created" | "updated" | "skipped" | "failed";
        eventId: string | null;
        eventUrl: string | null;
        error: string | null;
      };
    } |
    ApiWrapped<{
      appointment: AppointmentDetail;
      whatsappUrl: string | null;
      whatsappAutoSent?: boolean;
      googleCalendar?: {
        enabled: boolean;
        synced: boolean;
        action: "created" | "updated" | "skipped" | "failed";
        eventId: string | null;
        eventUrl: string | null;
        error: string | null;
      };
    }>
  >(`/appointments/${encodeURIComponent(input.id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return unwrap(raw);
}

export async function getCalendarSummary(input: { from: string; to: string }): Promise<CalendarSummaryItem[]> {
  const raw = await apiFetch<CalendarSummaryItem[] | ApiWrapped<CalendarSummaryItem[]>>(
    `/calendar/summary?from=${encodeURIComponent(input.from)}&to=${encodeURIComponent(input.to)}`,
  );
  return unwrap(raw).map((item) => ({
    ...item,
    blocks: item.blocks.map((b) => (b.appointment ? {
      ...b,
      appointment: {
        ...b.appointment,
        clientName: cleanClientName(b.appointment.clientName),
        vehiclePlate: hasNoPlate(b.appointment.vehiclePlate) ? null : b.appointment.vehiclePlate,
      },
    } : b)),
  }));
}

export async function createTechnicianTimeBlock(input: {
  technicianId: string;
  type: "VACATION" | "INTERNAL" | "MEDICAL" | "SICK_LEAVE" | "TRAINING";
  startAt: string;
  endAt: string;
  note?: string;
}) {
  const raw = await apiFetch<unknown | ApiWrapped<unknown>>(
    `/technicians/${encodeURIComponent(input.technicianId)}/time-blocks`,
    {
      method: "POST",
      body: JSON.stringify({
        type: input.type,
        startAt: input.startAt,
        endAt: input.endAt,
        note: input.note,
      }),
    },
  );
  return unwrap(raw);
}

export async function deleteTechnicianTimeBlock(input: { technicianId: string; blockId: string }) {
  const raw = await apiFetch<unknown | ApiWrapped<unknown>>(
    `/technicians/${encodeURIComponent(input.technicianId)}/time-blocks/${encodeURIComponent(input.blockId)}`,
    { method: "DELETE" },
  );
  return unwrap(raw);
}

export type ScheduleRule = {
  id: string;
  technicianId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  weekPattern: "ALL" | "A" | "B";
  isActive: boolean;
  createdAt: string;
};

export async function listTechnicianScheduleRules(input: { technicianId: string }): Promise<ScheduleRule[]> {
  const raw = await apiFetch<ScheduleRule[] | ApiWrapped<ScheduleRule[]>>(
    `/technicians/${encodeURIComponent(input.technicianId)}/schedule-rules`,
  );
  return unwrap(raw);
}

export async function createTechnicianScheduleRule(input: {
  technicianId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  weekPattern?: "ALL" | "A" | "B";
  isActive?: boolean;
}): Promise<ScheduleRule> {
  const raw = await apiFetch<ScheduleRule | ApiWrapped<ScheduleRule>>(
    `/technicians/${encodeURIComponent(input.technicianId)}/schedule-rules`,
    {
      method: "POST",
      body: JSON.stringify({
        dayOfWeek: input.dayOfWeek,
        startTime: input.startTime,
        endTime: input.endTime,
        weekPattern: input.weekPattern,
        isActive: input.isActive ?? true,
      }),
    },
  );
  return unwrap(raw);
}

export async function getCurrentWeekPattern(): Promise<{ week: 'A' | 'B'; isoWeek: number; label: string }> {
  const raw = await apiFetch<{ week: 'A' | 'B'; isoWeek: number; label: string } | ApiWrapped<{ week: 'A' | 'B'; isoWeek: number; label: string }>>(
    "/schedule-rotation/current-week",
  );
  return unwrap(raw);
}

export async function flipWeekPattern(): Promise<{ week: 'A' | 'B'; isoWeek: number; label: string }> {
  const raw = await apiFetch<{ week: 'A' | 'B'; isoWeek: number; label: string } | ApiWrapped<{ week: 'A' | 'B'; isoWeek: number; label: string }>>(
    "/schedule-rotation/flip-week",
    { method: "POST" },
  );
  return unwrap(raw);
}

export async function applyMaluScheduleRotation(): Promise<{ ok: boolean; weekAParity: string; note: string }> {
  const raw = await apiFetch<
    { ok: boolean; weekAParity: string; note: string } | ApiWrapped<{ ok: boolean; weekAParity: string; note: string }>
  >("/schedule-rotation/malu/apply", { method: "POST" });
  return unwrap(raw);
}

/** Recordatorio semanal de horario: se guarda en el servidor para que valga en todos los dispositivos. */
export async function getWeeklyReminderDone(week: string): Promise<boolean> {
  const raw = await apiFetch<{ week: string; done: boolean } | ApiWrapped<{ week: string; done: boolean }>>(
    `/schedule-rotation/weekly-reminder?week=${encodeURIComponent(week)}`,
  );
  return unwrap(raw).done;
}

export async function markWeeklyReminderDoneApi(week: string): Promise<void> {
  await apiFetch<unknown>("/schedule-rotation/weekly-reminder", {
    method: "POST",
    body: JSON.stringify({ week }),
  });
}

export async function deleteTechnicianScheduleRule(input: { technicianId: string; ruleId: string }) {
  const raw = await apiFetch<unknown | ApiWrapped<unknown>>(
    `/technicians/${encodeURIComponent(input.technicianId)}/schedule-rules/${encodeURIComponent(input.ruleId)}`,
    { method: "DELETE" },
  );
  return unwrap(raw);
}

export async function listUsers(input?: { includeInactive?: boolean; role?: string }): Promise<ApiUserRecord[]> {
  const params = new URLSearchParams();
  if (input?.includeInactive) params.set("includeInactive", "true");
  if (input?.role) params.set("role", input.role);
  const qs = params.toString();
  const raw = await apiFetch<ApiUserRecord[] | ApiWrapped<ApiUserRecord[]>>(`/users${qs ? `?${qs}` : ""}`);
  return unwrap(raw);
}

export async function createUser(input: {
  name: string;
  role?: AppRole;
  roles?: AppRole[];
  login: string;
  pin: string;
  phone?: string;
  email?: string;
  birthDate?: string;
  extra?: string;
  avatarDataUrl?: string;
  isActive?: boolean;
}): Promise<ApiUserRecord> {
  const raw = await apiFetch<ApiUserRecord | ApiWrapped<ApiUserRecord>>("/users", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return unwrap(raw);
}

export async function updateUser(input: {
  id: string;
  name?: string;
  role?: AppRole;
  roles?: AppRole[];
  login?: string;
  pin?: string;
  phone?: string;
  email?: string;
  birthDate?: string;
  extra?: string;
  avatarDataUrl?: string;
  isActive?: boolean;
}): Promise<ApiUserRecord> {
  const raw = await apiFetch<ApiUserRecord | ApiWrapped<ApiUserRecord>>(`/users/${encodeURIComponent(input.id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return unwrap(raw);
}

export async function deleteUser(input: { id: string }): Promise<{ deleted: boolean }> {
  const raw = await apiFetch<{ deleted: boolean } | ApiWrapped<{ deleted: boolean }>>(
    `/users/${encodeURIComponent(input.id)}`,
    { method: "DELETE" },
  );
  return unwrap(raw);
}

export async function listInventoryMoves(limit = 25): Promise<InventoryMove[]> {
  return apiFetch<ApiInventoryMove[]>(`/work-orders/inventory/moves?limit=${encodeURIComponent(String(limit))}`);
}

export async function consumeWorkOrderMaterial(input: {
  id: string;
  productId: string;
  qty: number;
  actorRole?: AppRole;
  actorName?: string;
  reason: string;
  label?: string;
  origin?: string;
}): Promise<ApiConsumeMaterialResponse> {
  return apiFetch<ApiConsumeMaterialResponse>(`/work-orders/${encodeURIComponent(input.id)}/consume`, {
    method: "POST",
    body: JSON.stringify({
      productId: input.productId,
      qty: input.qty,
      actorRole: input.actorRole,
      actorName: input.actorName,
      reason: input.reason,
      label: input.label,
      origin: input.origin ?? "web",
    }),
  });
}

// ── Clients ──────────────────────────────────────────────────────────────────

export type ClientSummary = {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  company: string | null;
  code?: string | null;
  /** Móvil para WhatsApp, si el teléfono es un fijo. */
  mobile?: string | null;
  tax_id?: string | null;
  city?: string | null;
  created_at: string;
  plates: string[];
  models: string[];
  last_appointment: string | null;
};

export type ClientDetail = ClientSummary & {
  address?: string | null;
  postal_code?: string | null;
  province?: string | null;
  vehicles: Array<{ id: number; plate: string; model: string | null; vin: string | null; vehicle_type: string | null; created_at: string }>;
  appointments: Array<{ id: number; work_type: string | null; start_at: string | null; status: string; plate: string | null; work_order_id: number | null }>;
};

export async function searchClients(q: string): Promise<ClientSummary[]> {
  if (!q.trim()) return [];
  const res = await apiFetch<{ data: ClientSummary[] }>(`/clients?q=${encodeURIComponent(q)}&limit=10`);
  return res.data ?? [];
}

export async function listClients(offset = 0, limit = 50): Promise<{ total: number; items: ClientSummary[] }> {
  const res = await apiFetch<{ data: { total: number; items: ClientSummary[] } }>(`/clients?todos=1&offset=${offset}&limit=${limit}`);
  return res.data ?? { total: 0, items: [] };
}

export async function getClient(id: number): Promise<ClientDetail | null> {
  const res = await apiFetch<{ data: ClientDetail | null }>(`/clients/${id}`);
  return res.data ?? null;
}

export type ClientEdit = { name?: string; phone?: string; mobile?: string; email?: string; company?: string; tax_id?: string; address?: string; city?: string; postal_code?: string; province?: string };
export async function updateClient(id: number, data: ClientEdit): Promise<ClientDetail | null> {
  const res = await apiFetch<{ data: ClientDetail | null }>(`/clients/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return res.data ?? null;
}
