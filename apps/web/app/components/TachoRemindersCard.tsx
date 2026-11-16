'use client';

import { useEffect, useState } from "react";
import { listTachoReminders, markTachoReminderDone, type TachoReminder } from "../core/ordenApi";

// Vehículos con revisión de tacógrafo en el próximo mes (o ya pasada): oficina llama y lo marca como avisado.
export default function TachoRemindersCard({ role }: { role: string }) {
  const [rows, setRows] = useState<TachoReminder[]>([]);
  const [error, setError] = useState("");
  const canSee = role === "Administración" || role === "Oficina";

  useEffect(() => {
    if (!canSee) return;
    listTachoReminders(31).then(setRows).catch((e) => setError(e instanceof Error ? e.message : "No pude cargar los avisos de tacógrafo."));
  }, [canSee]);

  if (!canSee || (rows.length === 0 && !error)) return null;

  return (
    <section className="rounded-3xl border-2 border-amber-200 bg-amber-50 p-4">
      <p className="text-sm font-extrabold text-amber-900">Revisión de tacógrafo: avisar al cliente ({rows.length})</p>
      {error && <p className="mt-1 text-xs font-semibold text-rose-700">{error}</p>}
      <div className="mt-2 space-y-2">
        {rows.map((r) => {
          const date = new Date(`${r.nextRevision}T12:00:00`);
          const late = r.overdue;
          return (
            <div key={r.vehicleId} className="flex items-center justify-between gap-3 rounded-2xl bg-white p-3">
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900">{r.plate} · {r.clientCompany || r.clientName || "Sin cliente"}</p>
                <p className={`text-xs font-semibold ${late ? "text-rose-700" : "text-slate-600"}`}>
                  {late ? "Caducó el" : "Toca el"} {date.toLocaleDateString("es-ES")}
                  {r.clientPhone ? <> · <a className="underline" href={`tel:${r.clientPhone}`}>{r.clientPhone}</a></> : null}
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try { await markTachoReminderDone(r.vehicleId); setRows((prev) => prev.filter((x) => x.vehicleId !== r.vehicleId)); }
                  catch (e) { setError(e instanceof Error ? e.message : "No pude guardarlo."); }
                }}
                className="btn-tap shrink-0 rounded-xl bg-slate-900 px-3 py-2 text-xs font-extrabold text-white"
              >
                Ya avisado
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
