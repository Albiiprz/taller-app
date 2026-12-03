'use client';

// Botones de la hoja: mandarla al cliente por WhatsApp o por correo con el PDF.

import { useEffect, useState } from "react";
import { IconoCorreo, IconoWhatsapp } from "../../../components/ContactoCliente";
import { enviarPorCorreo, getContacto, getEnvios, prepararWhatsapp, verMovil, type Contacto, type Envio } from "../../../core/hojaEnvioApi";

type Via = "WHATSAPP" | "EMAIL";
const boton = "inline-flex items-center gap-2 rounded-xl border border-slate-400 bg-white px-4 py-2.5 text-[17px] font-bold text-[#0f2a44]";
const cuando = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });

export default function EnviarHoja({ id }: { id: string }) {
  const [via, setVia] = useState<Via | null>(null);
  const [contacto, setContacto] = useState<Contacto | null>(null);
  const [envios, setEnvios] = useState<Envio[]>([]);
  const [para, setPara] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState("");
  const [enlace, setEnlace] = useState("");

  useEffect(() => {
    getEnvios(id).then(setEnvios).catch(() => undefined);
  }, [id]);

  async function abrir(v: Via) {
    setVia(v);
    setError("");
    setHecho("");
    setEnlace("");
    setPara("");
    setContacto(null);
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
    setEnlace("");
    // La ventana se abre ya, con el clic; después el navegador la bloquearía.
    const w = via === "WHATSAPP" ? window.open("about:blank", "_blank") : null;
    try {
      if (via === "EMAIL") {
        setEnvios(await enviarPorCorreo(id, para));
        setHecho(`Enviada a ${para.trim()}.`);
      } else {
        const r = await prepararWhatsapp(id, para);
        setEnvios(r.envios);
        setEnlace(r.whatsapp);
        if (w) { w.opener = null; w.location.href = r.whatsapp; }
        setHecho("WhatsApp abierto con el mensaje escrito: solo falta pulsar enviar.");
      }
    } catch (e) {
      w?.close();
      setError(e instanceof Error ? e.message : "No se ha podido enviar.");
    } finally {
      setBusy(false);
    }
  }

  const ultimo = (v: Via) => envios.find((e) => e.canal === v);
  const sinCorreo = via === "EMAIL" && contacto && !contacto.correoListo;

  return (
    <>
      <button type="button" className={boton} onClick={() => void abrir("WHATSAPP")}><IconoWhatsapp className="h-5 w-5" /> WhatsApp</button>
      <button type="button" className={boton} onClick={() => void abrir("EMAIL")}><IconoCorreo className="h-5 w-5" /> Email</button>

      {via && (
        <div className="ds-fade fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/50 print:hidden sm:items-center" onClick={() => !busy && setVia(null)}>
          <div className="ds-sheet max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-[21px] font-extrabold text-[#0f2a44]">{via === "EMAIL" ? <IconoCorreo /> : <IconoWhatsapp />} {via === "EMAIL" ? "Enviar por email" : "Enviar por WhatsApp"}</h3>
              <button type="button" onClick={() => setVia(null)} className="rounded-lg px-2 py-1 text-[16px] text-slate-500">Cerrar</button>
            </div>
            {!contacto ? <p className="text-[16px] text-slate-500">{error || "Cargando…"}</p> : (
              <>
                <label className="block">
                  <span className="mb-1 block text-[15px] font-semibold text-slate-700">{via === "EMAIL" ? "Correo del cliente" : "Móvil del cliente"}</span>
                  <input className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-[18px] text-[#0f2a44] outline-none focus:border-[#0f2a44]"
                    type={via === "EMAIL" ? "email" : "tel"} autoComplete="off" value={para} placeholder={via === "EMAIL" ? "Sin correo en la ficha" : "Sin móvil en la ficha"} onChange={(e) => setPara(e.target.value)} />
                </label>
                <p className="mt-1.5 text-[14px] text-slate-500">Si lo cambias, se queda guardado en la ficha del cliente.</p>
                {ultimo(via) && <p className="mt-2 text-[14px] text-slate-500">{via === "EMAIL" ? "Ya se envió" : "Ya se preparó"} a {ultimo(via)!.para} el {cuando(ultimo(via)!.cuando)}{ultimo(via)!.por ? ` (${ultimo(via)!.por})` : ""}.</p>}
                {sinCorreo && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[15px] text-amber-900">Falta poner el correo del taller en el servidor. Hasta entonces no se puede enviar por email.</p>}
                {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[15px] font-semibold text-red-600">{error}</p>}
                {hecho && <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-[15px] font-semibold text-green-700">{hecho}</p>}
                {enlace && <a href={enlace} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[15px] font-semibold text-[#0f2a44] underline">Abrir WhatsApp otra vez</a>}
                <button type="button" disabled={busy || !para.trim() || !!sinCorreo} onClick={() => void enviar()}
                  className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0f2a44] text-[17px] font-bold text-white disabled:opacity-50">
                  {busy ? "Preparando el PDF…" : via === "EMAIL" ? "Enviar con el PDF" : "Enviar por WhatsApp"}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
