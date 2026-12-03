'use client';

// Botones de la hoja: mandarla al cliente por WhatsApp o por correo con el PDF.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { IconoCorreo, IconoWhatsapp } from "../../../components/ContactoCliente";
import ComprobarEnPantalla, { useComprobar } from "../../../components/ComprobarEnPantalla";
import { enviarPorCorreo, getContacto, getEnvios, prepararWhatsapp, verMovil, type Contacto, type Envio, type TipoHoja, type Whatsapp } from "../../../core/hojaEnvioApi";
import type { Via } from "../../../core/pantallaCliente";

/** En el ordenador, directo a WhatsApp Web (sin la página intermedia); en el móvil, la app. */
const chat = (w: Whatsapp) => {
  const texto = encodeURIComponent(w.texto);
  return window.matchMedia("(pointer: fine) and (min-width: 900px)").matches
    ? `https://web.whatsapp.com/send?phone=${w.numero}&text=${texto}`
    : `https://wa.me/${w.numero}?text=${texto}`;
};

/** Copia la hoja como imagen, para pegarla en el chat con Ctrl + V. */
async function copiarImagen(url: string) {
  const png = fetch(url).then(async (r) => {
    if (!r.ok) throw new Error();
    const b = await createImageBitmap(await r.blob());
    const c = document.createElement("canvas");
    c.width = b.width;
    c.height = b.height;
    c.getContext("2d")!.drawImage(b, 0, 0);
    return new Promise<Blob>((ok, ko) => c.toBlob((x) => (x ? ok(x) : ko(new Error())), "image/png"));
  });
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

const cuando = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });

/** Qué ha pasado con cada envío: si el cliente lo ha abierto y si ha visto el PDF. */
function Historial({ envios }: { envios: Envio[] }) {
  if (!envios.length) return null;
  return (
    <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 px-3 text-[14px]">
      {envios.slice(0, 4).map((e, i) => (
        <li key={i} className="py-2">
          <p className="text-slate-500">{e.canal === "EMAIL" ? "Enviado" : "Preparado"} el {cuando(e.cuando)} a <span className="break-all">{e.canal === "EMAIL" ? e.para : verMovil(e.para)}</span>{e.por ? ` (${e.por})` : ""}</p>
          {!e.seSabe ? <p className="text-slate-400">De antes: no se sabe si lo abrió</p>
            : e.abierta ? <p className="font-semibold text-green-700">✓ Abierto el {cuando(e.abierta)}{e.veces > 1 ? ` · ${e.veces} veces` : ""}{e.pdf ? ` · PDF el ${cuando(e.pdf)}` : " · PDF sin abrir"}</p>
              : <p className="font-semibold text-amber-700">Enlace sin abrir{e.canal === "EMAIL" ? " (puede haber visto el adjunto)" : ""}</p>}
        </li>
      ))}
    </ul>
  );
}

export default function EnviarHoja({ id, tipo = "ORDEN" }: { id: string; tipo?: TipoHoja }) {
  const [via, setVia] = useState<Via | null>(null);
  const [contacto, setContacto] = useState<Contacto | null>(null);
  const [envios, setEnvios] = useState<Envio[]>([]);
  const [para, setPara] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState("");
  const [wa, setWa] = useState<Whatsapp | null>(null);

  const pantalla = useComprobar(id, via, contacto ? para : null, (valor) => { setPara(valor); setError(""); });

  useEffect(() => {
    getEnvios(id, tipo).then(setEnvios).catch(() => undefined);
  }, [id, tipo]);

  async function abrir(v: Via) {
    setVia(v);
    setError("");
    setHecho("");
    setWa(null);
    setPara("");
    setContacto(null);
    pantalla.alPulsar(v);
    try {
      const c = await getContacto(id);
      setContacto(c);
      setPara(v === "EMAIL" ? c.email : verMovil(c.movil));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se han podido cargar los datos del cliente.");
    }
  }

  async function enviar() {
    setBusy(true);
    setError("");
    setHecho("");
    setWa(null);
    // La ventana se abre ya, con el clic; después el navegador la bloquearía.
    const w = via === "WHATSAPP" ? window.open("about:blank", "_blank") : null;
    try {
      if (via === "EMAIL") {
        setEnvios(await enviarPorCorreo(id, para, tipo));
        setHecho(`${tipo === "PRESUPUESTO" ? "Enviado" : "Enviada"} a ${para.trim()}.`);
        pantalla.quitar();
      } else {
        const r = await prepararWhatsapp(id, para, tipo);
        setEnvios(r.envios);
        setWa(r);
        if (w) { w.opener = null; w.location.href = chat(r); }
        pantalla.quitar();
        setHecho("WhatsApp abierto con el mensaje escrito: solo falta pulsar enviar.");
      }
    } catch (e) {
      w?.close();
      setError(e instanceof Error ? e.message : "No se ha podido enviar.");
    } finally {
      setBusy(false);
    }
  }

  function cerrar() {
    pantalla.quitar();
    setVia(null);
  }

  const marca = (v: Via) => {
    const suyos = envios.filter((e) => e.canal === v);
    if (!suyos.length) return null;
    const abierta = suyos.find((e) => e.abierta);
    return <span className={`hoja-hecha${abierta ? " hoja-abierta" : ""}`} title={abierta ? `Abierta el ${cuando(abierta.abierta!)}` : v === "EMAIL" ? "Enviada" : "Preparada"}>{abierta ? "✓✓" : "✓"}</span>;
  };
  const sinCorreo = via === "EMAIL" && contacto && !contacto.correoListo;

  return (
    <>
      <button type="button" className="hoja-accion hoja-accion-wa" title="Enviar por WhatsApp" onClick={() => void abrir("WHATSAPP")}><IconoWhatsapp className="h-5 w-5" /><span>WhatsApp</span>{marca("WHATSAPP")}</button>
      <button type="button" className="hoja-accion" title="Enviar por email" onClick={() => void abrir("EMAIL")}><IconoCorreo className="h-5 w-5" /><span>Email</span>{marca("EMAIL")}</button>

      {via && createPortal(
        <div className="ds ds-fade fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/50 print:hidden sm:items-center" onClick={() => !busy && cerrar()}>
          <div className="ds-sheet max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-[21px] font-extrabold text-[#0f2a44]">{via === "EMAIL" ? <IconoCorreo /> : <IconoWhatsapp />} {via === "EMAIL" ? "Enviar por email" : "Enviar por WhatsApp"}</h3>
              <button type="button" onClick={cerrar} className="rounded-lg px-2 py-1 text-[16px] text-slate-500">Cerrar</button>
            </div>
            {!contacto ? <p className="text-[16px] text-slate-500">{error || "Cargando…"}</p> : (
              <>
                <label className="block">
                  <span className="mb-1 block text-[15px] font-semibold text-slate-700">{via === "EMAIL" ? "Correo del cliente" : "Móvil del cliente"}</span>
                  <input className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-[18px] text-[#0f2a44] outline-none focus:border-[#0f2a44]"
                    type={via === "EMAIL" ? "email" : "tel"} autoComplete="off" value={para} placeholder={via === "EMAIL" ? "Sin correo en la ficha" : "Sin móvil en la ficha"} onChange={(e) => { setPara(e.target.value); pantalla.valor(e.target.value); }} />
                </label>
                <p className="mt-1.5 text-[14px] text-slate-500">Si lo cambias, se queda guardado en la ficha del cliente.</p>
                <ComprobarEnPantalla pantalla={pantalla} via={via} />
                <Historial envios={envios.filter((e) => e.canal === via)} />
                {sinCorreo && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[15px] text-amber-900">Falta poner el correo del taller en el servidor. Hasta entonces no se puede enviar por email.</p>}
                {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[15px] font-semibold text-red-600">{error}</p>}
                {hecho && <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-[15px] font-semibold text-green-700">{hecho}</p>}
                {wa && (
                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[15px] font-semibold text-[#0f2a44]">
                    <a href={chat(wa)} target="_blank" rel="noreferrer" className="underline">Abrir WhatsApp otra vez</a>
                    <a href={`whatsapp://send?phone=${wa.numero}&text=${encodeURIComponent(wa.texto)}`} className="hidden underline lg:inline">Abrir en el programa de WhatsApp</a>
                    <button type="button" className="hidden underline lg:inline" onClick={() => void copiarImagen(wa.imagen).then(() => setHecho("Hoja copiada como imagen: pégala en el chat con Ctrl + V."), () => setError("No se ha podido copiar la imagen."))}>Copiar la hoja como imagen</button>
                  </div>
                )}
                <button type="button" disabled={busy || !para.trim() || !!sinCorreo} onClick={() => void enviar()}
                  className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0f2a44] text-[17px] font-bold text-white disabled:opacity-50">
                  {busy ? "Preparando el PDF…" : via === "EMAIL" ? "Enviar con el PDF" : "Enviar por WhatsApp"}
                </button>
              </>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
