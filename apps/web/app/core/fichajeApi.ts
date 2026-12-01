import { apiFetch, unwrap } from "./ordersApi";

type ApiWrapped<T> = { statusCode: number; data: T; error?: string | null };

/** Fichajes con Tolday (registro oficial de jornada). */
export type EstadoFichaje = "out" | "working" | "break";
export type TramoHorario = { inicio: string; fin: string };
export type MiFichaje = { activo: boolean; enlazado: boolean; estado: EstadoFichaje; desde: string | null; entrada: string | null; hoyFichado: boolean; horario: TramoHorario[]; zonaRadio?: number | null; ausencia?: string | null; jornadaHoy?: { entrada: string | null; salida: string | null; salidaProvisional?: boolean; pausa?: number } | null };
export type Ubicacion = { lat: number; lon: number; precision: number };
export type AccionFichaje = "entrada" | "pausa" | "vuelta" | "salida";
export type PersonaFichaje = { id: string; nombre: string; estado: EstadoFichaje; desde: string | null; entrada: string | null; hoyFichado?: boolean; foto?: string | null };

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

export type DiaHoras = { fecha: string; entrada: string | null; salida: string | null; trabajado: number; pausa: number; previsto: number; ausencia: string | null; salidaAutomatica: boolean; abierta: boolean };
export type TotalHoras = { trabajado: number; previsto: number; diferencia: number };
export type Correccion = {
  id: string; persona: string; fecha: string; cambios: Array<{ tipo: AccionFichaje | null; antes: string | null; propuesta: string | null }>;
  motivo: string; estado: "pending" | "approved" | "rejected" | "cancelled"; respuesta: string | null; pedida: string;
};
export type MisHoras = { activo: boolean; enlazado: boolean; mes: string; hoy?: string; desde?: string; lunes?: string; dias: DiaHoras[]; totales: TotalHoras | null; semana: TotalHoras | null; correcciones: Correccion[] };

export async function getMisHoras(mes?: string): Promise<MisHoras> {
  return unwrap(await apiFetch<MisHoras | ApiWrapped<MisHoras>>(`/fichaje/yo/horas${mes ? `?mes=${mes}` : ""}`));
}

export async function pedirCorreccion(input: { fecha: string; cambios: Array<{ tipo: AccionFichaje; hora: string }>; motivo: string }): Promise<void> {
  unwrap(await apiFetch<{ ok: boolean } | ApiWrapped<{ ok: boolean }>>("/fichaje/yo/correccion", { method: "POST", body: JSON.stringify(input) }));
}

export async function getCorrecciones(todas = false): Promise<{ activo: boolean; correcciones: Correccion[] }> {
  return unwrap(await apiFetch<{ activo: boolean; correcciones: Correccion[] } | ApiWrapped<{ activo: boolean; correcciones: Correccion[] }>>(`/fichaje/correcciones${todas ? "?estado=todas" : ""}`));
}

export async function decidirCorreccion(id: string, decision: "aprobar" | "rechazar", comentario?: string): Promise<void> {
  unwrap(await apiFetch<{ ok: boolean } | ApiWrapped<{ ok: boolean }>>(`/fichaje/correcciones/${id}`, { method: "POST", body: JSON.stringify({ decision, comentario }) }));
}

/** «7 h 30 min», «45 min». */
export function textoMinutos(min: number): string {
  const m = Math.abs(Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`;
}

export const TEXTO_ACCION: Record<AccionFichaje, string> = { entrada: "Entrada", pausa: "Inicio de pausa", vuelta: "Vuelta de la pausa", salida: "Salida" };

/** «Avisar a administración» cuando el móvil no da la ubicación. */
export async function avisarProblemaFichaje(): Promise<void> {
  unwrap(await apiFetch<{ ok: boolean } | ApiWrapped<{ ok: boolean }>>("/fichaje/yo/aviso", { method: "POST", body: "{}" }));
}

// ── Firma mensual de los fichajes ──────────────────────────────
export type DocumentoMes = {
  mes: string;
  estado: "PENDIENTE" | "FIRMADA";
  huella: string;
  firmante: string | null;
  firma: string | null;
  firmadoAt: string | null;
  contenido: {
    empresa: string;
    persona: string;
    mes: string;
    dias: Array<{ fecha: string; entrada: string | null; salida: string | null; pausa: number; trabajado: number; previsto: number; ausencia: string | null; salidaAutomatica: boolean }>;
    totales: { trabajado: number; previsto: number; diferencia: number };
  };
};
export type EstadoFirmasMes = { mes: string; meses: string[]; personas: Array<{ userId: string; nombre: string; estado: string; firmadoAt: string | null }> };

export async function getDocumentoMes(mes: string, userId?: string): Promise<DocumentoMes> {
  const path = userId ? `/fichaje/firmas/${mes}/persona/${userId}` : `/fichaje/firmas/${mes}`;
  return unwrap(await apiFetch<DocumentoMes | ApiWrapped<DocumentoMes>>(path));
}

export async function firmarDocumentoMes(mes: string, input: { huella: string; firmante: string; firma: string }): Promise<DocumentoMes> {
  return unwrap(await apiFetch<DocumentoMes | ApiWrapped<DocumentoMes>>(`/fichaje/firmas/${mes}/firmar`, { method: "POST", body: JSON.stringify(input) }));
}

export async function getMisFirmas(): Promise<Array<{ mes: string; estado: string; firmadoAt: string | null }>> {
  return unwrap(await apiFetch<Array<{ mes: string; estado: string; firmadoAt: string | null }> | ApiWrapped<Array<{ mes: string; estado: string; firmadoAt: string | null }>>>("/fichaje/firmas/mias"));
}

export async function getEstadoFirmas(mes: string): Promise<EstadoFirmasMes> {
  return unwrap(await apiFetch<EstadoFirmasMes | ApiWrapped<EstadoFirmasMes>>(`/fichaje/firmas/estado?mes=${mes}`));
}

export async function generarFirmasMes(mes: string): Promise<{ mes: string; nuevos: number }> {
  return unwrap(await apiFetch<{ mes: string; nuevos: number } | ApiWrapped<{ mes: string; nuevos: number }>>("/fichaje/firmas/generar", { method: "POST", body: JSON.stringify({ mes }) }));
}
