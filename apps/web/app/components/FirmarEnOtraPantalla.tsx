'use client';

import { useEffect, useRef, useState } from "react";
import { Button } from "./ds";
import { canalFirma, decirFirma, mostrarFirma, type Momento } from "../core/pantallaCliente";

// Botón para enseñar la firma en el monitor del cliente. Solo en ordenador: en el móvil se firma ahí mismo.
export default function FirmarEnOtraPantalla({ id, momento, onFirmado }: { id: string; momento: Momento; onFirmado: () => void }) {
  const [estado, setEstado] = useState<"" | "abriendo" | "esperando" | "bloqueada">("");
  const avisar = useRef(onFirmado);
  useEffect(() => { avisar.current = onFirmado; });

  useEffect(() => {
    const c = canalFirma((m) => {
      if (m.tipo === "firmado" && m.id === id && m.momento === momento) avisar.current();
    });
    return c.cerrar;
  }, [id, momento]);

  async function abrir() {
    setEstado("abriendo");
    setEstado((await mostrarFirma(id, momento)) === "ok" ? "esperando" : "bloqueada");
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
      {estado === "bloqueada" && <p className="mt-2 text-[15px] font-semibold text-red-600">El navegador no ha dejado abrir la ventana. Permite las ventanas emergentes para esta página y vuelve a pulsar.</p>}
    </div>
  );
}
