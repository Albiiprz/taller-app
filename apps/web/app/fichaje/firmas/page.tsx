'use client';

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Button, Empty, I, PageHeader, Shell, Toast } from "../../components/ds";
import { useSession } from "../../components/useSession";
import { generarFirmasMes, getEstadoFirmas, type EstadoFirmasMes } from "../../core/fichajeApi";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const textoMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const mesAnterior = () => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** Administración: quién ha firmado sus fichajes de cada mes. */
function FirmasMes() {
  const { hasRole } = useSession();
  const isAdmin = hasRole("Administración");
  const [mes, setMes] = useState(useSearchParams().get("mes") ?? mesAnterior());
  const [data, setData] = useState<EstadoFirmasMes | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");

  const load = useCallback(async () => {
    try { setData(await getEstadoFirmas(mes)); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "No pude cargar las firmas."); }
  }, [mes]);
  useEffect(() => { if (isAdmin) void load(); }, [isAdmin, load]);

  async function preparar() {
    setBusy(true);
    setError("");
    try {
      const r = await generarFirmasMes(mes);
      setToast(r.nuevos ? `Enviado a ${r.nuevos} persona${r.nuevos > 1 ? "s" : ""}.` : "Documentos al día.");
      setTimeout(() => setToast(""), 3500);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo preparar.");
    } finally {
      setBusy(false);
    }
  }

  if (!isAdmin) {
    return <Shell back="/administracion"><PageHeader title="Firmas de fichajes" /><Empty>Solo Administración puede entrar aquí.</Empty></Shell>;
  }

  const meses = Array.from(new Set([mesAnterior(), ...(data?.meses ?? [])])).sort().reverse();
  const firmadas = data?.personas.filter((p) => p.estado === "FIRMADA").length ?? 0;

  return (
    <Shell back="/administracion">
      <PageHeader title="Firmas de fichajes" subtitle="Cada persona firma sus fichajes del mes anterior el día 1" />
      <div className="mb-4 flex flex-wrap gap-2">
        {meses.map((m) => (
          <button key={m} type="button" onClick={() => setMes(m)}
            className={`rounded-xl border px-3.5 py-2 text-[15px] font-bold capitalize ${m === mes ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-200 bg-slate-50 text-[#0f2a44]"}`}>
            {textoMes(m)}
          </button>
        ))}
      </div>
      {error && <p className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!data && !error && <Empty>Cargando…</Empty>}
      {data && data.personas.length === 0 && (
        <div className="rounded-xl bg-slate-50 px-4 py-4 text-[16px] text-slate-700">
          Todavía no se han enviado los documentos de {textoMes(mes)}. Se envían solos el día 1 a las 8:00.
        </div>
      )}
      {data && data.personas.length > 0 && (
        <>
          <p className="mb-2 text-[15px] text-slate-600"><b className="text-[#0f2a44]">{firmadas} de {data.personas.length}</b> han firmado {textoMes(mes)}.</p>
          {data.personas.map((p) => (
            <Link key={p.userId} href={`/fichaje/firma/${mes}?persona=${p.userId}`} className="flex items-center gap-3 border-b border-slate-200 py-3.5">
              <span className={`h-3 w-3 shrink-0 rounded-full ${p.estado === "FIRMADA" ? "bg-green-600" : "bg-amber-500"}`} />
              <span className="min-w-0 flex-1">
                <span className="block text-[18px] font-bold text-[#0f2a44]">{p.nombre}</span>
                <span className="block text-[14px] text-slate-500">
                  {p.estado === "FIRMADA" ? `Firmado el ${new Date(p.firmadoAt!).toLocaleDateString("es-ES", { day: "numeric", month: "long" })}` : "Pendiente de firmar"}
                </span>
              </span>
              <I name="chevron" className="h-5 w-5 text-slate-400" />
            </Link>
          ))}
        </>
      )}
      <div className="mt-5">
        <Button full kind="outline" icon="sign" disabled={busy} onClick={() => void preparar()}>
          {busy ? "Preparando…" : data?.personas.length ? `Enviar a quien aún no lo tenga (${textoMes(mes)})` : `Enviar ya los documentos de ${textoMes(mes)}`}
        </Button>
      </div>
      <Toast message={toast} />
    </Shell>
  );
}

export default function Page() {
  return <Suspense fallback={null}><FirmasMes /></Suspense>;
}
