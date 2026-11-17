'use client';

// Piezas de «Nueva cita» con el diseño claro (las usan /citas/nueva y /citas/asistente).

import { useState } from "react";
import { I, Segmented } from "../../components/ds";
import { semaphorePlainLabel } from "../../core/semaphore";

type Status = "GREEN" | "YELLOW" | "RED";
type Slot = { startAt: string; endAt: string };

const STATUS_DOT: Record<Status, string> = { GREEN: "bg-green-600", YELLOW: "bg-amber-500", RED: "bg-red-600" };
const STATUS_TEXT: Record<Status, string> = { GREEN: "text-green-700", YELLOW: "text-amber-600", RED: "text-red-600" };

export function slotLabel(iso: string) {
  return new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

/** «● Disponible / Limitado / Sin hueco» en verde, ámbar o rojo. */
export function StatusText({ status, light }: { status: Status; light?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 text-[16px] font-semibold ${light ? "text-white" : STATUS_TEXT[status]}`}>
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[status]} ${light ? "ring-2 ring-white" : ""}`} />
      {semaphorePlainLabel(status)}
    </span>
  );
}

/** Opción que se toca (técnico o día). Elegida: fondo azul marino. */
export function ChoiceRow({ title, status, selected, onClick }: { title: string; status: Status; selected?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={!!selected}
      className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3.5 text-left transition ${selected ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-300 bg-white text-[#0f2a44] hover:border-[#0f2a44]"}`}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[19px] font-extrabold tracking-tight">{title}</span>
        <StatusText status={status} light={selected} />
      </span>
      {selected && <I name="check" className="h-6 w-6 shrink-0" strokeWidth={2.6} />}
    </button>
  );
}

/** Horas libres de mañana o de tarde en botones; la elegida en azul marino. */
export function SlotPicker({ morning, afternoon, selected, onPick }: {
  morning: Slot[]; afternoon: Slot[]; selected: Slot | null; onPick: (s: Slot) => void;
}) {
  const [period, setPeriod] = useState<"m" | "t" | null>(null);
  const shown = period ?? (morning.length === 0 && afternoon.length > 0 ? "t" : "m");
  const slots = shown === "m" ? morning : afternoon;
  return (
    <div>
      <Segmented
        value={shown}
        onChange={setPeriod}
        options={[
          { value: "m", label: `Mañana (${morning.length})` },
          { value: "t", label: `Tarde (${afternoon.length})` },
        ]}
      />
      {slots.length === 0 ? (
        <p className="py-5 text-center text-[17px] text-slate-500">{shown === "m" ? "Sin huecos por la mañana." : "Sin huecos por la tarde."}</p>
      ) : (
        <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {slots.map((s) => {
            const on = selected?.startAt === s.startAt;
            return (
              <button key={s.startAt} type="button" onClick={() => onPick(s)} aria-pressed={on}
                className={`min-h-[52px] rounded-xl border text-[18px] font-bold tabular-nums transition ${on ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-300 bg-white text-[#0f2a44] hover:border-[#0f2a44]"}`}>
                {slotLabel(s.startAt)}
              </button>
            );
          })}
        </div>
      )}
      {selected && (
        <p className="mt-4 flex items-center gap-2 text-[17px] font-semibold text-[#0f2a44]">
          <I name="check" className="h-5 w-5 text-green-600" strokeWidth={2.6} />
          Hora elegida: {slotLabel(selected.startAt)}
        </p>
      )}
    </div>
  );
}

export function CloseIcon({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function MicIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3zM19 10a7 7 0 0 1-14 0M12 17v4M8 21h8" />
    </svg>
  );
}

export function Msg({ tone, children }: { tone: "ok" | "error" | "warn"; children: React.ReactNode }) {
  const cls = tone === "ok" ? "bg-green-50 text-green-700" : tone === "warn" ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-600";
  return <p className={`rounded-xl px-4 py-3 text-[16px] font-semibold ${cls}`}>{children}</p>;
}
