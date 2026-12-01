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
  }>;
  totales: { manoObra?: number; recambios?: number; dto?: number; imprevistos?: number; base?: number; iva?: number; ivaPct?: number; total?: number };
};

export type DocumentoOrden = { datos: OrdenImportada; importadaEl: string; importadaPor: string | null; tienePdf: boolean } | null;

const json = (body: unknown) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export async function getOrdenImportada(id: string): Promise<DocumentoOrden> {
  return unwrap(await apiFetch<DocumentoOrden>(`/work-orders/${id}/orden-importada`));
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
