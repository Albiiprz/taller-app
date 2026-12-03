'use client';

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertBar, Button, Empty, Field, I, inputCls, PageHeader, SectionHeader, Segmented, Sheet, Shell, Toast } from "../components/ds";
import { useSession } from "../components/useSession";
import { ABSENCE_KINDS, timeBlockFormLabel, timeBlockLabel, type AbsenceKind, type TimeBlockKind } from "../core/labels";
import { useUndoAction } from "../components/useUndoAction";
import VoiceAppointment from "../components/VoiceAppointment";
import { EventPanel, HoverInfo, MiniMonth, PeopleFilter, RangeSummary } from "./desktop";
import { getReminderTargetMonday, markReminderDone } from "../core/weeklyScheduleReminder";
import {
  cancelAppointment,
  applyMaluScheduleRotation,
  getCurrentWeekPattern,
  flipWeekPattern,
  createTechnicianScheduleRule,
  createTechnicianTimeBlock,
  deleteTechnicianScheduleRule,
  deleteTechnicianTimeBlock,
  getCalendarSummary,
  listUsers,
  listTechnicianScheduleRules,
  type ScheduleRule,
  type CalendarSummaryItem,
} from "../core/ordersApi";

type CalendarPane = "summary" | "blocks" | "schedule";
type SummaryView = "day" | "week" | "month";
type BlockType = TimeBlockKind;

type EmployeeColor = { soft: string; solid: string; text: string };
type UiSummaryEvent = CalendarSummaryItem["blocks"][number] & {
  technicianId: string;
  techName: string;
  color: EmployeeColor;
  dateKey: string;
  title: string;
  timeLabel: string;
};

const PREFERRED_TECH_ORDER = ["sin asignar", "tecnico", "alberto", "daniel", "miguel", "victor", "josete"];

function normalizeName(v: string) {
  return v
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

const EMPLOYEE_COLORS = [
  { soft: "#eff6ff", solid: "#2563eb", text: "#1e3a8a" },
  { soft: "#ecfdf5", solid: "#059669", text: "#065f46" },
  { soft: "#fff7ed", solid: "#ea580c", text: "#9a3412" },
  { soft: "#faf5ff", solid: "#9333ea", text: "#6b21a8" },
  { soft: "#fdf2f8", solid: "#db2777", text: "#9d174d" },
  { soft: "#f0fdf4", solid: "#16a34a", text: "#166534" },
  { soft: "#fefce8", solid: "#ca8a04", text: "#854d0e" },
  { soft: "#ecfeff", solid: "#0891b2", text: "#155e75" },
];

const TERMINADO = ["LISTO_ENTREGA", "ENTREGADO", "FACTURADO", "CERRADO"];
const DAY_STEP_MINUTES = 10;
const WEEK_HOUR_PX = 64; // alto de una hora en la vista Semana
const DAY_ROW_HEIGHT = 18;
const DAY_START_MINUTES = 7 * 60;
const DAY_END_MINUTES = 19 * 60;
const VISIBLE_DAY_MINUTES = DAY_END_MINUTES - DAY_START_MINUTES;
const DAY_ROWS = VISIBLE_DAY_MINUTES / DAY_STEP_MINUTES;
const DAY_GRID_HEIGHT = DAY_ROWS * DAY_ROW_HEIGHT;

function todayYmd() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function plusDaysYmd(days: number, base = new Date()) {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function shiftYmd(ymd: string, days: number) {
  const base = new Date(`${ymd}T12:00:00`);
  return plusDaysYmd(days, base);
}

function startOfMonthYmd(ymd: string) {
  const base = new Date(`${ymd}T12:00:00`);
  base.setDate(1);
  const local = new Date(base.getTime() - base.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function endOfMonthYmd(ymd: string) {
  const base = new Date(`${ymd}T12:00:00`);
  base.setMonth(base.getMonth() + 1, 0);
  const local = new Date(base.getTime() - base.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function shiftMonthYmd(ymd: string, months: number) {
  const base = new Date(`${ymd}T12:00:00`);
  base.setMonth(base.getMonth() + months, 1);
  const local = new Date(base.getTime() - base.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function toIsoStart(ymd: string) {
  return `${ymd}T00:00:00.000Z`;
}

function toIsoEnd(ymd: string) {
  return `${ymd}T23:59:59.000Z`;
}

function formatDayTitle(ymd: string) {
  const date = new Date(`${ymd}T12:00:00`);
  return new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(date);
}

function formatMonthTitle(ymd: string) {
  const date = new Date(`${ymd}T12:00:00`);
  return new Intl.DateTimeFormat("es-ES", {
    month: "long",
    year: "numeric",
  }).format(date);
}

function formatShortDayTitle(ymd: string) {
  const date = new Date(`${ymd}T12:00:00`);
  return new Intl.DateTimeFormat("es-ES", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  }).format(date);
}

function startOfWeekYmd(ymd: string) {
  const base = new Date(`${ymd}T12:00:00`);
  const diff = (base.getDay() + 6) % 7;
  base.setDate(base.getDate() - diff);
  const local = new Date(base.getTime() - base.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function endOfWeekYmd(ymd: string) {
  return shiftYmd(startOfWeekYmd(ymd), 6);
}

function dateKeyFromIso(iso: string) {
  const d = new Date(iso);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function formatSummaryTitle(view: SummaryView, selectedDay: string, selectedMonth: string) {
  if (view === "day") return formatDayTitle(selectedDay);
  if (view === "week") return `${formatShortDayTitle(startOfWeekYmd(selectedDay))} - ${formatShortDayTitle(endOfWeekYmd(selectedDay))}`;
  return formatMonthTitle(selectedMonth);
}

function minutesSinceStartOfDay(iso: string) {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
}

function formatTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

function getEmployeeColor(index: number) {
  return EMPLOYEE_COLORS[index % EMPLOYEE_COLORS.length];
}

function getBlockTypeLabel(type: BlockType) {
  return type === "INTERNAL" ? "Bloqueo" : timeBlockLabel(type);
}

function getBlockTypeBadgeClass(type: BlockType) {
  if (type === "VACATION") return "bg-red-50 text-red-700";
  if (type === "MEDICAL") return "bg-sky-50 text-sky-700";
  if (type === "SICK_LEAVE") return "bg-rose-50 text-rose-700";
  if (type === "TRAINING") return "bg-indigo-50 text-indigo-700";
  if (type === "INTERNAL") return "bg-amber-50 text-amber-700";
  return "bg-slate-100 text-[#0f2a44]";
}

// Bloque claro con barra de color a la izquierda (color de la persona).
// Citas: fondo suave de la persona · Vacaciones: rojo muy suave · Bloqueos internos: rayado gris.
function getBlockSurfaceStyle(
  type: BlockType,
  color: { soft: string; solid: string; text: string },
) {
  const base = {
    borderLeft: `4px solid ${color.solid}`,
    boxShadow: "inset 0 0 0 1px rgba(15,42,68,0.06)",
    color: "#0f2a44",
  };
  if (type === "VACATION") return { ...base, backgroundColor: "#fef2f2" };
  if (type === "MEDICAL") return { ...base, backgroundColor: "#f0f9ff" };
  if (type === "SICK_LEAVE") return { ...base, backgroundColor: "#fff1f2" };
  if (type === "TRAINING") return { ...base, backgroundColor: "#eef2ff" };
  if (type === "INTERNAL") {
    return {
      ...base,
      backgroundColor: "#f8fafc",
      backgroundImage: "repeating-linear-gradient(135deg, #f1f5f9, #f1f5f9 8px, #ffffff 8px, #ffffff 16px)",
    };
  }
  return { ...base, backgroundColor: color.soft };
}

function capFirst(s: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

const PANE_TABS: Array<{ key: CalendarPane; label: string }> = [
  { key: "summary", label: "Agenda" },
  { key: "blocks", label: "Bloqueos" },
  { key: "schedule", label: "Horarios" },
];

const VIEW_OPTIONS: Array<{ value: SummaryView; label: string }> = [
  { value: "day", label: "Día" },
  { value: "week", label: "Semana" },
  { value: "month", label: "Mes" },
];

const WEEKDAYS_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

const NAV_BTN = "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-[#0f2a44] hover:bg-slate-50";
const PRIMARY_LINK = "inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0f2a44] px-5 text-[18px] font-bold text-white hover:bg-[#163a5c]";
// El botón de dictar trae su propio color oscuro: aquí lo dejamos como botón secundario.
const VOICE_BTN = "h-12 justify-center rounded-xl! border border-slate-400 bg-white! px-4! text-[17px]! font-bold! text-[#0f2a44]! shadow-none! hover:bg-slate-50!";

const IGNORED_NOTES = ["importado de google", "google import", "imported from google"];

function getBlockTitle(block: CalendarSummaryItem["blocks"][number]) {
  // Always prefer real appointment data
  if (block.appointment?.vehiclePlate && block.appointment?.clientName) {
    return `${block.appointment.vehiclePlate} · ${block.appointment.clientName}`;
  }
  if (block.appointment?.clientName && block.appointment?.workType) {
    return `${block.appointment.clientName} · ${block.appointment.workType}`;
  }
  if (block.appointment?.clientName) return block.appointment.clientName;
  if (block.appointment?.workType) return block.appointment.workType;
  if (block.appointment?.workOrderTitle) return block.appointment.workOrderTitle;
  if (block.type === "APPOINTMENT" && block.sourceId) return `Cita #${block.sourceId}`;
  // For non-appointment blocks, show note only if not a Google import placeholder
  const note = block.note?.trim() ?? "";
  if (note && !IGNORED_NOTES.includes(note.toLowerCase())) return note;
  return getBlockTypeLabel(block.type);
}

export default function CalendarioPage() {
  const { hasRole } = useSession();
  const canView = hasRole("Administración") || hasRole("Oficina") || hasRole("Jefe de Taller");
  const canEdit = hasRole("Administración");
  const canCancelAppointments = hasRole("Administración") || hasRole("Oficina");

  const [selectedDay, setSelectedDay] = useState(todayYmd());
  const [selectedMonth, setSelectedMonth] = useState(startOfMonthYmd(todayYmd()));
  const [todo, setItems] = useState<CalendarSummaryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [pane, setPane] = useState<CalendarPane>("summary");
  const [summaryView, setSummaryView] = useState<SummaryView>("week");
  const router = useRouter();
  const [activeEvent, setActiveEvent] = useState<UiSummaryEvent | null>(null);
  // Ordenador: filtro de técnicos, tarjeta al pasar el ratón, ficha lateral y calendario pequeño.
  const [hiddenPeople, setHiddenPeople] = useState<Set<string>>(new Set());
  const [hover, setHover] = useState<{ event: UiSummaryEvent; x: number; y: number } | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);
  const [miniMonth, setMiniMonth] = useState(startOfMonthYmd(todayYmd()));
  const lastPanelEvent = useRef<UiSummaryEvent | null>(null);
  if (activeEvent) lastPanelEvent.current = activeEvent;
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setIsDesktop(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  // En el móvil, lo ya terminado o entregado no sale; en el ordenador sí.
  const items = useMemo(
    () => (isDesktop ? todo : todo.map((tech) => ({ ...tech, blocks: tech.blocks.filter((b) => !TERMINADO.includes(b.appointment?.workOrderStatus ?? "")) }))),
    [todo, isDesktop],
  );
  useEffect(() => { setMiniMonth(startOfMonthYmd(selectedDay)); }, [selectedDay]);
  // Si cambia lo que se ve, la tarjeta del ratón no se queda colgada.
  useEffect(() => { setHover(null); }, [summaryView, selectedDay, selectedMonth, hiddenPeople, pane]);

  const [blockTech, setBlockTech] = useState("");
  const [blockType, setBlockType] = useState<AbsenceKind>("VACATION");
  const [blockStart, setBlockStart] = useState("");
  const [blockEnd, setBlockEnd] = useState("");
  const [blockNote, setBlockNote] = useState("");
  const [savingBlock, setSavingBlock] = useState(false);
  const [techOptions, setTechOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [rules, setRules] = useState<ScheduleRule[]>([]);
  const [ruleDay, setRuleDay] = useState(1);
  const [ruleStart, setRuleStart] = useState("08:00");
  const [ruleEnd, setRuleEnd] = useState("14:00");
  const [weekStart, setWeekStart] = useState("08:00");
  const [weekEnd, setWeekEnd] = useState("17:00");
  const [replaceWeekRules, setReplaceWeekRules] = useState(true);
  const [savingWeekRules, setSavingWeekRules] = useState(false);
  const [applyingRotation, setApplyingRotation] = useState(false);
  const [currentWeek, setCurrentWeek] = useState<{ week: 'A' | 'B'; isoWeek: number } | null>(null);
  const { pending, scheduleAction, undoAction } = useUndoAction();
  const [nowTs, setNowTs] = useState(Date.now());
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [cancelModal, setCancelModal] = useState<{ apptId: string } | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  function showToast(type: "success" | "error", message: string) {
    setToast({ type, message });
    setError("");
    setOkMsg("");
    setTimeout(() => setToast(null), 3500);
  }

  const dayLabel = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

  function getSummaryRange() {
    if (summaryView === "week") {
      return {
        from: toIsoStart(startOfWeekYmd(selectedDay)),
        to: toIsoEnd(endOfWeekYmd(selectedDay)),
      };
    }

    if (summaryView === "month") {
      return {
        from: toIsoStart(startOfMonthYmd(selectedMonth)),
        to: toIsoEnd(endOfMonthYmd(selectedMonth)),
      };
    }

    return {
      from: toIsoStart(selectedDay),
      to: toIsoEnd(selectedDay),
    };
  }

  function moveSummaryView(direction: -1 | 1) {
    if (summaryView === "month") {
      setSelectedMonth((current) => shiftMonthYmd(current, direction));
      return;
    }

    setSelectedDay((current) => shiftYmd(current, summaryView === "week" ? direction * 7 : direction));
  }

  function changeSummaryView(next: SummaryView) {
    setSummaryView(next);
    if (next === "month") {
      setSelectedMonth(startOfMonthYmd(selectedDay));
    }
  }

  async function load() {
    if (!canView) return;
    setLoading(true);
    setError("");
    try {
      const summaryRange = getSummaryRange();
      const monthFrom = toIsoStart(startOfMonthYmd(selectedMonth));
      const monthTo = toIsoEnd(endOfMonthYmd(selectedMonth));
      const from = pane === "summary" ? summaryRange.from : monthFrom;
      const to = pane === "summary" ? summaryRange.to : monthTo;
      const data = await getCalendarSummary({ from, to });
      setItems(data);
      if (!blockTech && data[0]) setBlockTech(data[0].technicianId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar calendario");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [selectedDay, selectedMonth, pane, summaryView, canView]);

  useEffect(() => {
    async function loadUsersForCalendar() {
      if (!canEdit) return;
      try {
        const users = await listUsers();
        const options = users.filter((u) => u.isActive).map((u) => ({ id: u.id, name: u.name }));
        setTechOptions(options);
        if (!blockTech && options[0]) setBlockTech(options[0].id);
      } catch (e) {
        setTechOptions([]);
        setError(e instanceof Error ? e.message : "No se pudieron cargar usuarios");
      }
    }
    void loadUsersForCalendar();
  }, [canEdit, blockTech]);

  useEffect(() => {
    async function loadRules() {
      if (!canEdit || !blockTech) return;
      try {
        const data = await listTechnicianScheduleRules({ technicianId: blockTech });
        setRules(data);
      } catch {
        setRules([]);
      }
    }
    void loadRules();
  }, [blockTech, canEdit]);

  useEffect(() => {
    if (pending.length === 0) return;
    const t = window.setInterval(() => setNowTs(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [pending.length]);

  useEffect(() => {
    getCurrentWeekPattern().then(setCurrentWeek).catch(() => null);
  }, []);

  async function createBlock() {
    if (!canEdit) {
      setError("No tienes permiso para crear bloqueos");
      return;
    }
    if (!blockTech) {
      setError("Selecciona un usuario");
      return;
    }
    if (!blockStart || !blockEnd) {
      setError("Indica inicio y fin");
      return;
    }
    const start = new Date(blockStart);
    const end = new Date(blockEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      setError("Formato de fecha inválido");
      return;
    }
    if (end <= start) {
      setError("La hora fin debe ser mayor que la hora inicio");
      return;
    }
    setSavingBlock(true);
    try {
      await createTechnicianTimeBlock({
        technicianId: blockTech,
        type: blockType,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        note: blockNote || undefined,
      });
      showToast("success", "Bloque guardado.");
      setBlockNote("");
      await load();
    } catch (e) {
      showToast("error", e instanceof Error ? e.message : "No se pudo guardar el bloqueo");
    } finally {
      setSavingBlock(false);
    }
  }

  async function createRule() {
    if (!canEdit || !blockTech || !ruleStart || !ruleEnd) return;
    try {
      await createTechnicianScheduleRule({
        technicianId: blockTech,
        dayOfWeek: ruleDay,
        startTime: ruleStart,
        endTime: ruleEnd,
      });
      showToast("success", "Horario guardado.");
      const data = await listTechnicianScheduleRules({ technicianId: blockTech });
      setRules(data);
    } catch (e) {
      showToast("error", e instanceof Error ? e.message : "No se pudo guardar el horario");
    }
  }

  async function applyWeekTemplate() {
    if (!canEdit || !blockTech || !weekStart || !weekEnd) return;
    if (weekStart >= weekEnd) {
      setError("La hora de inicio debe ser menor que la de fin");
      return;
    }
    setSavingWeekRules(true);
    try {
      if (replaceWeekRules) {
        const existing = await listTechnicianScheduleRules({ technicianId: blockTech });
        const toDelete = existing.filter((r) => r.dayOfWeek >= 1 && r.dayOfWeek <= 5);
        for (const rule of toDelete) {
          await deleteTechnicianScheduleRule({ technicianId: blockTech, ruleId: rule.id });
        }
      }

      for (const day of [1, 2, 3, 4, 5]) {
        await createTechnicianScheduleRule({
          technicianId: blockTech,
          dayOfWeek: day,
          startTime: weekStart,
          endTime: weekEnd,
        });
      }

      const targetMonday = getReminderTargetMonday(new Date());
      void markReminderDone(targetMonday);
      showToast("success", `Horario L-V aplicado (${weekStart} - ${weekEnd})`);
      const data = await listTechnicianScheduleRules({ technicianId: blockTech });
      setRules(data);
    } catch (e) {
      showToast("error", e instanceof Error ? e.message : "No se pudo aplicar horario semanal");
    } finally {
      setSavingWeekRules(false);
    }
  }

  async function applyMaluRotation() {
    if (!canEdit) return;
    setApplyingRotation(true);
    try {
      await applyMaluScheduleRotation();
      showToast("success", "Horarios alternos (Semana A/B) cargados.");
      if (blockTech) {
        const data = await listTechnicianScheduleRules({ technicianId: blockTech });
        setRules(data);
      }
      await load();
    } catch (e) {
      showToast("error", e instanceof Error ? e.message : "No se pudieron cargar los horarios alternos");
    } finally {
      setApplyingRotation(false);
    }
  }

  async function removeRule(ruleId: string) {
    if (!canEdit || !blockTech) return;
    try {
      await deleteTechnicianScheduleRule({ technicianId: blockTech, ruleId });
      showToast("success", "Tramo eliminado.");
      const data = await listTechnicianScheduleRules({ technicianId: blockTech });
      setRules(data);
    } catch (e) {
      showToast("error", e instanceof Error ? e.message : "No se pudo eliminar el tramo");
    }
  }

  async function removeBlock(technicianId: string, blockId: string) {
    if (!canEdit) return;
    try {
      await deleteTechnicianTimeBlock({ technicianId, blockId });
      showToast("success", "Bloque eliminado.");
      await load();
    } catch (e) {
      showToast("error", e instanceof Error ? e.message : "No se pudo eliminar el bloqueo");
    }
  }

  function cancelAppt(apptId: string) {
    if (!canCancelAppointments) return;
    setCancelReason("Cliente cancela");
    setCancelModal({ apptId });
  }

  function confirmCancel() {
    if (!cancelModal) return;
    const { apptId } = cancelModal;
    const reason = cancelReason.trim() || "Cliente cancela";
    setCancelModal(null);
    scheduleAction({
      label: `Cancelar cita #${apptId}`,
      delayMs: 10_000,
      run: async () => {
        try {
          await cancelAppointment({ id: apptId, reason });
          showToast("success", "Cita cancelada.");
          await load();
        } catch (e) {
          showToast("error", e instanceof Error ? e.message : "No se pudo cancelar la cita");
        }
      },
    });
    showToast("success", "Cancelación programada — puedes deshacer en 10 s.");
  }

  const totals = useMemo(() => {
    const blocks = items.flatMap((tech) => tech.blocks);
    return {
      appointments: blocks.filter((b) => b.type === "APPOINTMENT").length,
      vacations: blocks.filter((b) => b.type === "VACATION").length,
      internal: blocks.filter((b) => b.type !== "APPOINTMENT" && b.type !== "VACATION").length,
    };
  }, [items]);

  const orderedItems = useMemo(() => {
    return [...items].sort((a, b) => {
      const aName = normalizeName(a.name);
      const bName = normalizeName(b.name);
      const aRank = PREFERRED_TECH_ORDER.findIndex((name) => aName.includes(name));
      const bRank = PREFERRED_TECH_ORDER.findIndex((name) => bName.includes(name));
      if (aRank !== -1 || bRank !== -1) {
        if (aRank === -1) return 1;
        if (bRank === -1) return -1;
        if (aRank !== bRank) return aRank - bRank;
      }
      return aName.localeCompare(bName, "es");
    });
  }, [items]);

  const dayGrid = useMemo(() => {
    return Array.from({ length: DAY_ROWS }, (_, index) => {
      const minutes = DAY_START_MINUTES + index * DAY_STEP_MINUTES;
      const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
      const mm = String(minutes % 60).padStart(2, "0");
      return {
        index,
        label: `${hh}:${mm}`,
        isHour: minutes % 60 === 0,
      };
    });
  }, []);

  const people = useMemo(() => orderedItems
    .map((tech, index) => ({
      id: tech.technicianId,
      name: tech.name,
      color: getEmployeeColor(index).solid,
      count: tech.blocks.filter((b) => b.isActive && b.type === "APPOINTMENT").length,
      any: tech.blocks.some((b) => b.isActive),
    }))
    .filter((p) => p.any), [orderedItems]);
  const rangeSummary = useMemo(() => {
    const blocks = items.flatMap((t) => t.blocks).filter((b) => b.isActive);
    const internal = blocks.filter((b) => b.type === "INTERNAL");
    const cursoAntiguo = internal.filter((b) => /curso|formaci/i.test(b.note || "")).length;
    return [
      { icon: "calendar" as const, value: blocks.filter((b) => b.type === "APPOINTMENT").length, label: "citas" },
      { icon: "umbrella" as const, value: blocks.filter((b) => b.type === "VACATION").length, label: "vacaciones" },
      { icon: "medical" as const, value: blocks.filter((b) => b.type === "MEDICAL" || b.type === "SICK_LEAVE").length, label: "médico / baja" },
      { icon: "cap" as const, value: blocks.filter((b) => b.type === "TRAINING").length + cursoAntiguo, label: "formación / curso" },
      { icon: "layers" as const, value: internal.length - cursoAntiguo, label: "bloqueos" },
    ];
  }, [items]);

  const summaryRows = useMemo(() => {
    return orderedItems.map((tech, index) => {
      const color = getEmployeeColor(index);
      const blocks = tech.blocks
        .filter((block) => block.isActive)
        .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
        .map((block) => {
          const startMinutes = minutesSinceStartOfDay(block.startAt);
          const endMinutes = minutesSinceStartOfDay(block.endAt);
          const clampedStart = Math.max(DAY_START_MINUTES, startMinutes);
          const clampedEnd = Math.min(DAY_END_MINUTES, Math.max(startMinutes + 10, endMinutes));
          if (clampedEnd <= DAY_START_MINUTES || clampedStart >= DAY_END_MINUTES) {
            return null;
          }
          const safeEndMinutes = Math.max(clampedStart + 10, clampedEnd);
          const top = ((clampedStart - DAY_START_MINUTES) / DAY_STEP_MINUTES) * DAY_ROW_HEIGHT;
          const height = Math.max(DAY_ROW_HEIGHT, ((safeEndMinutes - clampedStart) / DAY_STEP_MINUTES) * DAY_ROW_HEIGHT);
          return {
            ...block,
            top,
            height,
            timeLabel: `${formatTime(block.startAt)} - ${formatTime(block.endAt)}`,
          };
        })
        .filter((block): block is NonNullable<typeof block> => block !== null);
      return { ...tech, color, blocks };
    }).filter((tech) => !hiddenPeople.has(tech.technicianId));
  }, [orderedItems, hiddenPeople]);

  // Huecos de media hora pulsables para crear una cita (no en el pasado).
  const HALF_HOURS = Array.from({ length: (DAY_END_MINUTES - DAY_START_MINUTES) / 30 }, (_, i) => DAY_START_MINUTES + i * 30);
  const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const isPastSlot = (ymd: string, m: number) => new Date(`${ymd}T${hhmm(m)}:00`).getTime() < Date.now();
  function renderNewSlots(ymd: string, hourPx: number, technicianId?: string, skip?: (m: number) => boolean) {
    return HALF_HOURS.filter((m) => !isPastSlot(ymd, m) && !(skip && skip(m))).map((m) => (
      <button key={`${ymd}-${technicianId ?? "x"}-${m}`} type="button" aria-label={`Nueva cita el ${ymd} a las ${hhmm(m)}`}
        onClick={() => router.push(`/citas/nueva?fecha=${ymd}&hora=${hhmm(m)}${technicianId ? `&tecnico=${technicianId}` : ""}`)}
        className="absolute inset-x-0 flex items-start justify-end px-1.5 pt-0.5 text-[12px] font-bold text-transparent transition-colors hover:bg-sky-50 hover:text-sky-700"
        style={{ top: `${((m - DAY_START_MINUTES) / 60) * hourPx}px`, height: `${hourPx / 2}px` }}>
        + {hhmm(m)}
      </button>
    ));
  }

  // Horas que cada persona NO trabaja el día elegido (franjas grises en la vista Día).
  function offHours(tech: CalendarSummaryItem) {
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const work = (tech.workHours ?? [])
      .filter((h) => h.date === selectedDay)
      .map((h) => [Math.max(DAY_START_MINUTES, toMin(h.start)), Math.min(DAY_END_MINUTES, toMin(h.end))] as const)
      .filter(([a, b]) => b > a)
      .sort((x, y) => x[0] - y[0]);
    const gaps: Array<[number, number]> = [];
    let cursor = DAY_START_MINUTES;
    for (const [a, b] of work) {
      if (a > cursor) gaps.push([cursor, a]);
      cursor = Math.max(cursor, b);
    }
    if (cursor < DAY_END_MINUTES) gaps.push([cursor, DAY_END_MINUTES]);
    const hm = (m: number) => (m % 60 === 0 ? String(m / 60) : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`);
    const label = work.length === 0 ? "No trabaja" : `${work.map(([a, b]) => `${hm(a)}–${hm(b)}`).join(" y ")} h`;
    return {
      label,
      bands: gaps.map(([a, b]) => ({ top: ((a - DAY_START_MINUTES) / DAY_STEP_MINUTES) * DAY_ROW_HEIGHT, height: ((b - a) / DAY_STEP_MINUTES) * DAY_ROW_HEIGHT })),
    };
  }

  const summaryEvents = useMemo<UiSummaryEvent[]>(() => {
    return orderedItems.flatMap((tech, index) => {
      if (hiddenPeople.has(tech.technicianId)) return [];
      const color = getEmployeeColor(index);
      return tech.blocks
        .filter((block) => block.isActive)
        .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
        .flatMap((block) => {
          const start = new Date(block.startAt);
          const end = new Date(block.endAt);
          const cursor = new Date(start);
          cursor.setHours(12, 0, 0, 0);
          const final = new Date(end);
          final.setHours(12, 0, 0, 0);
          const events: Array<typeof block & {
            techName: string;
            color: ReturnType<typeof getEmployeeColor>;
            dateKey: string;
            title: string;
            timeLabel: string;
          }> = [];

          while (cursor <= final) {
            const dateKey = new Date(cursor.getTime() - cursor.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
            events.push({
              ...block,
              technicianId: tech.technicianId,
              techName: tech.name,
              color,
              dateKey,
              title: getBlockTitle(block),
              timeLabel: `${formatTime(block.startAt)} - ${formatTime(block.endAt)}`,
            });
            cursor.setDate(cursor.getDate() + 1);
          }

          return events;
        });
    });
  }, [orderedItems, hiddenPeople]);

  const weekGrid = useMemo(() => {
    const start = startOfWeekYmd(selectedDay);
    return Array.from({ length: 7 }, (_, index) => {
      const ymd = shiftYmd(start, index);
      return {
        ymd,
        label: formatShortDayTitle(ymd),
        isToday: ymd === todayYmd(),
        events: summaryEvents.filter((event) => event.dateKey === ymd),
      };
    });
  }, [selectedDay, summaryEvents]);

  const weekHours = useMemo(() => {
    return Array.from({ length: DAY_END_MINUTES - DAY_START_MINUTES }, (_, offset) => {
      if (offset % 60 !== 0) return null;
      const total = DAY_START_MINUTES + offset;
      const hh = String(Math.floor(total / 60)).padStart(2, "0");
      return `${hh}:00`;
    }).filter((x): x is string => x !== null);
  }, []);

  // Vista Semana: cada cita con la altura de lo que dura; las que coinciden, en columnas
  // estrechas una al lado de otra; vacaciones y cursos largos, arriba en «todo el día».
  const weekLayout = useMemo(() => {
    return weekGrid.map((day) => {
      const allDay: UiSummaryEvent[] = [];
      const timed: Array<{ event: UiSummaryEvent; from: number; to: number; lane: number; lanes: number }> = [];
      for (const event of day.events) {
        const from = dateKeyFromIso(event.startAt) === day.ymd ? minutesSinceStartOfDay(event.startAt) : DAY_START_MINUTES;
        const to = dateKeyFromIso(event.endAt) === day.ymd ? minutesSinceStartOfDay(event.endAt) : DAY_END_MINUTES;
        if (event.type !== "APPOINTMENT" && to - from >= 6 * 60) { allDay.push(event); continue; }
        const a = Math.max(DAY_START_MINUTES, from);
        const b = Math.min(DAY_END_MINUTES, Math.max(to, from + 15));
        if (b <= DAY_START_MINUTES || a >= DAY_END_MINUTES) continue;
        timed.push({ event, from: a, to: b, lane: 0, lanes: 1 });
      }
      timed.sort((x, y) => x.from - y.from || y.to - x.to);
      // Grupos de citas que se solapan: dentro de cada grupo, cada una en su carril.
      let group: typeof timed = [];
      let groupEnd = -1;
      const closeGroup = () => { const n = Math.max(1, ...group.map((g) => g.lane + 1)); group.forEach((g) => { g.lanes = n; }); group = []; };
      for (const item of timed) {
        if (item.from >= groupEnd && group.length) closeGroup();
        const used = new Set(group.filter((g) => g.to > item.from).map((g) => g.lane));
        let lane = 0; while (used.has(lane)) lane += 1;
        item.lane = lane;
        group.push(item);
        groupEnd = Math.max(groupEnd, item.to);
      }
      if (group.length) closeGroup();
      // Como mucho 3 citas una al lado de otra; el resto se resume en «+N» (abre el día).
      const MAX_LANES = 5;
      const shown = timed.filter((t) => t.lanes <= MAX_LANES || t.lane < MAX_LANES - 1).map((t) => ({ ...t, lanes: Math.min(t.lanes, MAX_LANES) }));
      const hidden = timed.filter((t) => t.lanes > MAX_LANES && t.lane >= MAX_LANES - 1);
      const more: Array<{ from: number; count: number }> = [];
      for (const h of hidden.sort((x, y) => x.from - y.from)) {
        const last = more[more.length - 1];
        if (last && h.from - last.from < 60) last.count += 1; else more.push({ from: h.from, count: 1 });
      }
      const dow = new Date(`${day.ymd}T12:00:00`).getDay();
      const weekend = dow === 0 || dow === 6;
      return { ...day, allDay, timed: shown, more, weekend, citas: day.events.filter((e) => e.type === "APPOINTMENT").length };
    });
  }, [weekGrid]);
  // Sábado y domingo solo salen si tienen algo.
  const weekDays = weekLayout.filter((d) => !d.weekend || d.events.length > 0);

  const summaryMonthGrid = useMemo(() => {
    const monthStart = new Date(`${startOfMonthYmd(selectedMonth)}T12:00:00`);
    const monthEnd = new Date(`${endOfMonthYmd(selectedMonth)}T12:00:00`);
    const firstWeekday = (monthStart.getDay() + 6) % 7;
    const gridStart = new Date(monthStart);
    gridStart.setDate(monthStart.getDate() - firstWeekday);

    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(gridStart);
      date.setDate(gridStart.getDate() + index);
      const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
      const ymd = local.toISOString().slice(0, 10);
      return {
        ymd,
        day: date.getDate(),
        inMonth: date >= monthStart && date <= monthEnd,
        isToday: ymd === todayYmd(),
        events: summaryEvents.filter((event) => event.dateKey === ymd),
      };
    });
  }, [selectedMonth, summaryEvents]);

  const monthGrid = useMemo(() => {
    const monthStart = new Date(`${startOfMonthYmd(selectedMonth)}T12:00:00`);
    const monthEnd = new Date(`${endOfMonthYmd(selectedMonth)}T12:00:00`);
    const firstWeekday = (monthStart.getDay() + 6) % 7;
    const gridStart = new Date(monthStart);
    gridStart.setDate(monthStart.getDate() - firstWeekday);

    const blocksByDay = new Map<string, Array<{
      id: string;
      techName: string;
      technicianId: string;
      note?: string;
      type: AbsenceKind;
      timeLabel: string;
      color: ReturnType<typeof getEmployeeColor>;
    }>>();

    orderedItems.forEach((tech, index) => {
      const color = getEmployeeColor(index);
      tech.blocks
        .filter((block) => block.isActive && block.type !== "APPOINTMENT")
        .forEach((block) => {
          const monthBlock = block as typeof block & { type: AbsenceKind };
          const start = new Date(monthBlock.startAt);
          const end = new Date(monthBlock.endAt);
          const cursor = new Date(start);
          cursor.setHours(12, 0, 0, 0);
          const final = new Date(end);
          final.setHours(12, 0, 0, 0);

          while (cursor <= final) {
            const key = new Date(cursor.getTime() - cursor.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
            if (key >= startOfMonthYmd(selectedMonth) && key <= endOfMonthYmd(selectedMonth)) {
              const list = blocksByDay.get(key) ?? [];
              list.push({
                id: monthBlock.id,
                techName: tech.name,
                technicianId: tech.technicianId,
                note: monthBlock.note || undefined,
                type: monthBlock.type,
                timeLabel: `${formatTime(monthBlock.startAt)} - ${formatTime(monthBlock.endAt)}`,
                color,
              });
              blocksByDay.set(key, list);
            }
            cursor.setDate(cursor.getDate() + 1);
          }
        });
    });

    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(gridStart);
      date.setDate(gridStart.getDate() + index);
      const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
      const ymd = local.toISOString().slice(0, 10);
      return {
        ymd,
        day: date.getDate(),
        inMonth: date >= monthStart && date <= monthEnd,
        isToday: ymd === todayYmd(),
        blocks: blocksByDay.get(ymd) ?? [],
      };
    });
  }, [orderedItems, selectedMonth]);

  function renderDetails(event: UiSummaryEvent, withPersonAndTime: boolean) {
    const line = (label: string, value: React.ReactNode) => (
      <p><span className="font-semibold text-[#0f2a44]">{label}:</span> {value}</p>
    );
    return (
      <>
        {withPersonAndTime ? line("Persona", event.techName) : null}
        {withPersonAndTime ? line("Hora", event.timeLabel) : null}
        {event.appointment?.clientName ? line("Cliente", event.appointment.clientName) : null}
        {event.appointment?.clientPhone ? line("Teléfono", event.appointment.clientPhone) : null}
        {event.appointment?.vehiclePlate ? line("Matrícula", event.appointment.vehiclePlate) : null}
        {event.appointment?.workType ? line("Trabajo", event.appointment.workType) : null}
        {line("Detalle", event.note || event.appointment?.notes || "Sin detalle añadido")}
        {event.sourceId ? line("Referencia", `#${event.sourceId}`) : null}
      </>
    );
  }

  function renderHoverCard(event: UiSummaryEvent) {
    return (
      <div className="pointer-events-none absolute left-1/2 top-full z-50 mt-2 hidden w-72 -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-xl group-hover:block">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-bold uppercase tracking-wide text-slate-500">{getBlockTypeLabel(event.type)}</p>
            <p className="mt-0.5 line-clamp-2 text-[17px] font-extrabold text-[#0f2a44]">{event.title}</p>
          </div>
          <span className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full" style={{ backgroundColor: event.color.solid }} />
        </div>
        <div className="mt-2 space-y-0.5 text-[15px] text-slate-700">{renderDetails(event, true)}</div>
      </div>
    );
  }

  function renderSummaryChip(event: UiSummaryEvent, compact = false) {
    return (
      <button
        type="button"
        key={`${event.dateKey}-${event.id}`}
        onClick={() => setActiveEvent(event)}
        className={`group relative block w-full rounded-lg text-left ${compact ? "px-2 py-1.5" : "px-3 py-2.5"}`}
        style={getBlockSurfaceStyle(event.type, event.color)}
      >
        <p className={`${compact ? "text-[13px]" : "text-[15px]"} font-bold tabular-nums`}>{event.timeLabel}</p>
        <p className={`mt-0.5 line-clamp-2 break-words ${compact ? "text-[14px] leading-tight" : "text-[17px]"} font-extrabold`}>{event.title}</p>
        {event.appointment?.workType ? (
          <p className={`line-clamp-1 ${compact ? "text-[12px]" : "text-[15px]"} text-slate-600`}>{event.appointment.workType}</p>
        ) : null}
        <p className={`mt-0.5 truncate ${compact ? "text-[12px]" : "text-[14px]"} text-slate-500`}>
          {event.techName}
          {event.type !== "APPOINTMENT" ? ` · ${getBlockTypeLabel(event.type)}` : ""}
        </p>
        {renderHoverCard(event)}
      </button>
    );
  }

  // Móvil y tablet: día y semana como lista (la rejilla por horas no cabe en una pantalla estrecha).
  function renderDayList(days: Array<{ ymd: string; isToday: boolean; events: UiSummaryEvent[] }>) {
    return (
      <div className="lg:hidden">
        {days.map((day) => (
          <div key={`${day.ymd}-lista`} className="border-b border-slate-200 py-4 first:pt-0">
            <p className="mb-2 flex items-center gap-2 text-[17px] font-extrabold text-[#0f2a44]">
              {capFirst(formatShortDayTitle(day.ymd))}
              {day.isToday ? <span className="rounded-md bg-[#0f2a44] px-2 py-0.5 text-[13px] font-bold text-white">Hoy</span> : null}
              <span className="ml-auto text-[14px] font-normal text-slate-500">{day.events.length || ""}</span>
            </p>
            {day.events.length === 0 ? (
              <p className="text-[15px] text-slate-400">Nada pendiente</p>
            ) : (
              <div className="space-y-2">{[...day.events].sort((x, y) => x.startAt.localeCompare(y.startAt)).map((event) => renderSummaryChip(event))}</div>
            )}
          </div>
        ))}
      </div>
    );
  }

  // ── Ordenador, estilo Google: piezas comunes de Día y Mes ──
  function cascade<T extends { from: number; to: number }>(list: T[]) {
    const items = [...list].sort((x, y) => x.from - y.from || y.to - x.to).map((it) => ({ ...it, lane: 0, lanes: 1 }));
    let group: typeof items = [];
    let end = -1;
    const close = () => { const n = Math.max(1, ...group.map((g) => g.lane + 1)); group.forEach((g) => { g.lanes = n; }); group = []; };
    for (const it of items) {
      if (it.from >= end && group.length) close();
      const used = new Set(group.filter((g) => g.to > it.from).map((g) => g.lane));
      let lane = 0; while (used.has(lane)) lane += 1;
      it.lane = lane; group.push(it); end = Math.max(end, it.to);
    }
    if (group.length) close();
    return items;
  }

  function gCard(event: UiSummaryEvent, key: string, top: number, height: number, lane: number, lanes: number) {
    const plate = event.appointment?.vehiclePlate;
    return (
      <button key={key} type="button"
        onClick={() => { setHover(null); setActiveEvent(event); }}
        onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover({ event, x: r.right, y: r.top }); }}
        onMouseLeave={() => setHover(null)}
        className={`absolute flex flex-col justify-start overflow-hidden rounded-md px-1.5 py-0.5 text-left text-white transition-shadow hover:shadow-lg ${activeEvent?.id === event.id ? "ring-2 ring-[#0f2a44] ring-offset-1" : ""}`}
        style={{
          top: `${top + 1}px`, height: `${height}px`,
          left: lanes === 1 ? "2px" : `calc(${lane * Math.min(28, 70 / (lanes - 1))}% + 2px)`,
          right: "3px", zIndex: 1 + lane,
          backgroundColor: event.type === "APPOINTMENT" ? event.color.solid : "#94a3b8",
          border: "1px solid #fff",
        }}>
        {height < 40 ? (
          <p className="truncate text-[12px] leading-tight"><b className="font-extrabold">{plate || event.title}</b> <span className="tabular-nums opacity-90">{formatTime(event.startAt)}</span></p>
        ) : (
          <>
            <p className="truncate text-[13px] font-extrabold leading-tight">{plate || event.title}{plate && event.appointment?.clientName ? ` · ${event.appointment.clientName}` : ""}</p>
            <p className="truncate text-[12px] tabular-nums leading-tight opacity-90">{formatTime(event.startAt)} – {formatTime(event.endAt)}</p>
          </>
        )}
        {height >= 58 && <p className="truncate text-[12px] leading-tight opacity-90">{event.appointment?.workType || event.techName}</p>}
      </button>
    );
  }

  // Día (ordenador): una columna por persona, mismo estilo que la semana.
  function renderDayDesktop() {
    const H = weekHours.length * WEEK_HOUR_PX;
    const k = WEEK_HOUR_PX / ((60 / DAY_STEP_MINUTES) * DAY_ROW_HEIGHT);
    const cols = summaryRows.map((tech) => {
      const allDay: UiSummaryEvent[] = [];
      const timed: Array<{ event: UiSummaryEvent; from: number; to: number }> = [];
      for (const block of tech.blocks) {
        const event: UiSummaryEvent = { ...block, technicianId: tech.technicianId, techName: tech.name, color: tech.color, dateKey: selectedDay, title: getBlockTitle(block), timeLabel: block.timeLabel };
        const from = dateKeyFromIso(block.startAt) === selectedDay ? minutesSinceStartOfDay(block.startAt) : DAY_START_MINUTES;
        const to = dateKeyFromIso(block.endAt) === selectedDay ? minutesSinceStartOfDay(block.endAt) : DAY_END_MINUTES;
        if (block.type !== "APPOINTMENT" && to - from >= 6 * 60) { allDay.push(event); continue; }
        const a = Math.max(DAY_START_MINUTES, from);
        const b = Math.min(DAY_END_MINUTES, Math.max(to, from + 15));
        if (b > a) timed.push({ event, from: a, to: b });
      }
      return { tech, allDay, timed: cascade(timed), off: offHours(tech), citas: tech.blocks.filter((x) => x.type === "APPOINTMENT").length };
    });
    const template = `64px repeat(${cols.length}, minmax(150px, 1fr))`;
    return (
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 lg:block">
        <div style={{ minWidth: `${64 + cols.length * 150}px` }}>
          <div className="grid border-b border-slate-200" style={{ gridTemplateColumns: template }}>
            <div className="sticky left-0 z-20 border-r border-slate-200 bg-white px-2 py-3 text-[13px] font-semibold text-slate-500">Hora</div>
            {cols.map(({ tech, off, citas }) => (
              <div key={`${tech.technicianId}-h`} className="border-r border-slate-200 px-3 py-2.5 last:border-r-0">
                <p className="flex items-center gap-2 truncate text-[16px] font-extrabold text-[#0f2a44]"><span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: tech.color.solid }} />{tech.name}</p>
                <p className={`truncate text-[13px] ${off.label === "No trabaja" ? "font-semibold text-slate-400" : "text-slate-500"}`}>{off.label}{citas ? ` · ${citas === 1 ? "1 cita" : `${citas} citas`}` : ""}</p>
              </div>
            ))}
          </div>
          {cols.some((c) => c.allDay.length > 0) && (
            <div className="grid border-b border-slate-200 bg-slate-50/60" style={{ gridTemplateColumns: template }}>
              <div className="sticky left-0 z-20 border-r border-slate-200 bg-white px-2 py-2 text-[12px] font-semibold leading-tight text-slate-500">Todo el día</div>
              {cols.map(({ tech, allDay }) => (
                <div key={`${tech.technicianId}-ad`} className="space-y-1 border-r border-slate-100 p-1.5 last:border-r-0">
                  {allDay.map((event) => (
                    <button key={`${event.id}-ad`} type="button" onClick={() => setActiveEvent(event)}
                      className="block w-full truncate rounded-md px-2 py-1 text-left text-[13px] font-bold"
                      style={getBlockSurfaceStyle(event.type, event.color)}>
                      {event.title || getBlockTypeLabel(event.type)}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
          <div className="grid" style={{ gridTemplateColumns: template }}>
            <div className="sticky left-0 z-20 border-r border-slate-200 bg-white" style={{ height: `${H}px` }}>
              {weekHours.map((hour) => <div key={hour} className="px-2 pt-1 text-[14px] font-bold tabular-nums text-[#0f2a44]" style={{ height: `${WEEK_HOUR_PX}px` }}>{hour}</div>)}
            </div>
            {cols.map(({ tech, timed, off }) => (
              <div key={`${tech.technicianId}-c`} className="relative border-r border-slate-100 last:border-r-0" style={{ height: `${H}px` }}>
                {weekHours.map((hour, i) => <div key={hour} className="absolute inset-x-0 border-t border-slate-100" style={{ top: `${i * WEEK_HOUR_PX}px` }} />)}
                {off.bands.map((band, i) => (
                  <div key={`off-${i}`} aria-hidden title="Fuera de horario" className="pointer-events-none absolute inset-x-0 bg-slate-200/70"
                    style={{ top: `${band.top * k}px`, height: `${band.height * k}px`, backgroundImage: "repeating-linear-gradient(135deg, transparent 0 7px, rgba(71,85,105,0.16) 7px 9px)" }} />
                ))}
                {renderNewSlots(selectedDay, WEEK_HOUR_PX, tech.technicianId, (m) => {
                  const t = ((m - DAY_START_MINUTES) / DAY_STEP_MINUTES) * DAY_ROW_HEIGHT;
                  return off.bands.some((b) => t >= b.top - 0.5 && t < b.top + b.height - 0.5);
                })}
                {timed.map(({ event, from, to, lane, lanes }) =>
                  gCard(event, `${event.id}-d`, ((from - DAY_START_MINUTES) / 60) * WEEK_HOUR_PX, Math.max(22, ((to - from) / 60) * WEEK_HOUR_PX - 2), lane, lanes))}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Mes (ordenador): como el mes de Google; el número del día abre ese día.
  function renderMonthDesktop() {
    const wk = (ymd: string) => { const d = new Date(`${ymd}T12:00:00`).getDay(); return d === 0 || d === 6; };
    const showWeekend = summaryMonthGrid.some((c) => c.inMonth && wk(c.ymd) && c.events.length > 0);
    const rows: Array<typeof summaryMonthGrid> = [];
    for (let i = 0; i < summaryMonthGrid.length; i += 7) {
      const row = summaryMonthGrid.slice(i, i + 7);
      if (row.some((c) => c.inMonth)) rows.push(showWeekend ? row : row.filter((c) => !wk(c.ymd)));
    }
    const names = showWeekend ? ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] : ["Lun", "Mar", "Mié", "Jue", "Vie"];
    const MAX = 4;
    return (
      <div className="hidden overflow-hidden rounded-xl border border-slate-200 lg:block">
        <div className="grid border-b border-slate-200 bg-slate-50" style={{ gridTemplateColumns: `repeat(${names.length}, minmax(0, 1fr))` }}>
          {names.map((n) => <div key={n} className="px-3 py-2 text-center text-[13px] font-semibold uppercase tracking-wide text-slate-500">{n}</div>)}
        </div>
        {rows.map((row, r) => (
          <div key={r} className="grid border-b border-slate-200 last:border-b-0" style={{ gridTemplateColumns: `repeat(${names.length}, minmax(0, 1fr))` }}>
            {row.map((cell) => {
              const evs = [...cell.events].sort((a, b) => (a.type === "APPOINTMENT" ? 1 : 0) - (b.type === "APPOINTMENT" ? 1 : 0) || a.startAt.localeCompare(b.startAt));
              return (
                <div key={cell.ymd} className={`min-h-[138px] border-r border-slate-100 p-1.5 last:border-r-0 ${cell.inMonth ? "bg-white" : "bg-slate-50/60"}`}>
                  <button type="button" onClick={() => { setSelectedDay(cell.ymd); setSummaryView("day"); }} title="Ver el día"
                    className={`mx-auto mb-1 flex h-7 w-7 items-center justify-center rounded-full text-[14px] font-bold transition-colors ${cell.isToday ? "bg-[#0f2a44] text-white" : cell.inMonth ? "text-[#0f2a44] hover:bg-slate-100" : "text-slate-400 hover:bg-slate-100"}`}>
                    {cell.day}
                  </button>
                  <div className="space-y-0.5">
                    {evs.slice(0, MAX).map((event) => {
                      const plate = event.appointment?.vehiclePlate;
                      const common = {
                        onClick: () => { setHover(null); setActiveEvent(event); },
                        onMouseEnter: (e: React.MouseEvent<HTMLButtonElement>) => { const rc = e.currentTarget.getBoundingClientRect(); setHover({ event, x: rc.right, y: rc.top }); },
                        onMouseLeave: () => setHover(null),
                      };
                      return event.type !== "APPOINTMENT" ? (
                        <button key={`${event.id}-${cell.ymd}`} type="button" {...common}
                          className="block w-full truncate rounded px-1.5 py-0.5 text-left text-[12px] font-bold text-white" style={{ backgroundColor: "#94a3b8" }}>
                          {event.techName} · {event.title}
                        </button>
                      ) : (
                        <button key={`${event.id}-${cell.ymd}`} type="button" {...common}
                          className={`flex w-full items-center gap-1.5 truncate rounded px-1.5 py-0.5 text-left text-[12px] text-[#0f2a44] hover:bg-slate-100 ${activeEvent?.id === event.id ? "bg-slate-100" : ""}`}>
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: event.color.solid }} />
                          <span className="tabular-nums text-slate-500">{formatTime(event.startAt)}</span>
                          <b className="truncate font-bold">{plate || event.title}</b>
                        </button>
                      );
                    })}
                    {evs.length > MAX && (
                      <button type="button" onClick={() => { setSelectedDay(cell.ymd); setSummaryView("day"); }} className="w-full rounded px-1.5 py-0.5 text-left text-[12px] font-bold text-slate-600 hover:bg-slate-100">
                        {evs.length - MAX} más
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    );
  }

  const heroTitle =
    pane === "blocks"
      ? formatMonthTitle(selectedMonth)
      : formatSummaryTitle(summaryView, selectedDay, selectedMonth);

  function goToday() {
    const today = todayYmd();
    setSelectedDay(today);
    setSelectedMonth(startOfMonthYmd(today));
  }

  if (!canView) {
    return (
      <Shell wide>
        <PageHeader title="Calendario" />
        <Empty>No tienes permiso para ver este calendario.</Empty>
      </Shell>
    );
  }

  const monthDaysWithEvents = summaryMonthGrid.filter((cell) => cell.inMonth && cell.events.length > 0);
  const monthDaysWithBlocks = monthGrid.filter((cell) => cell.inMonth && cell.blocks.length > 0);

  const isAgenda = pane === "summary";
  const hideOnDesktopAgenda = isAgenda ? "lg:hidden" : "";
  return (
    <Shell full>
      {/* ── CABECERA ── */}
      <div className={`mb-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between ${hideOnDesktopAgenda}`}>
        <div className="min-w-0">
          <h1 className="text-[34px] font-extrabold leading-tight tracking-tight text-[#0f2a44] lg:text-[40px]">Calendario</h1>
          <p className="mt-0.5 text-[17px] text-slate-500">{capFirst(heroTitle)}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/citas/nueva" className={`${PRIMARY_LINK} flex-1 lg:flex-none`}>
            <I name="plus" className="h-5 w-5" strokeWidth={2.2} />
            Nueva cita
          </Link>
          <VoiceAppointment className={VOICE_BTN} />
        </div>
      </div>

      {/* ── PESTAÑAS (solo administración) ── */}
      {canEdit ? (
        <div className="mb-5 flex border-b border-slate-200">
          {PANE_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setPane(tab.key)}
              className={`relative px-4 pb-3 pt-1 text-[18px] ${pane === tab.key ? "font-extrabold text-[#0f2a44]" : "text-slate-600 hover:text-[#0f2a44]"}`}
            >
              {tab.label}
              {pane === tab.key ? <span className="absolute inset-x-3 -bottom-px h-[3px] rounded-full bg-[#0f2a44]" /> : null}
            </button>
          ))}
        </div>
      ) : null}

      {/* ── CONTADORES ── (en el ordenador, en la agenda, van en la barra lateral) */}
      <div className={`grid grid-cols-3 gap-3 ${hideOnDesktopAgenda}`}>
        <button
          type="button"
          onClick={() => { setPane("summary"); setSummaryView("week"); }}
          className={`rounded-xl bg-slate-100 px-3 py-3.5 text-left text-[#0f2a44] lg:px-4 ${pane === "summary" ? "ring-2 ring-inset ring-[#0f2a44]" : ""}`}
        >
          <p className="text-[34px] font-extrabold leading-none lg:text-[36px]">{totals.appointments}</p>
          <p className="mt-1.5 text-[15px] font-semibold lg:text-[17px]">Citas</p>
        </button>
        <button
          type="button"
          onClick={() => { if (canEdit) setPane("blocks"); }}
          className={`rounded-xl bg-red-50 px-3 py-3.5 text-left text-red-600 lg:px-4 ${pane === "blocks" ? "ring-2 ring-inset ring-red-300" : ""}`}
        >
          <p className="text-[34px] font-extrabold leading-none lg:text-[36px]">{totals.vacations}</p>
          <p className="mt-1.5 text-[15px] font-semibold lg:text-[17px]">Vacaciones</p>
        </button>
        <button
          type="button"
          onClick={() => { if (canEdit) setPane("blocks"); }}
          className={`rounded-xl bg-amber-50 px-3 py-3.5 text-left text-amber-600 lg:px-4 ${pane === "blocks" ? "ring-2 ring-inset ring-amber-300" : ""}`}
        >
          <p className="text-[34px] font-extrabold leading-none lg:text-[36px]">{totals.internal}</p>
          <p className="mt-1.5 text-[15px] font-semibold lg:text-[17px]">Bloqueos</p>
        </button>
      </div>

      {/* ── CONTROLES ── */}
      {pane === "summary" ? (
        <div className="mt-5 flex flex-col gap-3 lg:hidden">
          <div className="lg:w-[420px]">
            <Segmented options={VIEW_OPTIONS} value={summaryView} onChange={changeSummaryView} />
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => moveSummaryView(-1)} className={NAV_BTN} title="Anterior" aria-label="Anterior">
              <I name="back" className="h-6 w-6" />
            </button>
            <button type="button" onClick={goToday} className="h-12 flex-1 rounded-xl border border-slate-300 bg-white px-5 text-[17px] font-bold text-[#0f2a44] hover:bg-slate-50 lg:flex-none">
              Hoy
            </button>
            <button type="button" onClick={() => moveSummaryView(1)} className={NAV_BTN} title="Siguiente" aria-label="Siguiente">
              <I name="chevron" className="h-6 w-6" />
            </button>
            <label className={`${NAV_BTN} relative cursor-pointer`} title="Elegir fecha">
              <I name="calendar" className="h-6 w-6" />
              <span className="sr-only">Elegir fecha</span>
              {summaryView === "month" ? (
                <input
                  type="month"
                  className="absolute inset-0 cursor-pointer opacity-0"
                  value={selectedMonth.slice(0, 7)}
                  onChange={(e) => setSelectedMonth(`${e.target.value}-01`)}
                />
              ) : (
                <input
                  type="date"
                  className="absolute inset-0 cursor-pointer opacity-0"
                  value={selectedDay}
                  onChange={(e) => {
                    setSelectedDay(e.target.value);
                    setSelectedMonth(startOfMonthYmd(e.target.value));
                  }}
                />
              )}
            </label>
          </div>
        </div>
      ) : pane === "blocks" ? (
        <div className="mt-5 flex items-center gap-2">
          <button type="button" onClick={() => setSelectedMonth((current) => shiftMonthYmd(current, -1))} className={NAV_BTN} aria-label="Mes anterior">
            <I name="back" className="h-6 w-6" />
          </button>
          <button type="button" onClick={goToday} className="h-12 rounded-xl border border-slate-300 bg-white px-4 text-[17px] font-bold text-[#0f2a44] hover:bg-slate-50">
            Este mes
          </button>
          <button type="button" onClick={() => setSelectedMonth((current) => shiftMonthYmd(current, 1))} className={NAV_BTN} aria-label="Mes siguiente">
            <I name="chevron" className="h-6 w-6" />
          </button>
          <input
            type="month"
            aria-label="Elegir mes"
            className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-[17px] text-slate-900 outline-none focus:border-[#0f2a44] lg:max-w-[220px] lg:flex-none"
            value={selectedMonth.slice(0, 7)}
            onChange={(e) => setSelectedMonth(`${e.target.value}-01`)}
          />
        </div>
      ) : null}

      {/* ── DESHACER ── */}
      {pending.length > 0 && (
        <div className="mt-4 space-y-2">
          {pending.map((item) => {
            const secs = Math.max(0, Math.ceil((item.executeAt - nowTs) / 1000));
            return (
              <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3">
                <p className="text-[17px] font-semibold text-amber-700">{item.label} en {secs}s</p>
                <Button kind="outline" size="sm" onClick={() => undoAction(item.id)}>Deshacer</Button>
              </div>
            );
          })}
        </div>
      )}

      {error ? <AlertBar>{error}</AlertBar> : null}

      {/* ── BLOQUEOS ── */}
      {canEdit && pane === "blocks" && (
        <>
          <SectionHeader title="Marcar ausencia o bloqueo" />
          <p className="mt-2 text-[16px] text-slate-500">Marca ausencias para quitar esos huecos.</p>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Persona">
              <select className={inputCls} value={blockTech} onChange={(e) => setBlockTech(e.target.value)}>
                {techOptions.length === 0 && <option value="">Sin usuarios</option>}
                {techOptions.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Tipo">
              <select className={inputCls} value={blockType} onChange={(e) => setBlockType(e.target.value as AbsenceKind)}>
                {ABSENCE_KINDS.map((k) => <option key={k} value={k}>{timeBlockFormLabel(k)}</option>)}
              </select>
            </Field>
            <Field label="Desde">
              <input type="datetime-local" className={inputCls} value={blockStart} onChange={(e) => setBlockStart(e.target.value)} />
            </Field>
            <Field label="Hasta">
              <input type="datetime-local" className={inputCls} value={blockEnd} onChange={(e) => setBlockEnd(e.target.value)} />
            </Field>
            <div className="sm:col-span-2 lg:col-span-3">
              <Field label="Nota">
                <input className={inputCls} placeholder="Explica brevemente este bloqueo" value={blockNote} onChange={(e) => setBlockNote(e.target.value)} />
              </Field>
            </div>
            <div className="flex items-end sm:col-span-2 lg:col-span-1">
              <Button full onClick={() => void createBlock()} disabled={savingBlock}>
                {savingBlock ? "Guardando..." : "Guardar ausencia"}
              </Button>
            </div>
          </div>

          <SectionHeader title="Bloqueos del mes" right="Vacaciones e internos" />

          {/* Móvil: solo los días con algo */}
          <div className="md:hidden">
            {monthDaysWithBlocks.length === 0 ? (
              <Empty>Sin bloqueos este mes.</Empty>
            ) : (
              monthDaysWithBlocks.map((cell) => (
                <div key={cell.ymd} className="border-b border-slate-200 py-4">
                  <p className="mb-2 flex items-center gap-2 text-[17px] font-extrabold text-[#0f2a44]">
                    {capFirst(formatShortDayTitle(cell.ymd))}
                    {cell.isToday ? <span className="rounded-md bg-[#0f2a44] px-2 py-0.5 text-[13px] font-bold text-white">Hoy</span> : null}
                  </p>
                  <div className="space-y-2">
                    {cell.blocks.map((block) => (
                      <div key={`${cell.ymd}-${block.id}`} className="rounded-lg px-3 py-2.5" style={getBlockSurfaceStyle(block.type, block.color)}>
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[17px] font-extrabold">{block.techName}</p>
                          <span className={`rounded-md px-2 py-0.5 text-[13px] font-semibold ${getBlockTypeBadgeClass(block.type)}`}>{getBlockTypeLabel(block.type)}</span>
                        </div>
                        <p className="mt-0.5 text-[15px] tabular-nums text-slate-600">{block.timeLabel}</p>
                        {block.note ? <p className="mt-0.5 line-clamp-1 text-[15px] text-slate-600">{block.note}</p> : null}
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Ordenador: mes completo */}
          <div className="mt-4 hidden overflow-hidden rounded-xl border border-slate-200 md:block">
            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
              {WEEKDAYS_SHORT.map((day) => (
                <div key={day} className="px-3 py-2.5 text-center text-[14px] font-semibold text-slate-600">{day}</div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {monthGrid.map((cell) => (
                <div key={cell.ymd} className={`min-h-[140px] border-b border-r border-slate-200 p-2 [&:nth-child(7n)]:border-r-0 ${cell.inMonth ? "bg-white" : "bg-slate-50/70"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`flex h-8 w-8 items-center justify-center rounded-full text-[16px] font-bold ${cell.isToday ? "bg-[#0f2a44] text-white" : cell.inMonth ? "text-[#0f2a44]" : "text-slate-400"}`}>{cell.day}</span>
                    {cell.blocks.length > 0 ? <span className="text-[13px] font-semibold text-slate-500">{cell.blocks.length}</span> : null}
                  </div>
                  <div className="mt-1.5 space-y-1.5">
                    {cell.blocks.length === 0 ? (
                      <p className="text-[13px] text-slate-400">{cell.inMonth ? "Sin bloqueos" : " "}</p>
                    ) : (
                      cell.blocks.slice(0, 4).map((block) => (
                        <div key={`${cell.ymd}-${block.id}`} className="rounded-md px-2 py-1.5" style={getBlockSurfaceStyle(block.type, block.color)}>
                          <p className="truncate text-[13px] font-extrabold">{block.techName}</p>
                          <p className="truncate text-[12px] text-slate-600">{getBlockTypeLabel(block.type)} · {block.timeLabel}</p>
                        </div>
                      ))
                    )}
                    {cell.blocks.length > 4 ? <p className="text-[13px] font-semibold text-slate-500">+{cell.blocks.length - 4} más</p> : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* ── HORARIOS ── */}
      {canEdit && pane === "schedule" && (
        <>
          <section id="horario-semanal" className="grid grid-cols-1 gap-x-10 lg:grid-cols-2">
            <div>
              <SectionHeader title="Horario por persona" />
              <p className="mt-2 text-[16px] text-slate-500">El horario es por persona, no por rol.</p>
              <div className="mt-4 space-y-4">
                <Field label="Persona">
                  <select className={inputCls} value={blockTech} onChange={(e) => setBlockTech(e.target.value)}>
                    {techOptions.length === 0 && <option value="">Sin usuarios</option>}
                    {techOptions.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </Field>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Field label="Día">
                    <select className={inputCls} value={ruleDay} onChange={(e) => setRuleDay(Number(e.target.value))}>
                      {dayLabel.map((d, idx) => <option key={idx} value={idx}>{d}</option>)}
                    </select>
                  </Field>
                  <Field label="Desde">
                    <input type="time" className={inputCls} value={ruleStart} onChange={(e) => setRuleStart(e.target.value)} />
                  </Field>
                  <Field label="Hasta">
                    <input type="time" className={inputCls} value={ruleEnd} onChange={(e) => setRuleEnd(e.target.value)} />
                  </Field>
                </div>
                <Button full onClick={() => void createRule()}>Guardar este tramo</Button>
              </div>
            </div>

            <div>
              <SectionHeader title="Horario rápido L-V" />
              <p className="mt-2 text-[16px] text-slate-500">Mismo horario para lunes a viernes en un paso.</p>
              <div className="mt-4 grid grid-cols-2 gap-4">
                <Field label="Entrada">
                  <input type="time" className={inputCls} value={weekStart} onChange={(e) => setWeekStart(e.target.value)} />
                </Field>
                <Field label="Salida">
                  <input type="time" className={inputCls} value={weekEnd} onChange={(e) => setWeekEnd(e.target.value)} />
                </Field>
              </div>
              <label className="mt-4 flex items-center gap-3 text-[17px] text-slate-700">
                <input type="checkbox" className="h-5 w-5 accent-[#0f2a44]" checked={replaceWeekRules} onChange={(e) => setReplaceWeekRules(e.target.checked)} />
                Reemplazar tramos actuales de lunes a viernes
              </label>
              <Button full kind="outline" className="mt-4" onClick={() => void applyWeekTemplate()} disabled={savingWeekRules}>
                {savingWeekRules ? "Aplicando..." : "Guardar horario de la semana"}
              </Button>

              <h3 className="mt-7 text-[19px] font-extrabold text-[#0f2a44]">Horario guardado</h3>
              <div className="mt-1">
                {rules.length === 0 && <p className="py-3 text-[17px] text-slate-500">Todavía no hay horario guardado.</p>}
                {rules.map((r) => (
                  <div key={r.id} className="flex items-center gap-3 border-b border-slate-200 py-3">
                    <p className="min-w-0 flex-1 text-[18px] font-bold text-[#0f2a44]">
                      {dayLabel[r.dayOfWeek]} <span className="font-normal tabular-nums text-slate-600">· {r.startTime} - {r.endTime}</span>
                    </p>
                    {r.weekPattern !== "ALL" ? (
                      <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[14px] font-semibold text-[#0f2a44]">Semana {r.weekPattern}</span>
                    ) : null}
                    <Button kind="danger" size="sm" className="shrink-0" onClick={() => void removeRule(r.id)} aria-label="Eliminar tramo">
                      <I name="trash" className="h-5 w-5" />
                      <span className="hidden sm:inline">Eliminar tramo</span>
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <SectionHeader title="Horarios alternos (Semana A/B)" />
          <p className="mt-2 text-[16px] text-slate-500">Crea los turnos en dos semanas y la app alterna automáticamente.</p>
          {currentWeek && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 px-4 py-3">
              <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[18px] font-extrabold ${currentWeek.week === 'A' ? 'bg-[#0f2a44] text-white' : 'bg-violet-100 text-violet-700'}`}>
                {currentWeek.week}
              </span>
              <span className="text-[17px] text-slate-700">
                Esta semana es <b className="text-[#0f2a44]">Semana {currentWeek.week}</b>
                <span className="ml-1 text-[14px] text-slate-400">(ISO {currentWeek.isoWeek})</span>
              </span>
              {canEdit && (
                <Button
                  kind="outline"
                  size="sm"
                  className="ml-auto"
                  onClick={async () => {
                    const result = await flipWeekPattern();
                    setCurrentWeek(result);
                  }}
                >
                  Cambiar a {currentWeek.week === 'A' ? 'B' : 'A'}
                </Button>
              )}
            </div>
          )}
          <p className="mt-3 text-[16px] text-slate-600">
            Carga de una vez los horarios que me has pasado (incluye crear a Josete si no existe).
          </p>
          <Button kind="outline" className="mt-3 w-full lg:w-auto" onClick={() => void applyMaluRotation()} disabled={applyingRotation}>
            {applyingRotation ? "Aplicando..." : "Cargar horarios alternos ahora"}
          </Button>
        </>
      )}

      {/* ── AGENDA ── */}
      {pane === "summary" && (
        <div className="mt-5 lg:mt-0 lg:flex lg:items-start lg:gap-6">
          {/* Barra lateral (ordenador) */}
          <aside className={`hidden w-[270px] shrink-0 space-y-4 lg:sticky lg:top-[88px] ${activeEvent ? "2xl:block" : "lg:block"}`}>
            <MiniMonth
              month={miniMonth}
              selected={selectedDay}
              weekStart={summaryView === "week" ? startOfWeekYmd(selectedDay) : selectedDay}
              weekEnd={summaryView === "week" ? endOfWeekYmd(selectedDay) : selectedDay}
              onPick={(ymd) => { setSelectedDay(ymd); if (summaryView === "month") setSelectedMonth(startOfMonthYmd(ymd)); }}
              onMonth={(d) => setMiniMonth((m) => shiftMonthYmd(m, d))}
            />
            <PeopleFilter
              people={people}
              hidden={hiddenPeople}
              onToggle={(id) => setHiddenPeople((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; })}
              onAll={(on) => setHiddenPeople(on ? new Set() : new Set(people.map((p) => p.id)))}
            />
            <RangeSummary title={summaryView === "week" ? "Resumen de la semana" : summaryView === "day" ? "Resumen del día" : "Resumen del mes"} rows={rangeSummary} />
          </aside>

          <div className="min-w-0 flex-1">
          {/* Cabecera (ordenador) */}
          <div className="mb-3 hidden flex-wrap items-center justify-between gap-x-4 gap-y-3 lg:flex">
            <div className="min-w-0">
              <h1 className="whitespace-nowrap text-[30px] font-extrabold leading-tight tracking-tight text-[#0f2a44]">
                {summaryView === "week" ? "Calendario semanal" : summaryView === "day" ? "Calendario del día" : "Calendario del mes"}
              </h1>
              <p className="text-[16px] text-slate-500">{capFirst(heroTitle)}</p>
            </div>
            <div className="flex items-center gap-2 whitespace-nowrap">
              <button type="button" onClick={() => moveSummaryView(-1)} className={NAV_BTN} title="Anterior" aria-label="Anterior"><I name="back" className="h-6 w-6" /></button>
              <button type="button" onClick={goToday} className="h-12 rounded-xl border border-slate-300 bg-white px-5 text-[17px] font-bold text-[#0f2a44] hover:bg-slate-50">Hoy</button>
              <button type="button" onClick={() => moveSummaryView(1)} className={NAV_BTN} title="Siguiente" aria-label="Siguiente"><I name="chevron" className="h-6 w-6" /></button>
              <select value={summaryView} onChange={(e) => changeSummaryView(e.target.value as SummaryView)} aria-label="Vista"
                className="ml-2 h-12 min-w-[130px] rounded-xl border border-slate-300 bg-white px-4 text-[16px] font-bold text-[#0f2a44]">
                {VIEW_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <Link href="/citas/nueva" className={`${PRIMARY_LINK} ml-2 whitespace-nowrap`}><I name="plus" className="h-5 w-5" strokeWidth={2.2} />Nueva cita</Link>
              <VoiceAppointment className={VOICE_BTN} />
            </div>
          </div>
          <div className="mb-4 hidden flex-wrap items-center gap-x-5 gap-y-2 lg:flex">
            {people.filter((p) => !hiddenPeople.has(p.id)).map((p) => (
              <span key={p.id} className="inline-flex items-center gap-2 text-[15px] text-slate-700">
                <span className="h-3 w-3 rounded-full" style={{ backgroundColor: p.color }} />{p.name}
              </span>
            ))}
          </div>
          {loading ? (
            <Empty>Cargando agenda...</Empty>
          ) : items.length === 0 ? (
            <Empty>No hay nada previsto o no hay personas activas.</Empty>
          ) : summaryView === "day" ? (
            <>
            {renderDayList([{ ymd: selectedDay, isToday: selectedDay === todayYmd(), events: summaryEvents.filter((event) => event.dateKey === selectedDay) }])}
            {renderDayDesktop()}
            </>
          ) : summaryView === "week" ? (
            <>
            {renderDayList(weekGrid.filter((d) => { const w = new Date(`${d.ymd}T12:00:00`).getDay(); return (w !== 0 && w !== 6) || d.events.length > 0; }))}
            <div className="hidden overflow-x-auto rounded-xl border border-slate-200 lg:block">
              <div className="min-w-[860px] lg:min-w-0">
                <div className="grid border-b border-slate-200" style={{ gridTemplateColumns: `64px repeat(${weekDays.length}, minmax(140px, 1fr))` }}>
                  <div className="sticky left-0 z-20 border-r border-slate-200 bg-white px-2 py-3 text-[13px] font-semibold text-slate-500">Hora</div>
                  {weekDays.map((day) => (
                    <div key={`${day.ymd}-header`} className={`border-r border-slate-200 px-3 py-2.5 last:border-r-0 ${day.isToday ? "bg-[#0f2a44] text-white" : "text-[#0f2a44]"}`}>
                      <p className="text-[16px] font-extrabold">{capFirst(day.label)}</p>
                      <p className={`text-[13px] ${day.isToday ? "text-white/80" : "text-slate-500"}`}>
                        {day.isToday ? "Hoy · " : ""}{day.citas === 1 ? "1 cita" : `${day.citas} citas`}
                      </p>
                    </div>
                  ))}
                </div>

                {weekDays.some((d) => d.allDay.length > 0) && (
                  <div className="grid border-b border-slate-200 bg-slate-50/60" style={{ gridTemplateColumns: `64px repeat(${weekDays.length}, minmax(140px, 1fr))` }}>
                    <div className="sticky left-0 z-20 border-r border-slate-200 bg-white px-2 py-2 text-[12px] font-semibold leading-tight text-slate-500">Todo el día</div>
                    {weekDays.map((day) => (
                      <div key={`${day.ymd}-allday`} className="space-y-1 border-r border-slate-100 p-1.5 last:border-r-0">
                        {day.allDay.map((event) => (
                          <button key={`${event.id}-${day.ymd}-ad`} type="button" onClick={() => setActiveEvent(event)}
                            className="group relative block w-full truncate rounded-md px-2 py-1 text-left text-[13px] font-bold"
                            style={getBlockSurfaceStyle(event.type, event.color)} title={`${event.techName} · ${event.title}`}>
                            {event.techName} · {event.title || getBlockTypeLabel(event.type)}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid" style={{ gridTemplateColumns: `64px repeat(${weekDays.length}, minmax(140px, 1fr))` }}>
                  <div className="sticky left-0 z-20 border-r border-slate-200 bg-white" style={{ height: `${weekHours.length * WEEK_HOUR_PX}px` }}>
                    {weekHours.map((hour) => (
                      <div key={hour} className="px-2 pt-1 text-[14px] font-bold tabular-nums text-[#0f2a44]" style={{ height: `${WEEK_HOUR_PX}px` }}>{hour}</div>
                    ))}
                  </div>
                  {weekDays.map((day) => (
                    <div key={`${day.ymd}-col`} className={`relative border-r border-slate-100 last:border-r-0 ${day.isToday ? "bg-slate-50" : "bg-white"}`} style={{ height: `${weekHours.length * WEEK_HOUR_PX}px` }}>
                      {weekHours.map((hour, i) => (
                        <div key={hour} className="absolute inset-x-0 border-t border-slate-100" style={{ top: `${i * WEEK_HOUR_PX}px` }} />
                      ))}
                      {renderNewSlots(day.ymd, WEEK_HOUR_PX)}
                      {day.more.map((m) => (
                        <button key={`${day.ymd}-more-${m.from}`} type="button" onClick={() => { setSelectedDay(day.ymd); setSummaryView("day"); }}
                          className="absolute right-1 z-10 rounded-md bg-[#0f2a44] px-2 py-0.5 text-[12px] font-bold text-white shadow"
                          style={{ top: `${((m.from - DAY_START_MINUTES) / 60) * WEEK_HOUR_PX + 2}px` }} title="Ver todas en el día">
                          +{m.count}
                        </button>
                      ))}
                      {day.timed.map(({ event, from, to, lane, lanes }) => {
                        const top = ((from - DAY_START_MINUTES) / 60) * WEEK_HOUR_PX;
                        const height = Math.max(22, ((to - from) / 60) * WEEK_HOUR_PX - 2);
                        const plate = event.appointment?.vehiclePlate;
                        return (
                          <button key={`${event.id}-${day.ymd}`} type="button"
                            onClick={() => { setHover(null); setActiveEvent(event); }}
                            onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover({ event, x: r.right, y: r.top }); }}
                            onMouseLeave={() => setHover(null)}
                            className={`absolute flex flex-col justify-start overflow-hidden rounded-md px-1.5 py-0.5 text-left text-white transition-shadow hover:shadow-lg ${activeEvent?.id === event.id ? "ring-2 ring-[#0f2a44] ring-offset-1" : ""}`}
                            style={{
                              top: `${top + 1}px`, height: `${height}px`,
                              left: lanes === 1 ? "2px" : `calc(${lane * Math.min(28, 70 / (lanes - 1))}% + 2px)`,
                              right: "3px",
                              zIndex: 1 + lane,
                              backgroundColor: event.type === "APPOINTMENT" ? event.color.solid : "#94a3b8",
                              border: "1px solid #fff",
                            }}>
                            {height < 40 ? (
                              <p className="truncate text-[12px] leading-tight"><b className="font-extrabold">{plate || event.title}</b> <span className="tabular-nums opacity-90">{formatTime(event.startAt)}</span></p>
                            ) : (
                              <>
                                <p className="truncate text-[13px] font-extrabold leading-tight">{plate || event.title}{plate && event.appointment?.clientName ? ` · ${event.appointment.clientName}` : ""}</p>
                                <p className="truncate text-[12px] tabular-nums leading-tight opacity-90">{formatTime(event.startAt)} – {formatTime(event.endAt)}</p>
                              </>
                            )}
                            {height >= 58 && <p className="truncate text-[12px] leading-tight opacity-90">{event.appointment?.workType || event.techName}</p>}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            </>
          ) : (
            <>
              {/* Móvil: solo los días con algo */}
              <div className="lg:hidden">
                {monthDaysWithEvents.length === 0 ? (
                  <Empty>Sin actividad este mes.</Empty>
                ) : (
                  monthDaysWithEvents.map((cell) => (
                    <div key={cell.ymd} className="border-b border-slate-200 py-4">
                      <p className="mb-2 flex items-center gap-2 text-[17px] font-extrabold text-[#0f2a44]">
                        {capFirst(formatShortDayTitle(cell.ymd))}
                        {cell.isToday ? <span className="rounded-md bg-[#0f2a44] px-2 py-0.5 text-[13px] font-bold text-white">Hoy</span> : null}
                        <span className="ml-auto text-[14px] font-normal text-slate-500">{cell.events.length}</span>
                      </p>
                      <div className="space-y-2">{cell.events.map((event) => renderSummaryChip(event))}</div>
                    </div>
                  ))
                )}
              </div>

              {renderMonthDesktop()}
            </>
          )}
          </div>

          {/* Ficha lateral (ordenador): entra por la derecha y el calendario se encoge */}
          <div className={`hidden shrink-0 overflow-hidden transition-[width,opacity] duration-300 ease-out lg:sticky lg:top-[88px] lg:block ${activeEvent ? "w-[380px] opacity-100" : "w-0 opacity-0"}`}>
            <div className={`max-h-[calc(100vh-110px)] w-[380px] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-transform duration-300 ease-out ${activeEvent ? "translate-x-0" : "translate-x-10"}`}>
              {lastPanelEvent.current && (
                <EventPanel
                  event={lastPanelEvent.current}
                  onClose={() => setActiveEvent(null)}
                  onDelete={canCancelAppointments && lastPanelEvent.current.sourceId ? () => { const id = lastPanelEvent.current!.sourceId!; setActiveEvent(null); cancelAppt(id); } : undefined}
                  onRemoveBlock={canEdit ? () => { const ev = lastPanelEvent.current!; setActiveEvent(null); void removeBlock(ev.technicianId, ev.id); } : undefined}
                />
              )}
            </div>
          </div>
        </div>
      )}
      {hover && isDesktop && <HoverInfo event={hover.event} x={hover.x} y={hover.y} />}

      {/* ── VENTANA: EVENTO ── (móvil; en el ordenador sale la ficha lateral) */}
      <Sheet open={!!activeEvent && (!isDesktop || pane !== "summary")} title={activeEvent ? getBlockTypeLabel(activeEvent.type) : ""} onClose={() => setActiveEvent(null)}>
        {activeEvent ? (
          <>
            <p className="text-[22px] font-extrabold leading-tight text-[#0f2a44]">{activeEvent.title}</p>
            <p className="mt-1 text-[18px] tabular-nums text-slate-700">{activeEvent.timeLabel}</p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-md bg-slate-100 px-2.5 py-1 text-[15px] font-semibold text-[#0f2a44]">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: activeEvent.color.solid }} />
                {activeEvent.techName}
              </span>
              <span className={`rounded-md px-2.5 py-1 text-[15px] font-semibold ${getBlockTypeBadgeClass(activeEvent.type)}`}>
                {getBlockTypeLabel(activeEvent.type)}
              </span>
            </div>

            <div className="mt-4 space-y-1 border-t border-slate-200 pt-4 text-[17px] text-slate-700">{renderDetails(activeEvent, false)}</div>

            <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {activeEvent.type === "APPOINTMENT" && activeEvent.sourceId ? (
                <Link href={`/citas/${activeEvent.sourceId}`} className={PRIMARY_LINK}>
                  Abrir cita
                </Link>
              ) : null}
              {activeEvent.type === "APPOINTMENT" && activeEvent.sourceId && canCancelAppointments ? (
                <Button
                  kind="danger"
                  onClick={() => {
                    const id = activeEvent.sourceId!;
                    setActiveEvent(null);
                    void cancelAppt(id);
                  }}
                >
                  Cancelar cita
                </Button>
              ) : null}
              {activeEvent.type !== "APPOINTMENT" && canEdit ? (
                <Button
                  kind="outline"
                  icon="trash"
                  onClick={() => {
                    const techId = activeEvent.technicianId;
                    const blockId = activeEvent.id;
                    setActiveEvent(null);
                    void removeBlock(techId, blockId);
                  }}
                >
                  Quitar bloqueo
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </Sheet>

      {/* ── VENTANA: CANCELAR CITA ── */}
      <Sheet open={!!cancelModal} title="Cancelar cita" onClose={() => setCancelModal(null)}>
        <p className="text-[17px] text-slate-600">Indica el motivo de la cancelación.</p>
        <textarea
          className={`${inputCls} mt-3`}
          placeholder="Motivo de cancelación…"
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          rows={3}
          autoFocus
        />
        <div className="mt-4 flex gap-3">
          <Button kind="outline" className="flex-1" onClick={() => setCancelModal(null)}>Volver</Button>
          <Button className="flex-1 bg-red-600! hover:bg-red-700!" onClick={confirmCancel}>Cancelar cita</Button>
        </div>
      </Sheet>

      {/* ── AVISO ── */}
      {toast ? (
        toast.type === "error" ? (
          <div className="fixed inset-x-4 bottom-28 z-50 mx-auto max-w-md rounded-xl bg-red-600 px-4 py-3 text-center text-[16px] font-semibold text-white shadow-xl lg:bottom-8">{toast.message}</div>
        ) : (
          <Toast message={toast.message} />
        )
      ) : null}
    </Shell>
  );
}
