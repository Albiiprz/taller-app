'use client';

// Pantalla del cliente: se deja abierta en el otro monitor. Solo enseña la firma, sin menús ni avisos del taller.

import { useEffect, useRef, useState } from "react";
import SignaturePad from "../components/SignaturePad";
import ContactoCliente, { useContacto } from "../components/ContactoCliente";
import { Button } from "../components/ds";
import { addSignature, conIva, eur, getBudget, getSummary, listSignatures, type OrdenBudget } from "../core/ordenApi";
import { cleanClientName, getWorkOrderById, hasNoPlate, vehicleText } from "../core/ordersApi";
import { canalFirma, PANTALLA_COMPLETA, type MensajeFirma, type Momento } from "../core/pantallaCliente";

type Firma = { id: string; momento: Momento; clave: number };
type Datos = { cliente: string; vehiculo: string; texto: string; lineas: OrdenBudget["lines"]; total: number };

const SIN_USAR_MS = 10 * 60_000; // si nadie firma, se quita solo

async function cargar(id: string, momento: Momento): Promise<Datos | null> {
  const [ot, budget, summary, firmas] = await Promise.all([getWorkOrderById(id), getBudget(id), getSummary(id), listSignatures(id)]);
  if (firmas.some((f) => f.moment === momento)) return null; // ya está firmada
  const total = conIva(budget.lines.reduce((a, l) => a + l.qty * l.price, 0)).total;
  const texto = momento === "ENTREGA"
    ? `Recojo ${vehicleText(ot.plate)}. ${summary.garantia}`
    : budget.lines.length > 0
      ? `Acepto el presupuesto de ${eur(total)} IVA incluido y dejo ${vehicleText(ot.plate)} en el taller.`
      : `Dejo ${vehicleText(ot.plate)} en el taller y autorizo el diagnóstico. El presupuesto se me comunicará antes de reparar.`;
  return {
    cliente: cleanClientName(ot.clientName) ?? "",
    vehiculo: hasNoPlate(ot.plate) ? "" : ot.plate,
    texto,
    lineas: momento === "ENTRADA" ? budget.lines : [],
    total,
  };
}

export default function FirmarPage() {
  const [firma, setFirma] = useState<Firma | null>(null);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [gracias, setGracias] = useState(false);
  const [error, setError] = useState("");
  const [completa, setCompleta] = useState(true);
  const canal = useRef<ReturnType<typeof canalFirma> | null>(null);
  const contacto = useContacto(firma?.id ?? null);

  function limpiar() {
    setFirma(null);
    setDatos(null);
    setError("");
    window.history.replaceState(null, "", "/firmar");
  }

  useEffect(() => {
    const mostrar = (id: string, momento: Momento) => {
      setGracias(false);
      setError("");
      setDatos(null);
      setFirma({ id, momento, clave: Date.now() });
      window.history.replaceState(null, "", `/firmar?id=${encodeURIComponent(id)}&m=${momento}`);
    };
    const c = canalFirma((m: MensajeFirma) => {
      if (m.tipo === "hay-alguien") c.decir({ tipo: "aqui-estoy", ref: m.ref, completa: !!document.fullscreenElement, x: window.screenX });
      if (m.tipo === "mostrar") mostrar(m.id, m.momento);
      if (m.tipo === "quitar" && new URLSearchParams(window.location.search).get("id") === m.id) limpiar();
    });
    canal.current = c;
    const q = new URLSearchParams(window.location.search);
    const id = q.get("id");
    if (id) mostrar(id, q.get("m") === "ENTREGA" ? "ENTREGA" : "ENTRADA");
    const pant = () => {
      setCompleta(!!document.fullscreenElement || !document.fullscreenEnabled);
      c.decir({ tipo: "completa", si: !!document.fullscreenElement });
    };
    pant();
    document.addEventListener("fullscreenchange", pant);
    const orden = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data === PANTALLA_COMPLETA && !document.fullscreenElement) void document.documentElement.requestFullscreen().catch(() => undefined);
    };
    window.addEventListener("message", orden);
    return () => { c.cerrar(); window.removeEventListener("message", orden); document.removeEventListener("fullscreenchange", pant); };
  }, []);

  useEffect(() => {
    if (!firma) return;
    let vivo = true;
    cargar(firma.id, firma.momento)
      .then((d) => { if (!vivo) return; if (d) setDatos(d); else limpiar(); })
      .catch(() => { if (vivo) setError("No se ha podido cargar. Avisa a la oficina."); });
    const t = setTimeout(() => limpiar(), SIN_USAR_MS);
    return () => { vivo = false; clearTimeout(t); };
  }, [firma]);

  useEffect(() => {
    if (!gracias) return;
    const t = setTimeout(() => setGracias(false), 8000);
    return () => clearTimeout(t);
  }, [gracias]);

  async function guardar(name: string, dataUrl: string) {
    if (!firma) return;
    setError("");
    try {
      await contacto.guardar();
      await addSignature(firma.id, { moment: firma.momento, signerName: name, dataUrl });
      canal.current?.decir({ tipo: "firmado", id: firma.id, momento: firma.momento });
      limpiar();
      setGracias(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se ha podido guardar la firma. Avisa a la oficina.");
    }
  }

  return (
    <main className="flex min-h-screen flex-col bg-white px-6 py-6 text-[#0f2a44]">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/hoja/talleres-malu.png" alt="Talleres MALU" className="h-14 w-auto" />
        {!completa && <Button kind="ghost" size="sm" onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)}>Pantalla completa</Button>}
      </header>

      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center py-6">
        {gracias ? (
          <div className="text-center">
            <p className="text-[44px] font-extrabold">Gracias</p>
            <p className="mt-2 text-[22px] text-slate-600">Tu firma se ha guardado.</p>
          </div>
        ) : !firma ? (
          <p className="text-center text-[26px] text-slate-500">Bienvenido</p>
        ) : !datos ? (
          <p className="text-center text-[22px] text-slate-500">{error || "Un momento…"}</p>
        ) : (
          <>
            <h1 className="text-[32px] font-extrabold tracking-tight">{firma.momento === "ENTREGA" ? "Firma de entrega" : "Firma de entrada"}</h1>
            <p className="mb-5 text-[20px] text-slate-600">{[datos.vehiculo, datos.cliente].filter(Boolean).join(" · ")}</p>
            {datos.lineas.length > 0 && (
              <div className="mb-5 rounded-xl border border-slate-200 px-4">
                {datos.lineas.map((l) => (
                  <div key={l.id} className="flex justify-between gap-4 border-b border-slate-100 py-2 text-[18px] text-slate-700"><span>{l.concept}</span><span className="shrink-0 tabular-nums">{eur(l.qty * l.price)}</span></div>
                ))}
                <div className="flex justify-between py-2 text-[20px] font-extrabold"><span>Total con IVA</span><span className="tabular-nums">{eur(datos.total)}</span></div>
              </div>
            )}
            <ContactoCliente contacto={contacto} grande />
            <SignaturePad key={firma.clave} grande text={datos.texto} defaultName={datos.cliente} onSave={guardar} />
            {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[18px] font-semibold text-red-600">{error}</p>}
          </>
        )}
      </div>
    </main>
  );
}
