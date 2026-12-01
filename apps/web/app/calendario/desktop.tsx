'use client';

// Piezas del calendario de ordenador (estilo Google Calendar con los colores del taller):
// calendario pequeño, filtro de técnicos, resumen, ficha lateral y tarjeta al pasar el ratón.

import Link from "next/link";
import { I, type IconName } from "../components/ds";
import { timeBlockLabel, type TimeBlockKind } from "../core/labels";

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function ymdOf(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function MiniMonth({ month, selected, weekStart, weekEnd, onPick, onMonth }: {
  month: string; // YYYY-MM-01
  selected: string;
  weekStart: string;
  weekEnd: string;
  onPick: (ymd: string) => void;
  onMonth: (delta: -1 | 1) => void;
}) {
  const first = new Date(`${month.slice(0, 7)}-01T12:00:00`);
  const offset = (first.getDay() + 6) % 7; // lunes = 0
  const start = new Date(first);
  start.setDate(first.getDate() - offset);
  const today = ymdOf(new Date());
  const days = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return { ymd: ymdOf(d), day: d.getDate(), inMonth: d.getMonth() === first.getMonth() };
  });
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[17px] font-extrabold text-[#0f2a44]">{MONTHS[first.getMonth()].charAt(0).toUpperCase() + MONTHS[first.getMonth()].slice(1)} de {first.getFullYear()}</p>
        <div className="flex">
          <button type="button" onClick={() => onMonth(-1)} aria-label="Mes anterior" className="rounded-lg p-1.5 text-[#0f2a44] hover:bg-slate-100"><I name="back" className="h-5 w-5" /></button>
          <button type="button" onClick={() => onMonth(1)} aria-label="Mes siguiente" className="rounded-lg p-1.5 text-[#0f2a44] hover:bg-slate-100"><I name="chevron" className="h-5 w-5" /></button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[12px] font-semibold text-slate-400">
        {WEEKDAYS.map((d) => <span key={d} className="py-1">{d}</span>)}
      </div>
      <div className="grid grid-cols-7 text-center">
        {days.map((d) => {
          const isSel = d.ymd === selected;
          const inWeek = d.ymd >= weekStart && d.ymd <= weekEnd;
          return (
            <button key={d.ymd} type="button" onClick={() => onPick(d.ymd)}
              className={`mx-auto my-0.5 flex h-8 w-8 items-center justify-center rounded-lg text-[14px] tabular-nums transition-colors ${
                isSel ? "bg-[#0f2a44] font-extrabold text-white" : d.ymd === today ? "font-extrabold text-[#2563eb] ring-1 ring-[#2563eb]" : inWeek ? "bg-slate-100 font-semibold text-[#0f2a44]" : d.inMonth ? "text-[#0f2a44] hover:bg-slate-100" : "text-slate-300 hover:bg-slate-50"}`}>
              {d.day}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PeopleFilter({ people, hidden, onToggle, onAll }: {
  people: Array<{ id: string; name: string; color: string; count: number }>;
  hidden: Set<string>;
  onToggle: (id: string) => void;
  onAll: (on: boolean) => void;
}) {
  const allOn = people.every((p) => !hidden.has(p.id));
  const total = people.reduce((n, p) => n + p.count, 0);
  const box = (on: boolean, color = "#0f2a44") => (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2" style={{ borderColor: color, backgroundColor: on ? color : "transparent" }}>
      {on && <I name="check" className="h-3.5 w-3.5 text-white" strokeWidth={3} />}
    </span>
  );
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="mb-2 text-[17px] font-extrabold text-[#0f2a44]">Técnicos</p>
      <button type="button" onClick={() => onAll(!allOn)} className="flex w-full items-center gap-3 rounded-lg px-1 py-1.5 text-left text-[15px] text-[#0f2a44] hover:bg-slate-50">
        {box(allOn)}<span className="flex-1">Todos</span><span className="tabular-nums text-slate-500">{total}</span>
      </button>
      {people.map((p) => {
        const on = !hidden.has(p.id);
        return (
          <button key={p.id} type="button" onClick={() => onToggle(p.id)} className="flex w-full items-center gap-3 rounded-lg px-1 py-1.5 text-left text-[15px] text-[#0f2a44] hover:bg-slate-50">
            {box(on, p.color)}<span className={`flex-1 truncate ${on ? "" : "text-slate-400"}`}>{p.name}</span><span className="tabular-nums text-slate-500">{p.count}</span>
          </button>
        );
      })}
    </div>
  );
}

export function RangeSummary({ title, rows }: { title: string; rows: Array<{ icon: IconName; value: number; label: string }> }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="mb-3 text-[17px] font-extrabold text-[#0f2a44]">{title}</p>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5 text-[15px] text-[#0f2a44]">
            <I name={r.icon} className="h-5 w-5 text-slate-500" />
            <span><b className="text-[17px] font-extrabold">{r.value}</b> {r.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export type PanelEvent = {
  id: string;
  type: TimeBlockKind;
  sourceId: string | null;
  startAt: string;
  endAt: string;
  title: string;
  techName: string;
  color: { solid: string; soft: string };
  note?: string;
  appointment?: { clientName: string | null; clientPhone: string | null; vehiclePlate: string | null; workType: string | null } | null;
};

const hm = (iso: string) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
function duration(a: string, b: string) {
  const min = Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
  const h = Math.floor(min / 60), m = min % 60;
  if (h && m) return `${h} h ${m} min`;
  if (h) return h === 1 ? "1 hora" : `${h} horas`;
  return `${m} min`;
}

/** Ficha de la cita que entra por la derecha (el calendario se encoge para hacerle sitio). */
export function EventPanel({ event, onClose, onDelete, onRemoveBlock }: {
  event: PanelEvent; onClose: () => void; onDelete?: () => void; onRemoveBlock?: () => void;
}) {
  const a = event.appointment;
  const plate = a?.vehiclePlate || "";
  const date = new Date(event.startAt).toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const row = (icon: IconName, label: string, value: React.ReactNode) => (
    <div className="flex items-start gap-3 border-b border-slate-100 py-3">
      <I name={icon} className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
      <span className="w-24 shrink-0 text-[14px] text-slate-500">{label}</span>
      <span className="min-w-0 flex-1 break-words text-[15px] font-semibold text-[#0f2a44]">{value}</span>
    </div>
  );
  const isAppt = event.type === "APPOINTMENT";
  const dup = new URLSearchParams();
  if (a?.clientName) dup.set("nombre", a.clientName);
  if (a?.clientPhone) dup.set("telefono", a.clientPhone);
  if (plate) dup.set("matricula", plate);
  if (a?.workType) dup.set("trabajo", a.workType);
  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[19px] font-extrabold text-[#0f2a44]">{isAppt ? "Ficha de cita" : event.type === "INTERNAL" ? "Bloqueo" : timeBlockLabel(event.type)}</p>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#0f2a44]"><I name="close" className="h-6 w-6" /></button>
      </div>
      <div className="rounded-xl bg-slate-50 p-4" style={{ borderLeft: `5px solid ${event.color.solid}` }}>
        <p className="text-[15px] tabular-nums text-slate-600">{hm(event.startAt)} – {hm(event.endAt)} ({duration(event.startAt, event.endAt)})</p>
        <p className="mt-1 text-[26px] font-extrabold leading-tight tracking-tight text-[#0f2a44]">{plate || event.title}</p>
        {a?.clientName && <p className="mt-1 text-[16px] text-[#0f2a44]">{a.clientName}</p>}
        {a?.workType && <p className="text-[15px] text-slate-600">{a.workType}</p>}
      </div>
      <div className="mt-2">
        {plate && row("car", "Matrícula", plate)}
        {a?.clientName && row("user", "Cliente", a.clientName)}
        {a?.clientPhone && row("phone", "Teléfono", <a href={`tel:${a.clientPhone}`} className="underline underline-offset-2">{a.clientPhone}</a>)}
        {a?.workType && row("wrench", "Trabajo", a.workType)}
        {!isAppt && event.note && row("note", "Nota", event.note)}
        {row("user", isAppt ? "Técnico" : "Persona", <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ backgroundColor: event.color.solid }} />{event.techName}</span>)}
        {row("clock", "Duración", <>{duration(event.startAt, event.endAt)}<span className="block text-[13px] font-normal text-slate-500">De {hm(event.startAt)} a {hm(event.endAt)}</span></>)}
        {row("calendar", "Fecha", <span className="capitalize">{date}</span>)}
      </div>
      <div className="mt-5 space-y-2">
        {isAppt && event.sourceId && (
          <>
            <Link href={`/citas/${event.sourceId}?volver=/calendario`} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0f2a44] text-[16px] font-bold text-white transition hover:bg-[#163a5c] active:scale-[0.98]">
              <I name="pencil" className="h-5 w-5" />Editar cita
            </Link>
            <Link href={`/citas/${event.sourceId}?volver=/calendario`} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white text-[16px] font-bold text-[#0f2a44] transition hover:bg-slate-50 active:scale-[0.98]">
              <I name="calendar" className="h-5 w-5" />Reprogramar
            </Link>
            <Link href={`/citas/nueva?${dup.toString()}`} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white text-[16px] font-bold text-[#0f2a44] transition hover:bg-slate-50 active:scale-[0.98]">
              <I name="copy" className="h-5 w-5" />Duplicar
            </Link>
            {onDelete && (
              <button type="button" onClick={onDelete} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50/40 text-[16px] font-bold text-red-600 transition hover:bg-red-50 active:scale-[0.98]">
                <I name="trash" className="h-5 w-5" />Cancelar cita
              </button>
            )}
          </>
        )}
        {!isAppt && onRemoveBlock && (
          <button type="button" onClick={onRemoveBlock} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-red-200 text-[16px] font-bold text-red-600 hover:bg-red-50">
            <I name="trash" className="h-5 w-5" />Quitar bloqueo
          </button>
        )}
      </div>
    </div>
  );
}

/** Tarjeta que sale al pasar el ratón por una cita. */
export function HoverInfo({ event, x, y }: { event: PanelEvent; x: number; y: number }) {
  const a = event.appointment;
  const left = Math.min(x + 12, (typeof window !== "undefined" ? window.innerWidth : 1600) - 300);
  const top = Math.min(y, (typeof window !== "undefined" ? window.innerHeight : 900) - 210);
  return (
    <div className="ds-fade pointer-events-none fixed z-[60] w-72 rounded-xl border border-slate-200 bg-white p-4 shadow-xl" style={{ left, top }}>
      <div className="flex items-center gap-2">
        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: event.color.solid }} />
        <span className="text-[13px] font-semibold text-slate-500">{event.techName} · {hm(event.startAt)} – {hm(event.endAt)}</span>
      </div>
      <p className="mt-1.5 text-[18px] font-extrabold leading-tight text-[#0f2a44]">{a?.vehiclePlate || event.title}</p>
      {a?.clientName && <p className="text-[15px] text-[#0f2a44]">{a.clientName}</p>}
      {a?.workType && <p className="text-[14px] text-slate-600">{a.workType}</p>}
      {a?.clientPhone && <p className="mt-1 text-[14px] text-slate-500">{a.clientPhone}</p>}
      <p className="mt-2 text-[12px] text-slate-400">Pulsa para ver la ficha</p>
    </div>
  );
}
