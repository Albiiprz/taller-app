'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Empty, PageHeader, SectionHeader, Sheet, Shell, Toast } from "../../components/ds";
import { useSession } from "../../components/useSession";
import { discardDraft, listDrafts, type DraftAppointment } from "../../core/ordersApi";

function fecha(iso: string) {
  return new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}

export default function BorradoresPage() {
  const { hasRole } = useSession();
  const canSee = hasRole("Administración") || hasRole("Oficina");
  const [rows, setRows] = useState<DraftAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [asking, setAsking] = useState<DraftAppointment | null>(null);
  const [saving, setSaving] = useState(false);

  function load() {
    return listDrafts()
      .then(setRows)
      .catch((e) => setError(e instanceof Error ? e.message : "No pude cargar los borradores."))
      .finally(() => setLoading(false));
  }

  useEffect(() => { void load(); }, []);

  async function discard() {
    if (!asking) return;
    setSaving(true);
    setError("");
    try {
      await discardDraft(asking.id);
      setToast("Borrador descartado.");
      setTimeout(() => setToast(""), 2500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude descartar el borrador.");
    } finally {
      setAsking(null);
      setSaving(false);
      await load();
    }
  }

  const title = (d: DraftAppointment) => [d.plate, d.clientName].filter(Boolean).join(" · ") || "Sin cliente";

  function fila(d: DraftAppointment) {
    return (
      <div key={d.id} className="border-b border-slate-200 py-4">
        <p className="text-[19px] font-extrabold text-[#0f2a44]">{title(d)}</p>
        <p className="text-[16px] text-slate-600">{[d.workType, d.clientPhone].filter(Boolean).join(" · ")}</p>
        <p className="text-[15px] text-slate-500">Apuntado el {fecha(d.createdAt)}</p>
        {d.later && (
          <p className="text-[15px] font-semibold text-amber-700">
            {d.later.samePlate ? "Esta matrícula" : "Este cliente"} ya tiene cita el {fecha(d.later.startAt)}
          </p>
        )}
        <div className="mt-3 flex gap-2">
          <Link href={`/citas/${d.id}?volver=/citas/borradores`} className="inline-flex flex-1 items-center justify-center rounded-lg bg-[#0f2a44] px-4 py-2 text-[16px] font-bold text-white sm:flex-none">Poner hora</Link>
          <Button type="button" size="sm" kind="outline" className="flex-1 sm:flex-none" onClick={() => setAsking(d)}>Descartar</Button>
        </div>
      </div>
    );
  }

  const pendientes = rows.filter((d) => !d.later);
  const conCita = rows.filter((d) => d.later);

  return (
    <Shell back="/inicio">
      <PageHeader title="Borradores" subtitle="Citas apuntadas que aún no tienen hora." />
      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!canSee ? <Empty>No tienes permiso para ver los borradores.</Empty> : loading ? <Empty>Cargando…</Empty> : rows.length === 0 ? <Empty>No hay borradores.</Empty> : (
        <>
          {pendientes.length > 0 && <><SectionHeader title="Sin cita todavía" right={pendientes.length} />{pendientes.map(fila)}</>}
          {conCita.length > 0 && <><SectionHeader title="Quizá ya atendidos" right={conCita.length} />{conCita.map(fila)}</>}
        </>
      )}
      <Sheet open={!!asking} title="¿Descartar el borrador?" onClose={() => setAsking(null)}>
        <p className="text-[17px] text-slate-600">{asking ? title(asking) : ""}. Dejará de salir en la lista y no se podrá recuperar desde la app.</p>
        <Button type="button" full className="mt-4" disabled={saving} onClick={() => void discard()}>{saving ? "Descartando…" : "Descartar"}</Button>
      </Sheet>
      <Toast message={toast} />
    </Shell>
  );
}
