'use client';

import { useEffect, useRef, useState } from "react";
import { Button } from "./ds";
import { canalFirma, decirFirma, mostrarFirma, ponerPantallaCompleta, type Momento, type Resultado } from "../core/pantallaCliente";

// Botón para enseñar la firma en el monitor del cliente. Solo en ordenador: en el móvil se firma ahí mismo.
/** La app instalada (ventana propia) no tiene barra de dirección: los permisos se cambian en el navegador. */
export const instalada = () => typeof window !== "undefined" && ["standalone", "minimal-ui", "window-controls-overlay"].some((m) => window.matchMedia(`(display-mode: ${m})`).matches);

export function consejoDe(r: Resultado): string {
  if (r === "sin-permiso") return instalada()
    ? "La app no tiene permiso para usar el otro monitor. Abre taller-app.duckdns.org en el Chrome o Edge con el que la instalaste, pulsa el icono a la izquierda de la dirección, permite «Administración de ventanas», vuelve aquí y pulsa otra vez."
    : "El navegador no tiene permiso para usar el otro monitor. Pulsa el icono a la izquierda de la dirección, permite «Administración de ventanas» y vuelve a pulsar.";
  if (r === "una-pantalla") return "El ordenador solo ve una pantalla. Si hay dos, ponlas en «Extender» (en Windows, tecla Windows + P) y vuelve a pulsar.";
  if (r === "sin-api") return instalada()
    ? "Esta app instalada no deja colocarla sola. Arrastra la ventana al otro monitor, o instala la app desde Chrome o Edge."
    : "Este navegador no deja colocarla solo. Arrastra la ventana al otro monitor, o usa Chrome o Edge.";
  return "";
}

export default function FirmarEnOtraPantalla({ id, momento, onFirmado }: { id: string; momento: Momento | "PRESUPUESTO"; onFirmado?: () => void }) {
  const [estado, setEstado] = useState<"" | "abriendo" | "esperando" | "bloqueada" | "otra-vez">("");
  const [consejo, setConsejo] = useState("");
  const [faltaCompleta, setFaltaCompleta] = useState(false);
  const avisar = useRef(onFirmado);
  useEffect(() => { avisar.current = onFirmado; });

  useEffect(() => {
    const c = canalFirma((m) => {
      if (m.tipo === "firmado" && m.id === id && m.momento === momento) avisar.current?.();
      if (m.tipo === "presupuesto-firmado" && m.id === id && momento === "PRESUPUESTO") avisar.current?.();
      if (m.tipo === "completa" && m.si) setFaltaCompleta(false);
    });
    return c.cerrar;
  }, [id, momento]);

  async function abrir() {
    setEstado("abriendo");
    const r = await mostrarFirma(id, momento);
    setConsejo(consejoDe(r));
    setFaltaCompleta(r === "falta-completa");
    setEstado(r === "bloqueada" || r === "otra-vez" ? r : "esperando");
  }

  return (
    <div className="mb-4 hidden lg:block">
      <Button kind="outline" full disabled={estado === "abriendo"} onClick={() => void abrir()}>
        {estado === "esperando" ? "Volver a mostrar en la otra pantalla" : "Firmar en otra pantalla"}
      </Button>
      {estado === "esperando" && (
        <p className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[15px] text-slate-600">
          <span>El cliente lo está viendo en su pantalla.</span>
          <button type="button" className="font-semibold text-slate-600 underline" onClick={() => { decirFirma({ tipo: "quitar", id }); setEstado(""); }}>Quitarlo de su pantalla</button>
        </p>
      )}
      {estado === "esperando" && faltaCompleta && (
        <Button full className="mt-2" onClick={() => { ponerPantallaCompleta(); }}>Ponerla a pantalla completa</Button>
      )}
      {estado === "esperando" && consejo && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[15px] text-amber-900">{consejo}</p>}
      {estado === "otra-vez" && <p className="mt-2 text-[15px] font-semibold text-[#0f2a44]">Permiso dado. Pulsa otra vez para abrirla en el otro monitor.</p>}
      {estado === "bloqueada" && <p className="mt-2 text-[15px] font-semibold text-red-600">{instalada() ? "La app no ha podido abrir la ventana. Abre taller-app.duckdns.org en tu Chrome o Edge, permite las ventanas emergentes y vuelve a pulsar aquí." : "El navegador no ha dejado abrir la ventana. Permite las ventanas emergentes para esta página y vuelve a pulsar."}</p>}
    </div>
  );
}
