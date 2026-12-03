'use client';

// Pantalla del cliente: se deja abierta en el otro monitor. Enseña la firma o su móvil/correo para comprobarlo, sin menús ni avisos del taller.

import { useEffect, useRef, useState } from "react";
import SignaturePad from "../components/SignaturePad";
import ContactoCliente, { useContacto } from "../components/ContactoCliente";
import { Button } from "../components/ds";
import CasillasEntrega, { elegidas, SIN_MARCAR, type Marcadas } from "../components/CasillasEntrega";
import RevisarOrden from "../components/RevisarOrden";
import Comprobar from "./Comprobar";
import FirmarPresupuesto from "./FirmarPresupuesto";
import { addSignature, conIva, eur, getBudget, getSummary, listSignatures, type OrdenBudget } from "../core/ordenApi";
import { cleanClientName, getWorkOrderById, hasNoPlate, vehicleText } from "../core/ordersApi";
import { canalFirma, esVia, PANTALLA_COMPLETA, type MensajeFirma, type Momento, type Via } from "../core/pantallaCliente";

type Firma = { id: string; momento: Momento; clave: number };
type Datos = { cliente: string; vehiculo: string; texto: string; lineas: OrdenBudget["lines"]; total: number };

const SIN_USAR_MS = 10 * 60_000; // si nadie firma, se quita solo
const VERSION_MS = 3 * 60_000;

/** Los archivos de la página publicada: si cambian, hay versión nueva. */
async function versionPublicada(): Promise<string> {
  const r = await fetch("/firmar", { cache: "no-store" });
  if (!r.ok) throw new Error();
  return [...new Set((await r.text()).match(/\/_next\/static\/[^"'\\?]+\.js/g) ?? [])].sort().join();
}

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
  const [comprobar, setComprobar] = useState<{ id: string; via: Via; clave: number } | null>(null);
  const [presupuesto, setPresupuesto] = useState<{ id: string; clave: number } | null>(null);
  const [revisada, setRevisada] = useState(false);
  const [marcadas, setMarcadas] = useState<Marcadas>(SIN_MARCAR);
  const [oficina, setOficina] = useState<string | null>(null);
  const [gracias, setGracias] = useState("");
  const [error, setError] = useState("");
  const [completa, setCompleta] = useState(true);
  const canal = useRef<ReturnType<typeof canalFirma> | null>(null);
  const version = useRef("");
  const contacto = useContacto(firma?.id ?? null, true);

  function limpiar() {
    setFirma(null);
    setComprobar(null);
    setPresupuesto(null);
    setDatos(null);
    setError("");
    window.history.replaceState(null, "", "/firmar");
  }

  useEffect(() => {
    const mostrar = (id: string, momento: Momento) => {
      setGracias("");
      setError("");
      setDatos(null);
      setComprobar(null);
      setPresupuesto(null);
      setRevisada(false);
      setMarcadas(SIN_MARCAR);
      setFirma({ id, momento, clave: Date.now() });
      window.history.replaceState(null, "", `/firmar?id=${encodeURIComponent(id)}&m=${momento}`);
    };
    const pedirDato = (id: string, via: Via) => {
      setGracias("");
      setError("");
      setDatos(null);
      setFirma(null);
      setPresupuesto(null);
      setOficina(null);
      setComprobar({ id, via, clave: Date.now() });
      window.history.replaceState(null, "", `/firmar?id=${encodeURIComponent(id)}&m=${via}`);
    };
    const verPresupuesto = (id: string) => {
      setGracias("");
      setError("");
      setDatos(null);
      setFirma(null);
      setComprobar(null);
      setPresupuesto({ id, clave: Date.now() });
      window.history.replaceState(null, "", `/firmar?id=${encodeURIComponent(id)}&m=PRESUPUESTO`);
    };
    const esEsta = (id: string) => new URLSearchParams(window.location.search).get("id") === id;
    const c = canalFirma((m: MensajeFirma) => {
      if (m.tipo === "hay-alguien") c.decir({ tipo: "aqui-estoy", ref: m.ref, completa: !!document.fullscreenElement, x: window.screenX, comprueba: true, presupuesto: true });
      if (m.tipo === "mostrar") mostrar(m.id, m.momento);
      if (m.tipo === "presupuesto") verPresupuesto(m.id);
      if (m.tipo === "comprobar") pedirDato(m.id, m.via);
      if (m.tipo === "valor" && esEsta(m.id)) setOficina(m.valor);
      if (m.tipo === "quitar" && esEsta(m.id)) limpiar();
    });
    canal.current = c;
    const q = new URLSearchParams(window.location.search);
    const id = q.get("id");
    const que = q.get("m");
    if (id && que === "PRESUPUESTO") verPresupuesto(id);
    else if (id && esVia(que)) pedirDato(id, que);
    else if (id) mostrar(id, que === "ENTREGA" ? "ENTREGA" : "ENTRADA");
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
    if (!comprobar && !presupuesto) return;
    const t = setTimeout(() => limpiar(), SIN_USAR_MS);
    return () => clearTimeout(t);
  }, [comprobar, presupuesto]);

  useEffect(() => {
    if (!gracias) return;
    const t = setTimeout(() => setGracias(""), 8000);
    return () => clearTimeout(t);
  }, [gracias]);

  // La ventana se queda abierta días: con una versión nueva se recarga sola, solo si no se está usando.
  const libre = !firma && !comprobar && !presupuesto && !gracias;
  useEffect(() => {
    if (!libre) return;
    let vivo = true;
    const mirar = () => versionPublicada()
      .then((v) => {
        if (!vivo) return;
        if (version.current && version.current !== v) window.location.reload();
        version.current = v;
      })
      .catch(() => undefined);
    if (!version.current) void mirar();
    const t = setInterval(() => void mirar(), VERSION_MS);
    return () => { vivo = false; clearInterval(t); };
  }, [libre]);

  async function guardar(name: string, dataUrl: string) {
    if (!firma) return;
    setError("");
    try {
      await contacto.guardar();
      await addSignature(firma.id, { moment: firma.momento, signerName: name, dataUrl, elecciones: firma.momento === "ENTREGA" ? elegidas(marcadas) : null });
      canal.current?.decir({ tipo: "firmado", id: firma.id, momento: firma.momento });
      limpiar();
      setGracias("Tu firma se ha guardado.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se ha podido guardar la firma. Avisa a la oficina.");
    }
  }

  return (
    <main className="ds flex min-h-screen flex-col bg-white px-6 py-6 [@media(max-height:850px)]:py-3 text-[#0f2a44]">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/hoja/talleres-malu.png" alt="Talleres MALU" className="h-14 w-auto" />
        {!completa && <Button kind="ghost" size="sm" onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)}>Pantalla completa</Button>}
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center py-6 [@media(max-height:850px)]:py-2">
        {gracias ? (
          <div className="text-center">
            <p className="text-[44px] font-extrabold">Gracias</p>
            <p className="mt-2 text-[22px] text-slate-600">{gracias}</p>
          </div>
        ) : presupuesto ? (
          <FirmarPresupuesto key={presupuesto.clave} id={presupuesto.id} onFin={(firmado) => {
            if (firmado) canal.current?.decir({ tipo: "presupuesto-firmado", id: presupuesto.id });
            limpiar();
            if (firmado) setGracias("Has aceptado el presupuesto.");
          }} />
        ) : comprobar ? (
          <Comprobar key={comprobar.clave} id={comprobar.id} via={comprobar.via} oficina={oficina} onNo={() => canal.current?.decir({ tipo: "no-es", id: comprobar.id, via: comprobar.via })} onSi={(valor) => {
            canal.current?.decir({ tipo: "comprobado", id: comprobar.id, via: comprobar.via, valor });
            limpiar();
            setGracias(`Te mandamos la hoja a ${valor}`);
          }} />
        ) : !firma ? (
          <p className="text-center text-[26px] text-slate-500">Bienvenido</p>
        ) : !datos ? (
          <p className="text-center text-[22px] text-slate-500">{error || "Un momento…"}</p>
        ) : firma.momento === "ENTREGA" && !revisada ? (
          <div className="grid gap-x-10 gap-y-5 lg:grid-cols-[1.25fr_1fr] lg:items-start">
            <div>
              <h1 className="text-[32px] font-extrabold tracking-tight">Revisa tu orden</h1>
              <p className="text-[20px] text-slate-600">{[datos.vehiculo, datos.cliente].filter(Boolean).join(" · ")}</p>
              <RevisarOrden key={firma.clave} id={firma.id} grande />
            </div>
            <div>
              <h2 className="mb-3 text-[24px] font-extrabold tracking-tight">Antes de firmar, marca:</h2>
              <CasillasEntrega grande valor={marcadas} onChange={setMarcadas} />
              <div className="sticky bottom-0 z-10 mt-4 bg-white pb-2 pt-2">
                <button type="button" disabled={!elegidas(marcadas)} onClick={() => setRevisada(true)} className="h-20 w-full rounded-2xl bg-[#0f2a44] px-4 text-[24px] font-bold text-white disabled:opacity-40">Está bien, continuar para firmar</button>
                <p className="mt-2 text-center text-[17px] text-slate-500">{elegidas(marcadas) ? "Si algo no está bien, díselo a la oficina antes de firmar." : "Marca las tres opciones para continuar."}</p>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-4">
              <h1 className="text-[32px] font-extrabold tracking-tight">{firma.momento === "ENTREGA" ? "Firma de entrega" : "Firma de entrada"}</h1>
              {firma.momento === "ENTREGA" && <button type="button" onClick={() => setRevisada(false)} className="h-14 shrink-0 rounded-xl border-2 border-slate-300 px-5 text-[19px] font-bold">Ver la orden otra vez</button>}
            </div>
            <p className="mb-5 text-[20px] text-slate-600">{[datos.vehiculo, datos.cliente].filter(Boolean).join(" · ")}</p>
            <SignaturePad key={firma.clave} grande orden={firma.id} text={datos.texto} defaultName={datos.cliente} onSave={guardar} antes={(
              <>
                {datos.lineas.length > 0 && (
                  <div className="mb-4 rounded-xl border border-slate-200 px-4">
                    <div className="max-h-[30vh] overflow-y-auto">
                      {datos.lineas.map((l) => (
                        <div key={l.id} className="flex justify-between gap-4 border-b border-slate-100 py-2 text-[18px] text-slate-700"><span>{l.concept}</span><span className="shrink-0 tabular-nums">{eur(l.qty * l.price)}</span></div>
                      ))}
                    </div>
                    <div className="flex justify-between py-2 text-[20px] font-extrabold"><span>Total con IVA</span><span className="tabular-nums">{eur(datos.total)}</span></div>
                  </div>
                )}
                <ContactoCliente contacto={contacto} enCliente />
              </>
            )} />
            {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[18px] font-semibold text-red-600">{error}</p>}
          </>
        )}
      </div>
    </main>
  );
}
