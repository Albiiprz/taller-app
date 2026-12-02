'use client';

// Piezas de «Nueva cita» con el diseño claro (las usan /citas/nueva y /citas/asistente).

import { Button, I, Sheet } from "../../components/ds";
import { searchClients, type ClientSummary } from "../../core/ordersApi";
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

/** Todas las horas libres del día juntas, en orden; la elegida en azul marino. */
export function SlotPicker({ morning, afternoon, selected, onPick }: {
  morning: Slot[]; afternoon: Slot[]; selected: Slot | null; onPick: (s: Slot) => void;
}) {
  const slots = [...morning, ...afternoon].sort((x, y) => x.startAt.localeCompare(y.startAt));
  return (
    <div>
      {slots.length === 0 ? (
        <p className="py-5 text-center text-[17px] text-slate-500">Sin horas libres este día.</p>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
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

const soloLetras = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();

/**
 * Fichas que ya tienen ese teléfono. `mia`: la que se llama igual (se usa sin preguntar).
 * `otras`: las que tienen otro nombre (hay que preguntar si es la misma persona).
 */
export async function fichasConTelefono(phone: string, name: string, menos?: number | null): Promise<{ mia?: ClientSummary; otras: ClientSummary[] }> {
  const digits = phone.replace(/\D/g, "").replace(/^(0034|34)(?=\d{9}$)/, "");
  if (digits.length < 9 || /^(\d)\1+$/.test(digits)) return { otras: [] };
  const found = (await searchClients(digits)).filter((c) => c.id !== menos && (c.phone ?? "").replace(/\D/g, "").includes(digits));
  const yo = soloLetras(name);
  const mia = found.find((c) => yo && (soloLetras(c.name) === yo || soloLetras(c.company) === yo));
  return { mia, otras: mia ? [] : found.slice(0, 5) };
}

/** «Ese teléfono ya es de…»: se elige la ficha o se dice que es otro cliente. */
export function AvisoTelefono({ name, otras, otroLabel, onUsar, onOtro, onClose }: {
  name: string; otras: ClientSummary[]; otroLabel: string; onUsar: (c: ClientSummary) => void; onOtro: () => void; onClose: () => void;
}) {
  return (
    <Sheet open={otras.length > 0} title="Ese teléfono ya está guardado" onClose={onClose}>
      <p className="text-[17px] text-slate-600">Has escrito <b className="text-[#0f2a44]">{name.trim() || "un cliente sin nombre"}</b>, pero ese teléfono es de:</p>
      <div className="mt-3 space-y-2">
        {otras.map((c) => (
          <button key={c.id} type="button" onClick={() => onUsar(c)} className="w-full rounded-xl border border-slate-300 px-4 py-3 text-left hover:border-[#0f2a44]">
            <p className="text-[18px] font-extrabold text-[#0f2a44]">{c.name}{c.company ? ` — ${c.company}` : ""}</p>
            <p className="text-[15px] text-slate-600">{[c.phone, c.city, c.plates.length > 1 ? `${c.plates.length} vehículos` : c.plates[0], c.code ? `nº ${c.code}` : ""].filter(Boolean).join(" · ")}</p>
            <p className="mt-1 text-[16px] font-bold text-[#0f2a44]">Es este cliente</p>
          </button>
        ))}
        <Button type="button" full kind="outline" onClick={onOtro}>{otroLabel}</Button>
      </div>
    </Sheet>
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
