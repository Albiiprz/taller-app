'use client';

// La oficina, al mandar la hoja: el cliente comprueba su móvil o su correo en el otro monitor. Solo en ordenador.

import { useEffect, useRef, useState } from "react";
import { canalFirma, decirFirma, mostrarFirma, mostrarSiSeUsa, ponerPantallaCompleta, type Resultado, type Via } from "../core/pantallaCliente";
import { Button } from "./ds";
import { consejoDe, instalada } from "./FirmarEnOtraPantalla";

type Estado = "" | "viendo" | "si" | "otra-vez" | "bloqueada";

export function useComprobar(id: string, via: Via | null, para: string | null, onSi: (valor: string) => void) {
  const [estado, setEstado] = useState<Estado>("");
  const [consejo, setConsejo] = useState("");
  const [faltaCompleta, setFaltaCompleta] = useState(false);
  const [dijoNo, setDijoNo] = useState(false);
  const avisar = useRef(onSi);
  const ahora = useRef(para);
  useEffect(() => { avisar.current = onSi; ahora.current = para; });

  useEffect(() => {
    if (!via) return;
    const c = canalFirma((m) => {
      if (m.tipo === "comprobado" && m.id === id && m.via === via) { avisar.current(m.valor); setEstado("si"); }
      if (m.tipo === "no-es" && m.id === id && m.via === via) setDijoNo(true);
      if (m.tipo === "dame" && m.id === id && ahora.current !== null) c.decir({ tipo: "valor", id, valor: ahora.current });
      if (m.tipo === "completa" && m.si) setFaltaCompleta(false);
    });
    return c.cerrar;
  }, [id, via]);

  // Al salir de la hoja con el panel abierto, se quita de su pantalla.
  const viendo = estado === "viendo";
  useEffect(() => (viendo ? () => decirFirma({ tipo: "quitar", id }) : undefined), [viendo, id]);

  function poner(r: Resultado | null) {
    if (!r) return;
    setDijoNo(false);
    setConsejo(consejoDe(r));
    setFaltaCompleta(r === "falta-completa");
    setEstado(r === "bloqueada" || r === "otra-vez" ? r : "viendo");
  }

  return {
    estado, consejo, faltaCompleta, dijoNo,
    alPulsar: (v: Via) => { setEstado(""); void mostrarSiSeUsa(id, v).then(poner); },
    mostrar: (v: Via) => { void mostrarFirma(id, v).then(poner); },
    valor: (valor: string) => {
      if (estado === "si") setEstado("");
      setDijoNo(false);
      if (viendo) decirFirma({ tipo: "valor", id, valor });
    },
    quitar: () => setEstado((e) => (e === "si" ? e : "")),
  };
}

export default function ComprobarEnPantalla({ pantalla, via }: { pantalla: ReturnType<typeof useComprobar>; via: Via }) {
  const { estado, consejo, faltaCompleta, dijoNo } = pantalla;
  return (
    <div className="mt-3 hidden lg:block">
      {estado === "si" ? (
        <p className="rounded-lg bg-green-50 px-3 py-2 text-[15px] font-semibold text-green-700">✓ El cliente ha dicho en su pantalla que es correcto.</p>
      ) : estado === "viendo" && dijoNo ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-[15px] font-semibold text-amber-900">El cliente dice que no es correcto. Pregúntale y cámbialo arriba: lo ve al momento en su pantalla.</p>
      ) : estado === "viendo" ? (
        <p className="rounded-lg bg-slate-100 px-3 py-2 text-[15px] text-slate-700">El cliente lo está viendo en su pantalla para comprobarlo. Si lo cambias aquí, lo ve al momento.</p>
      ) : (
        <Button kind="outline" full onClick={() => pantalla.mostrar(via)}>Que lo compruebe en su pantalla</Button>
      )}
      {estado === "viendo" && faltaCompleta && <Button full className="mt-2" onClick={() => { ponerPantallaCompleta(); }}>Ponerla a pantalla completa</Button>}
      {estado === "viendo" && consejo && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[15px] text-amber-900">{consejo}</p>}
      {estado === "otra-vez" && <p className="mt-2 text-[15px] font-semibold text-[#0f2a44]">Permiso dado. Pulsa otra vez para abrirla en el otro monitor.</p>}
      {estado === "bloqueada" && <p className="mt-2 text-[15px] font-semibold text-red-600">{instalada() ? "La app no ha podido abrir la ventana. Abre taller-app.duckdns.org en tu Chrome o Edge, permite las ventanas emergentes y vuelve a pulsar aquí." : "El navegador no ha dejado abrir la ventana. Permite las ventanas emergentes para esta página y vuelve a pulsar."}</p>}
    </div>
  );
}
