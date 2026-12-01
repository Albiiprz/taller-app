'use client';

import { useCallback, useEffect, useState } from "react";
import { Button, Empty, PageHeader, Shell, Toast } from "../../components/ds";
import { useSession } from "../../components/useSession";
import { decidirCorreccion, getCorrecciones, TEXTO_ACCION, type Correccion } from "../../core/fichajeApi";

const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "");
const diaTexto = (ymd: string) => {
  const t = new Date(`${ymd}T12:00:00`).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const ESTADO: Record<Correccion["estado"], { t: string; c: string }> = {
  pending: { t: "Pendiente", c: "bg-amber-50 text-amber-800" },
  approved: { t: "Aprobada", c: "bg-green-50 text-green-800" },
  rejected: { t: "Rechazada", c: "bg-red-50 text-red-700" },
  cancelled: { t: "Anulada", c: "bg-slate-100 text-slate-500" },
};

/** Solicitudes de corrección de fichaje del personal (oficina y Administración). Quedan registradas en Tolday. */
export default function CorreccionesPage() {
  const { hasRole } = useSession();
  const isAdmin = hasRole("Administración") || hasRole("Oficina");
  const [todas, setTodas] = useState(false);
  const [lista, setLista] = useState<Correccion[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState("");

  const load = useCallback(async () => {
    try { setLista((await getCorrecciones(todas)).correcciones); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "No pude cargar las correcciones."); }
  }, [todas]);
  useEffect(() => { if (isAdmin) void load(); }, [isAdmin, load]);

  async function decidir(c: Correccion, decision: "aprobar" | "rechazar") {
    let comentario: string | undefined;
    if (decision === "rechazar") {
      const r = window.prompt(`¿Por qué rechazas la corrección de ${c.persona}? (se le enviará)`);
      if (r === null) return;
      comentario = r.trim() || undefined;
    }
    setBusy(c.id);
    try {
      await decidirCorreccion(c.id, decision, comentario);
      setToast(decision === "aprobar" ? `Aprobada. Se ha corregido en Tolday.` : "Rechazada.");
      setTimeout(() => setToast(""), 3500);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy("");
    }
  }

  if (!isAdmin) {
    return (
      <Shell back="/fichaje">
        <PageHeader title="Solicitudes de fichaje" />
        <Empty>Solo oficina y Administración pueden entrar aquí.</Empty>
      </Shell>
    );
  }

  return (
    <Shell back="/fichaje">
      <PageHeader title="Solicitudes de fichaje" subtitle="Lo que pide el personal cuando un fichaje está mal" />
      <div className="mb-3 flex gap-2">
        <Button kind={todas ? "outline" : "primary"} size="sm" onClick={() => setTodas(false)}>Pendientes</Button>
        <Button kind={todas ? "primary" : "outline"} size="sm" onClick={() => setTodas(true)}>Todas</Button>
      </div>
      {error && <p className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!lista && !error && <Empty>Cargando…</Empty>}
      {lista && lista.length === 0 && <Empty>{todas ? "Todavía no hay correcciones." : "No hay correcciones pendientes."}</Empty>}
      <div className="space-y-3">
        {lista?.map((c) => (
          <div key={c.id} className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2">
              <p className="flex-1 text-[19px] font-extrabold text-[#0f2a44]">{c.persona}</p>
              <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-bold ${ESTADO[c.estado].c}`}>{ESTADO[c.estado].t}</span>
            </div>
            <p className="mt-1 text-[16px] text-slate-700">{diaTexto(c.fecha)}</p>
            {c.cambios.map((x, i) => (
              <p key={i} className="mt-1 text-[17px] text-[#0f2a44]">
                <b>{x.tipo ? TEXTO_ACCION[x.tipo] : "Fichaje"}</b>: {x.antes ? <><s className="text-slate-400">{hora(x.antes)}</s> → </> : "sin fichar → "}<b>{hora(x.propuesta)}</b>
              </p>
            ))}
            {c.motivo && <p className="mt-1 text-[15px] text-slate-600">«{c.motivo}»</p>}
            {c.respuesta && c.estado !== "pending" && <p className="mt-1 text-[14px] text-slate-500">{c.respuesta}</p>}
            {c.estado === "pending" && (
              <div className="mt-3 flex gap-2">
                <Button full kind="success" disabled={busy === c.id} onClick={() => void decidir(c, "aprobar")}>Aprobar</Button>
                <Button full kind="danger" disabled={busy === c.id} onClick={() => void decidir(c, "rechazar")}>Rechazar</Button>
              </div>
            )}
          </div>
        ))}
      </div>
      <Toast message={toast} />
    </Shell>
  );
}
