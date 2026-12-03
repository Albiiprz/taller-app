// Albaranes de recambios: de la foto al inventario (ver apps/api/src/albaranes).
import { apiFetch, unwrap } from "./ordersApi";

export type LineaLeida = {
  referencia: string; descripcion: string; cantidad: number | null; precio: number | null; dto: number | null; importe: number | null;
  cuadra: boolean; productId: string | null; productName: string | null; fuera: boolean; parecidas?: PiezaParecida[]; nombreNuevo?: string;
};
export type PiezaParecida = { id: string; name: string };
export type Casada = { productId: string | null; parecidas: PiezaParecida[]; nombreNuevo: string };
export type Parecido = {
  id: string; proveedor: string; numero: string; fecha: string; total: number | null; guardadoEl: string; guardadoPor: string | null;
  /** Por qué puede ser el mismo. */
  motivo: string;
};
/** «repetido»: ya está guardado. «parecidos»: puede que sí (se avisa y se puede guardar). */
export type AvisosRepetido = { repetido: Parecido | null; parecidos: Parecido[] };
export type ProveedorAlbaran = { carpeta: string; nombre: string; cif: string };
/** El pedido que llega con este albarán y en qué coinciden las dos hojas. */
export type PedidoDelAlbaran = {
  id: string; proveedor: string; numero: string; coincideNumero: string | null; coincideProveedor: boolean;
  lineas: Array<{ n: number; referencia: string; descripcion: string; cantidad: number; recibidas: number; precio: number | null }>;
};
export type AlbaranLeido = {
  proveedor: { nombre: string; cif: string }; numero: string; fecha: string;
  base: number | null; iva: number | null; total: number | null; lineas: LineaLeida[]; marcas: string[]; pedido: PedidoDelAlbaran | null; repetido: Parecido | null; parecidos: Parecido[];
  /** Grados que hay que girar la foto para verla derecha. */
  giro: number;
};
export type AlbaranResumen = {
  id: string; carpeta: string; proveedor: string; numero: string; fecha: string; base: number | null; total: number | null;
  lineas: number; texto: string; guardadoPor: string | null; guardadoEl: string; anulado: boolean;
};
export type AlbaranGuardado = {
  pedidos: Array<{ id: string; numero: string; proveedor: string; fotos: number }>;
  id: string; carpeta: string; proveedor: { nombre: string; cif: string }; numero: string; fecha: string;
  base: number | null; iva: number | null; total: number | null; fotos: number;
  guardadoPor: string | null; guardadoEl: string; anuladoPor: string | null; anuladoEl: string | null;
  lineas: Array<{
    referencia: string; descripcion: string; cantidad: number; precio: number | null; dto: number | null; importe: number | null;
    productId: string | null; productName: string | null; nueva: boolean; stock: number | null;
  }>;
};
export type NuevoAlbaran = {
  proveedor: { nombre: string; cif: string }; numero: string; fecha: string;
  base: number | null; iva: number | null; total: number | null; fotos: string[]; marcas: string[]; aunqueParezcaRepetido: boolean; pedidoId: string | null;
  lineas: Array<{ referencia: string; descripcion: string; cantidad: number; precio: number | null; dto: number | null; importe: number | null; productId: string | null; nueva: boolean; fuera: boolean }>;
};

const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

/** Qué pieza del inventario es cada línea, mientras se escribe. */
export async function casarLineas(proveedor: { nombre: string; cif: string }, lineas: Array<{ referencia: string; descripcion: string }>) {
  return unwrap(await apiFetch<Casada[]>("/albaranes/casar", post({ proveedor, lineas })));
}
export async function listarAlbaranes() {
  return unwrap(await apiFetch<AlbaranResumen[]>("/albaranes"));
}
export async function getAlbaran(id: string) {
  return unwrap(await apiFetch<AlbaranGuardado>(`/albaranes/${id}`));
}
export async function fotoAlbaran(id: string, n: number) {
  return unwrap(await apiFetch<{ foto: string }>(`/albaranes/${id}/foto/${n}`)).foto;
}
export async function leerAlbaran(foto: string, pedidoId?: string | null) {
  return unwrap(await apiFetch<AlbaranLeido>("/albaranes/leer", post({ foto, pedidoId })));
}
export async function repetidosAlbaran(a: Partial<Omit<NuevoAlbaran, "lineas">> & { lineas: Array<{ referencia: string; descripcion: string; cantidad: number | null }> }) {
  return unwrap(await apiFetch<AvisosRepetido>("/albaranes/repetidos", post(a)));
}
export async function proveedoresAlbaran() {
  return unwrap(await apiFetch<ProveedorAlbaran[]>("/albaranes/proveedores"));
}
/** El proveedor ya registrado con ese CIF. */
export function proveedorPorCif(todos: ProveedorAlbaran[], cif: string) {
  const c = cif.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return c.length >= 8 ? todos.find((p) => p.cif === c) : undefined;
}
export async function guardarAlbaran(a: NuevoAlbaran) {
  return unwrap(await apiFetch<AlbaranGuardado>("/albaranes", post(a)));
}
export async function anularAlbaran(id: string) {
  return unwrap(await apiFetch<AlbaranGuardado>(`/albaranes/${id}/anular`, post({})));
}

/** La foto en JPEG y del tamaño justo (el iPhone las hace enormes). */
export async function encogerFoto(src: string, lado: number, calidad: number, giro = 0): Promise<string> {
  const img = await new Promise<HTMLImageElement>((ok, mal) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => mal(new Error("No se pudo abrir la foto"));
    i.src = src;
  });
  const k = Math.min(1, lado / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  const w = Math.max(1, Math.round(img.width * k));
  const h = Math.max(1, Math.round(img.height * k));
  const tumbada = giro % 180 !== 0;
  c.width = tumbada ? h : w;
  c.height = tumbada ? w : h;
  const ctx = c.getContext("2d")!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((giro * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  return c.toDataURL("image/jpeg", calidad);
}

export const fechaCorta = (ymd: string) => (ymd ? ymd.split("-").reverse().join("/") : "—");
export const euros = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n.toLocaleString("es-ES", { style: "currency", currency: "EUR" }));
