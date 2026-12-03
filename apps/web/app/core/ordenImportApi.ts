// Importar la «ORDEN REPARACIÓN» en PDF del programa del taller (ver apps/api/src/orden-import).
import { apiFetch, unwrap } from "./ordersApi";

export type OrdenImportada = {
  numero?: string;
  serie?: string;
  fecha?: string;
  operario?: string;
  formaPago?: string;
  telefono?: string;
  referencia?: string;
  iri?: string;
  cliente: { nombre?: string; direccion?: string; cp?: string; poblacion?: string; provincia?: string; codigo?: string; nif?: string };
  vehiculo: { matricula?: string; bastidor?: string; marca?: string; modelo?: string; km?: number | null };
  lineas: Array<{
    seccion: string; codigo: string; descripcion: string; unidades: number; precio: number; dto: number; importe: number;
    /** Con qué servicio o recambio del inventario se une (id) o si se crea nuevo. */
    catalogo?: { id: string | null; nombre?: string; nuevo: boolean };
    /** Mano de obra: horas (1 unidad = 1 hora). Las piezas no lo llevan. */
    horas?: number | null;
  }>;
  totales: { manoObra?: number; recambios?: number; dto?: number; imprevistos?: number; base?: number; iva?: number; ivaPct?: number; total?: number };
};

export type DocumentoOrden = { datos: OrdenImportada; importadaEl: string; importadaPor: string | null; tienePdf: boolean } | null;

const json = (body: unknown) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export async function getOrdenImportada(id: string): Promise<DocumentoOrden> {
  try {
    return unwrap(await apiFetch<DocumentoOrden>(`/work-orders/${id}/orden-importada`));
  } catch (e) {
    // Sin orden importada la respuesta viene vacía
    if (e instanceof SyntaxError) return null;
    throw e;
  }
}

export async function leerOrdenPdf(id: string, pdf: string): Promise<OrdenImportada> {
  return unwrap(await apiFetch<OrdenImportada>(`/work-orders/${id}/orden-importada/leer`, { method: "POST", ...json({ pdf }) }));
}

export async function aplicarOrden(id: string, datos: OrdenImportada, pdf: string | null): Promise<DocumentoOrden> {
  return unwrap(await apiFetch<DocumentoOrden>(`/work-orders/${id}/orden-importada/aplicar`, { method: "POST", ...json({ datos, pdf }) }));
}

export async function getPdfOriginal(id: string): Promise<string> {
  return unwrap(await apiFetch<{ pdf: string }>(`/work-orders/${id}/orden-importada/pdf`)).pdf;
}

/** En las líneas de mano de obra, el código es el del trabajador (programa de facturación del taller). */
export const TRABAJADOR_MO: Record<string, string> = {
  "3": "Marisa",
  "10": "Otros",
  "11": "Miguel",
  "12": "Daniel",
  "17": "Alberto",
  "18": "Sara",
  "19": "Mariangeles",
  "21": "Victor",
  "23": "Josete",
};
export function trabajadorDe(l: { seccion: string; codigo: string }): string | null {
  if (!/mano de obra/i.test(l.seccion)) return null;
  return TRABAJADOR_MO[String(l.codigo ?? "").trim().replace(/^0+(?=\d)/, "")] ?? null;
}
