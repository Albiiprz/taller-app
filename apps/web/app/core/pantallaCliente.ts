// Pantalla del cliente: una ventana aparte (/firmar) que se deja en el otro monitor. Enseña la firma
// o, antes de mandarle la hoja, su móvil o su correo para que lo compruebe.
// Las dos ventanas se hablan con BroadcastChannel (mismo ordenador y mismo navegador).

export type Momento = "ENTRADA" | "ENTREGA";
export type Via = "WHATSAPP" | "EMAIL";
export const esVia = (m: string | null): m is Via => m === "WHATSAPP" || m === "EMAIL";
export type MensajeFirma =
  | { tipo: "hay-alguien"; ref: string }
  | { tipo: "aqui-estoy"; ref: string; completa: boolean; x: number; comprueba?: boolean; presupuesto?: boolean }
  | { tipo: "completa"; si: boolean }
  | { tipo: "mostrar"; id: string; momento: Momento }
  | { tipo: "comprobar"; id: string; via: Via }
  | { tipo: "valor"; id: string; valor: string } // lo que escribe la oficina, que el cliente lo ve a la vez
  | { tipo: "comprobado"; id: string; via: Via; valor: string }
  | { tipo: "no-es"; id: string; via: Via } // el cliente dice que no es correcto
  | { tipo: "contacto"; id: string; movil: string; email: string } // lo mismo que «valor», al firmar
  | { tipo: "nombre"; id: string; nombre: string } // quién firma
  | { tipo: "dame"; id: string } // la pantalla del cliente pide lo último que ha escrito la oficina
  | { tipo: "presupuesto"; id: string } // enseñar el presupuesto para que lo acepte con su firma
  | { tipo: "presupuesto-firmado"; id: string }
  | { tipo: "quitar"; id: string }
  | { tipo: "firmado"; id: string; momento: Momento };

const CANAL = "malu-pantalla-cliente";

/** Escucha los mensajes de la otra ventana. Devuelve cómo contestar y cómo cerrar. */
export function canalFirma(oir: (m: MensajeFirma) => void) {
  if (typeof BroadcastChannel === "undefined") return { decir: () => undefined, cerrar: () => undefined };
  const c = new BroadcastChannel(CANAL);
  c.onmessage = (e: MessageEvent<MensajeFirma>) => oir(e.data);
  return { decir: (m: MensajeFirma) => c.postMessage(m), cerrar: () => c.close() };
}

export function decirFirma(m: MensajeFirma) {
  const c = canalFirma(() => undefined);
  c.decir(m);
  // Se cierra después de mandarlo.
  setTimeout(() => c.cerrar(), 200);
}

type Abierta = { completa: boolean; x: number; comprueba: boolean; presupuesto: boolean };
export type QueMostrar = Momento | Via | "PRESUPUESTO";

/** Si la ventana del cliente está abierta: si está a pantalla completa y en qué sitio. */
function ventanaAbierta(): Promise<Abierta | null> {
  return new Promise((ok) => {
    const ref = `${Date.now()}-${Math.random()}`;
    const c = canalFirma((m) => { if (m.tipo === "aqui-estoy" && m.ref === ref) fin({ completa: m.completa, x: m.x, comprueba: !!m.comprueba, presupuesto: !!m.presupuesto }); });
    const t = setTimeout(() => fin(null), 250);
    function fin(v: Abierta | null) { clearTimeout(t); c.cerrar(); ok(v); }
    c.decir({ tipo: "hay-alguien", ref });
  });
}

type Pantalla = { availLeft: number; availTop: number; availWidth: number; availHeight: number };
type Detalles = { screens: Pantalla[]; currentScreen: Pantalla };
type ConPantallas = Window & { getScreenDetails?: () => Promise<Detalles> };

/** Cómo ha quedado la ventana del cliente (la oficina enseña un consejo si hace falta). */
export type Resultado = "ok" | "falta-completa" | "bloqueada" | "otra-vez" | "sin-permiso" | "una-pantalla" | "sin-api";

const NOMBRE = "malu-pantalla-cliente";
export const PANTALLA_COMPLETA = "malu-pantalla-completa";
let ventana: Window | null = null;

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Pone la ventana del cliente a pantalla completa con ESTE clic (Chrome y Edge dejan cederlo a otra ventana).
 * No vale el mismo clic que la abre: abrir una ventana ya lo gasta.
 */
export function ponerPantallaCompleta(): boolean {
  if (!ventana || ventana.closed) return false;
  try {
    ventana.postMessage(PANTALLA_COMPLETA, { targetOrigin: window.location.origin, delegate: "fullscreen" } as WindowPostMessageOptions);
    return true;
  } catch {
    return false;
  }
}

/**
 * El otro monitor. El permiso se pide ANTES de abrir la ventana: después, sin el clic, el navegador lo rechaza.
 */
async function otroMonitor(): Promise<{ otra?: Pantalla; motivo?: "sin-permiso" | "una-pantalla" | "sin-api" }> {
  const pedir = (window as ConPantallas).getScreenDetails;
  if (!pedir) return { motivo: "sin-api" };
  if ((window.screen as Screen & { isExtended?: boolean }).isExtended === false) return { motivo: "una-pantalla" };
  try {
    const d = await pedir.call(window);
    const otra = d.screens.find((s) => s !== d.currentScreen);
    return otra ? { otra } : { motivo: "una-pantalla" };
  } catch {
    return { motivo: "sin-permiso" };
  }
}

/** La ventana del cliente, aunque se haya recargado la oficina. Si la abrió otra pestaña no se puede tocar: se le habla por el canal. */
function recuperarVentana() {
  if (ventana && !ventana.closed) return;
  const w = window.open("", NOMBRE, "popup,width=300,height=200");
  try {
    if (w?.location.pathname.startsWith("/firmar")) { ventana = w; return; }
  } catch { /* no es nuestra */ }
  w?.close();
}

const USADA = "malu-pantalla-cliente-usada";

/** Enseña la firma (o el dato que tiene que comprobar) en el monitor del cliente. Hay que llamarla desde un clic. */
export async function mostrarFirma(id: string, momento: QueMostrar): Promise<Resultado> {
  const r = await mostrar(id, momento);
  try { if (r === "ok" || r === "falta-completa") localStorage.setItem(USADA, "1"); } catch { /* sin almacenamiento */ }
  return r;
}

/**
 * Al pulsar WhatsApp o Email: si la ventana del cliente está abierta, o este ordenador la usa y tiene otro monitor,
 * se le enseña su dato sin pulsar nada más. Si no, devuelve null y no abre nada.
 */
export async function mostrarSiSeUsa(id: string, via: Via): Promise<Resultado | null> {
  let usada = false;
  try { usada = localStorage.getItem(USADA) === "1"; } catch { /* sin almacenamiento */ }
  const dos = (window.screen as Screen & { isExtended?: boolean }).isExtended === true;
  if (!(usada && dos) && !(await ventanaAbierta())) return null;
  return mostrarFirma(id, via);
}

async function mostrar(id: string, momento: QueMostrar): Promise<Resultado> {
  const url = `/firmar?id=${encodeURIComponent(id)}&m=${momento}`;
  const v = await ventanaAbierta();
  if (v && ((esVia(momento) && !v.comprueba) || (momento === "PRESUPUESTO" && !v.presupuesto))) {
    // Se quedó abierta con una versión antigua: se carga otra vez.
    ventana = window.open(url, NOMBRE);
    return ventana ? "falta-completa" : "bloqueada";
  }
  if (v) {
    decirFirma(momento === "PRESUPUESTO" ? { tipo: "presupuesto", id } : esVia(momento) ? { tipo: "comprobar", id, via: momento } : { tipo: "mostrar", id, momento });
    const s = window.screen as Screen & { availLeft?: number };
    const izq = s.availLeft ?? 0;
    const aqui = v.x >= izq && v.x < izq + s.availWidth;
    if (v.completa && !aqui) return "ok";
    const { otra, motivo } = await otroMonitor();
    if (aqui && motivo) return motivo;
    const laTenia = !!ventana && !ventana.closed;
    recuperarVentana();
    if (!ventana) return "ok";
    if (aqui && otra && !v.completa) {
      ventana.moveTo(otra.availLeft, otra.availTop);
      ventana.resizeTo(otra.availWidth, otra.availHeight);
      await espera(150);
    }
    if (v.completa) return "ok";
    return laTenia && ponerPantallaCompleta() ? "ok" : "falta-completa";
  }

  const { otra, motivo } = await otroMonitor();
  const sitio = otra
    ? `left=${otra.availLeft},top=${otra.availTop},width=${otra.availWidth},height=${otra.availHeight}`
    : "width=1100,height=800";
  ventana = window.open(url, NOMBRE, `popup,${sitio}`);
  // Si se tardó en contestar al permiso, el clic ya no vale y hay que pulsar otra vez.
  if (!ventana) return otra ? "otra-vez" : "bloqueada";
  return motivo ?? "falta-completa";
}
