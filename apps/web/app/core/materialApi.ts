// Pedidos de material a proveedores y su albarán (ver apps/api/src/pedidos/material.service.ts).
import { apiFetch, unwrap } from "./ordersApi";

/** Para quién es el pedido: un cliente (con su ficha, si está) o el taller. */
export type Para = { tipo: "cliente"; clienteId: string | null; nombre: string } | { tipo: "taller" };
export type ClientePedido = { id: string; nombre: string; poblacion: string; matriculas: string[] };

export type MaterialLeido = {
  proveedor: { nombre: string; cif: string }; numero: string; otros: string[]; nuestra: string; fecha: string; entrega: string;
  lineas: Array<{ referencia: string; descripcion: string; cantidad: number | null; precio: number | null; importe: number | null }>;
  base: number | null; iva: number | null; total: number | null;
  para?: Para | null; esAlbaran: boolean; albaranDe: { id: string; numero: string } | null; repetido: string | null;
};
export type LineaMaterial = { n: number; referencia: string; descripcion: string; cantidad: number; recibidas: number; precio: number | null; importe: number | null };
export type Material = {
  id: string; proveedor: string; cif: string; numero: string; otros: string[]; nuestra: string; para: Para | null; fecha: string | null; entrega: string | null;
  base: number | null; iva: number | null; total: number | null; estado: "pendiente" | "parcial" | "recibido" | "cerrado" | "anulado"; retraso: boolean;
  lineas: LineaMaterial[]; albaranes: Array<{ id: string; numero: string; fecha: string; fotos: number }>; fotos: number;
  guardadoPor: string | null; guardadoEl: string; cerradoPor: string | null; anuladoPor: string | null;
};
export type NuevoMaterial = {
  proveedor: string; cif: string; numero: string; otros: string[]; nuestra: string; fecha: string; entrega: string;
  base: number | null; iva: number | null; total: number | null; fotos: string[]; para: Para;
  lineas: Array<{ referencia: string; descripcion: string; cantidad: number | null; precio: number | null; importe: number | null }>;
};

const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

export async function listarMaterial() { return unwrap(await apiFetch<Material[]>("/pedidos-material")); }
export async function misPendientes() { return unwrap(await apiFetch<Material[]>("/pedidos-material/mis-pendientes")); }
export async function getMaterial(id: string) { return unwrap(await apiFetch<Material>(`/pedidos-material/${id}`)); }
export async function fotoMaterial(id: string, n: number) { return unwrap(await apiFetch<{ foto: string }>(`/pedidos-material/${id}/foto/${n}`)).foto; }
export async function guardarMaterial(m: NuevoMaterial) { return unwrap(await apiFetch<Material>("/pedidos-material", post(m))); }
export async function buscarClientesPedido(q: string) { return unwrap(await apiFetch<ClientePedido[]>(`/pedidos-material/clientes?q=${encodeURIComponent(q)}`)); }
export async function cambiarPara(id: string, para: Para) { return unwrap(await apiFetch<Material>(`/pedidos-material/${id}/para`, post({ para }))); }
export async function anularMaterial(id: string) { return unwrap(await apiFetch<Material>(`/pedidos-material/${id}/anular`, post({}))); }
export async function cerrarMaterial(id: string, cerrado: boolean) { return unwrap(await apiFetch<Material>(`/pedidos-material/${id}/cerrar`, post({ cerrado }))); }

export const porLlegar = (m: Material) => m.estado === "pendiente" || m.estado === "parcial";
const clave = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** La línea del albarán es esta del pedido (igual que en el servidor). */
export const mismaLinea = (l: { referencia: string; descripcion: string }, p: { referencia: string; descripcion: string }) => {
  const [a, b] = [clave(l.referencia), clave(p.referencia)];
  if (a && b) return a === b;
  return !!clave(p.descripcion) && clave(l.descripcion) === clave(p.descripcion);
};
