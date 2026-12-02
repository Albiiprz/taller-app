// Pantalla del cliente: una ventana aparte (/firmar) que se deja en el otro monitor y enseña solo la firma.
// Las dos ventanas se hablan con BroadcastChannel (mismo ordenador y mismo navegador).

export type Momento = "ENTRADA" | "ENTREGA";
export type MensajeFirma =
  | { tipo: "hay-alguien"; ref: string }
  | { tipo: "aqui-estoy"; ref: string }
  | { tipo: "mostrar"; id: string; momento: Momento }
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

function ventanaAbierta(): Promise<boolean> {
  return new Promise((ok) => {
    const ref = `${Date.now()}-${Math.random()}`;
    const c = canalFirma((m) => { if (m.tipo === "aqui-estoy" && m.ref === ref) fin(true); });
    const t = setTimeout(() => fin(false), 250);
    function fin(hay: boolean) { clearTimeout(t); c.cerrar(); ok(hay); }
    c.decir({ tipo: "hay-alguien", ref });
  });
}

type Pantalla = { availLeft: number; availTop: number; availWidth: number; availHeight: number };
type ConPantallas = Window & { getScreenDetails?: () => Promise<{ screens: Pantalla[]; currentScreen: Pantalla }> };

/** Enseña la firma en la pantalla del cliente. Si la ventana no está abierta, la abre (y en Chrome/Edge la lleva al otro monitor). */
export async function mostrarFirma(id: string, momento: Momento): Promise<"ok" | "bloqueada"> {
  if (await ventanaAbierta()) {
    decirFirma({ tipo: "mostrar", id, momento });
    return "ok";
  }
  const w = window.open(`/firmar?id=${encodeURIComponent(id)}&m=${momento}`, "malu-pantalla-cliente", "popup,width=1100,height=800");
  if (!w) return "bloqueada";
  try {
    const { isExtended } = window.screen as Screen & { isExtended?: boolean };
    const d = isExtended ? await (window as ConPantallas).getScreenDetails?.() : undefined;
    const otra = d?.screens.find((s) => s !== d.currentScreen);
    if (otra && !w.closed) {
      w.moveTo(otra.availLeft, otra.availTop);
      w.resizeTo(otra.availWidth, otra.availHeight);
    }
  } catch { /* sin permiso: se arrastra a mano la primera vez */ }
  return "ok";
}
