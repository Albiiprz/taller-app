'use client';

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Button, Empty, Shell, Toast } from "../../../components/ds";
import SignaturePad from "../../../components/SignaturePad";
import { firmarDocumentoMes, getDocumentoMes, textoMinutos, type DocumentoMes } from "../../../core/fichajeApi";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const textoMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "—");
const dia = (ymd: string) => {
  const t = new Date(`${ymd}T12:00:00`).toLocaleDateString("es-ES", { weekday: "short", day: "numeric" }).replace(",", "");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const fechaHora = (iso: string) => new Date(iso).toLocaleString("es-ES", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Documento mensual de fichajes: la persona lo revisa y lo firma con el dedo. */
function FirmaMes() {
  const params = useParams<{ mes: string }>();
  const mes = Array.isArray(params.mes) ? params.mes[0]! : params.mes;
  const persona = useSearchParams().get("persona") ?? undefined;
  const [doc, setDoc] = useState<DocumentoMes | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const load = useCallback(async () => {
    try { setDoc(await getDocumentoMes(mes, persona)); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo abrir el documento."); }
  }, [mes, persona]);
  useEffect(() => { void load(); }, [load]);

  async function firmar(nombre: string, firma: string) {
    if (!doc) return;
    try {
      setDoc(await firmarDocumentoMes(mes, { huella: doc.huella, firmante: nombre, firma }));
      setToast("Firmado. Gracias.");
      setTimeout(() => setToast(""), 3500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo firmar.");
      void load();
    }
  }

  const c = doc?.contenido;
  const signo = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "");

  return (
    <Shell back={persona ? "/fichaje/firmas" : "/fichaje"}>
      <style>{`@media print { header, nav, .no-print { display: none !important; } body { background: #fff; } }`}</style>
      {error && <p className="no-print mb-3 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!doc && !error && <Empty>Cargando…</Empty>}
      {doc && c && (
        <div className="mx-auto max-w-2xl">
          <div className={`no-print mb-4 rounded-xl px-4 py-3 text-[16px] font-semibold ${doc.estado === "FIRMADA" ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-900"}`}>
            {doc.estado === "FIRMADA"
              ? `Firmado el ${fechaHora(doc.firmadoAt!)}.`
              : persona ? "Todavía sin firmar." : "Revisa tus fichajes y firma al final."}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Registro de jornada</p>
            <h1 className="mt-1 text-[26px] font-extrabold leading-tight text-[#0f2a44]">{textoMes(c.mes).replace(/^./, (x) => x.toUpperCase())}</h1>
            <p className="mt-1 text-[16px] text-slate-700"><b>{c.persona}</b> · {c.empresa}</p>

            <table className="mt-4 w-full border-collapse text-[14px] sm:text-[15px]">
              <thead>
                <tr className="border-b-2 border-slate-300 text-left text-slate-600">
                  <th className="py-2 pr-2 font-semibold">Día</th>
                  <th className="py-2 pr-2 font-semibold">Entrada</th>
                  <th className="py-2 pr-2 font-semibold">Salida</th>
                  <th className="py-2 pr-2 text-right font-semibold">Pausa</th>
                  <th className="py-2 text-right font-semibold">Horas</th>
                </tr>
              </thead>
              <tbody>
                {c.dias.filter((d) => d.entrada || d.previsto || d.ausencia).map((d) => (
                  <tr key={d.fecha} className="border-b border-slate-200 align-top">
                    <td className="py-1.5 pr-2 font-semibold text-[#0f2a44]">{dia(d.fecha)}</td>
                    {d.entrada ? (
                      <>
                        <td className="py-1.5 pr-2 tabular-nums">{hora(d.entrada)}</td>
                        <td className="py-1.5 pr-2 tabular-nums">{hora(d.salida)}{d.salidaAutomatica ? <span className="text-amber-700"> *</span> : null}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{d.pausa ? textoMinutos(d.pausa) : "—"}</td>
                        <td className="py-1.5 text-right font-semibold tabular-nums">{textoMinutos(d.trabajado)}</td>
                      </>
                    ) : (
                      <td colSpan={4} className={`py-1.5 ${d.ausencia ? "text-slate-600" : "text-red-600"}`}>{d.ausencia ?? "Sin fichar"}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {c.dias.some((d) => d.salidaAutomatica) && (
              <p className="mt-2 text-[13px] text-amber-800">* Salida cerrada por la app (provisional). Si la hora no es la real, pide una corrección antes de firmar.</p>
            )}

            <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
              <div><p className="text-[12px] text-slate-500">Trabajadas</p><p className="text-[17px] font-extrabold text-[#0f2a44]">{textoMinutos(c.totales.trabajado)}</p></div>
              <div><p className="text-[12px] text-slate-500">Según horario</p><p className="text-[17px] font-extrabold text-[#0f2a44]">{textoMinutos(c.totales.previsto)}</p></div>
              <div><p className="text-[12px] text-slate-500">Diferencia</p><p className={`text-[17px] font-extrabold ${c.totales.diferencia >= 0 ? "text-green-700" : "text-red-600"}`}>{signo(c.totales.diferencia)}{textoMinutos(c.totales.diferencia)}</p></div>
            </div>

            <p className="mt-4 text-[14px] text-slate-600">
              Con mi firma confirmo que este registro recoge mi jornada de {textoMes(c.mes)} (art. 34.9 del Estatuto de los Trabajadores).
              El registro original queda guardado en Tolday.
            </p>

            {doc.estado === "FIRMADA" && doc.firma && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <p className="text-[14px] text-slate-600">Firmado por <b className="text-[#0f2a44]">{doc.firmante}</b> el {fechaHora(doc.firmadoAt!)}</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={doc.firma} alt="Firma" className="mt-2 h-28 w-auto rounded-lg border border-slate-200 bg-white" />
                <p className="mt-1 text-[11px] text-slate-400">Huella del documento: {doc.huella.slice(0, 16)}…</p>
              </div>
            )}
          </div>

          <div className="no-print mt-5 space-y-4">
            {doc.estado === "PENDIENTE" && !persona && (
              <>
                <Link href={`/fichaje/horas?mes=${mes}`} className="block rounded-xl border border-slate-300 px-4 py-3 text-center text-[16px] font-semibold text-[#0f2a44]">
                  Algo está mal → pedir una corrección
                </Link>
                <SignaturePad
                  text={`Firma tus fichajes de ${textoMes(mes)}. Solo si todo está bien.`}
                  defaultName={c.persona}
                  confirmLabel="Firmar mis fichajes"
                  avisoLegal
                  onSave={firmar}
                />
              </>
            )}
            <Button full kind="outline" icon="download" onClick={() => window.print()}>Guardar en PDF o imprimir</Button>
          </div>
        </div>
      )}
      <Toast message={toast} />
    </Shell>
  );
}

export default function Page() {
  return <Suspense fallback={null}><FirmaMes /></Suspense>;
}
