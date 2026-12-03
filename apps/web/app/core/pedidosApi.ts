// Pedidos: los vales de crédito de la gasolinera (ver apps/api/src/pedidos).
import { apiFetch, unwrap } from "./ordersApi";
import type { MaterialLeido } from "./materialApi";

export type Pedido = {
  id: string; proveedor: string; cif: string; numero: string; fecha: string; vehiculo: string; producto: string; litros: number | null; importe: number;
  firmadoPor: string; guardadoPor: string | null; guardadoEl: string; anulado: boolean; anuladoPor: string | null; conFoto: boolean;
};
export type ValeLeido = {
  /** Si no es un vale de la gasolinera: lo leído como pedido de material. */
  material?: MaterialLeido;
  esVale: boolean; proveedor: string; cif: string; numero: string; fecha: string; fechas: string[]; producto: string; importe: number | null; importes: number[];
  vehiculo: string;
  /** Lo que no se ha leído seguro: se marca para mirarlo. */
  dudas: string[];
  /** El vale ya derecho. */
  derecho: string | null; giro: number; repetido: string | null;
};
export type NuevoPedido = {
  proveedor: string; cif: string; numero: string; fecha: string; vehiculo: string; producto: string; litros: number | null; importe: number | null;
  firmadoPor: string; foto: string | null; derecho: string | null;
};
export type AyudaPedido = { vehiculos: string[]; personas: string[]; productos: string[] };

const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

export async function listarPedidos() { return unwrap(await apiFetch<Pedido[]>("/pedidos")); }
export async function ayudaPedidos() { return unwrap(await apiFetch<AyudaPedido>("/pedidos/ayuda")); }
export async function getPedido(id: string) { return unwrap(await apiFetch<Pedido>(`/pedidos/${id}`)); }
export async function fotoPedido(id: string) { return unwrap(await apiFetch<{ foto: string; derecho: string | null }>(`/pedidos/${id}/foto`)); }
export async function leerVale(foto: string) { return unwrap(await apiFetch<ValeLeido>("/pedidos/leer", post({ foto }))); }
export async function guardarPedido(p: NuevoPedido) { return unwrap(await apiFetch<Pedido>("/pedidos", post(p))); }
export async function anularPedido(id: string) { return unwrap(await apiFetch<Pedido>(`/pedidos/${id}/anular`, post({}))); }
