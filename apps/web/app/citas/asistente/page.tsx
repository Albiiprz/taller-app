'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Button, Field, I, inputCls, PageHeader, SectionHeader, Shell } from "../../components/ds";
import { useSession } from "../../components/useSession";
import {
  createAppointment,
  getTechnicianAvailabilityRange,
  getTechniciansAvailabilityByDate,
  type AvailabilityDayDetail,
  type AvailabilityTechnicianDay,
} from "../../core/ordersApi";
import { trackUxEvent } from "../../core/uxMetrics";
import { ChoiceRow, MicIcon, Msg, SlotPicker } from "../nueva/parts";

type SpeechRecognitionResultLike = {
  isFinal: boolean;
  0: { transcript: string };
};

type SpeechRecognitionEventLike = Event & {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;
type VoiceWizardStep =
  | "NAME"
  | "PLATE"
  | "PHONE"
  | "WORK"
  | "DURATION"
  | "DATE"
  | "TECHNICIAN"
  | "TIME"
  | "CONFIRM"
  | "DONE";

function todayLocalYmd(): string {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function addDaysYmd(baseYmd: string, days: number): string {
  const d = new Date(`${baseYmd}T12:00:00`);
  d.setDate(d.getDate() + days);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function normalizeText(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function cleanSpaces(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function extractPlateSpeechSegment(text: string): string {
  const normalized = normalizeText(text);
  const idxMatricula = normalized.lastIndexOf("matricula");
  const idxPlaca = normalized.lastIndexOf("placa");
  const idx = Math.max(idxMatricula, idxPlaca);
  if (idx < 0) return text;
  return text.slice(idx);
}

function normalizeSpelledPlate(text: string): string {
  const map: Record<string, string> = {
    cero: "0", uno: "1", una: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8", nueve: "9",
    a: "A", be: "B", b: "B", ce: "C", c: "C", de: "D", d: "D", e: "E", efe: "F", f: "F", ge: "G", g: "G",
    hache: "H", h: "H", i: "I", jota: "J", j: "J", ka: "K", k: "K", ele: "L", l: "L", eme: "M", m: "M",
    ene: "N", n: "N", enye: "N", eñe: "N", o: "O", pe: "P", p: "P", cu: "Q", q: "Q", erre: "R", r: "R",
    ese: "S", s: "S", te: "T", t: "T", u: "U", uve: "V", v: "V", w: "W", dobleu: "W", equis: "X", x: "X",
    ye: "Y", y: "Y", zeta: "Z", z: "Z", guion: "", guionbajo: "", barra: "", espacio: "",
  };
  const source = extractPlateSpeechSegment(text);
  return normalizeText(source)
    .replace(/[^a-z0-9ñ\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      if (map[token] !== undefined) return map[token];
      if (/^\d+$/.test(token)) return token;
      if (/^[a-z]{1,3}$/.test(token)) return token.toUpperCase();
      if (/^[a-z0-9]{4,10}$/.test(token)) return token.toUpperCase();
      return "";
    })
    .join("");
}

function parseDurationFromVoice(text: string): number | null {
  const normalized = normalizeText(text);
  const m = normalized.match(/(\d{2,3})\s*(min|minutos|minuto|hora|horas)/);
  if (!m) {
    const onlyNumber = normalized.match(/\b(30|60|90|120|180)\b/);
    if (!onlyNumber) return null;
    return Number(onlyNumber[1]);
  }
  const v = Number(m[1]);
  if (!Number.isFinite(v)) return null;
  const mins = m[2].startsWith("hora") ? v * 60 : v;
  const allowed = [30, 60, 90, 120, 180];
  return allowed.includes(mins) ? mins : null;
}

function parseDateFromVoice(text: string, baseDate: string): string | null {
  const n = normalizeText(text);
  if (n.includes("pasado manana")) return addDaysYmd(baseDate, 2);
  if (n.includes("manana")) return addDaysYmd(baseDate, 1);
  if (n.includes("hoy")) return baseDate;
  const m = text.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/);
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yy = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : new Date().getFullYear();
  if (!dd || !mm || mm > 12 || dd > 31) return null;
  const d = new Date(Date.UTC(yy, mm - 1, dd, 12, 0, 0));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function parseNameFromVoice(text: string): string {
  const m = text.match(/(?:nombre|cliente)\s*(?:es|:)?\s*([A-Za-zÁÉÍÓÚÑáéíóúñ\s]{3,70})/i);
  return cleanSpaces(m?.[1] ?? text);
}

function parsePhoneFromVoice(text: string): string | null {
  const m = text.match(/(\+?\d[\d\s-]{7,}\d)/);
  if (!m?.[1]) return null;
  const normalized = m[1].replace(/[^\d+]/g, "");
  return normalized.length >= 9 ? normalized : null;
}

function parsePlateFromVoice(text: string): string | null {
  const source = extractPlateSpeechSegment(text);
  const m = source.match(/\b([0-9]{4}\s*[A-Z]{3}|[A-Z]{1,2}\s*[0-9]{3,4}\s*[A-Z]{1,3})\b/i);
  if (m?.[1]) return m[1].replace(/[^A-Z0-9]/gi, "").toUpperCase();

  const directChunks = (source.toUpperCase().match(/[A-Z0-9]+/g) ?? [])
    .map((chunk) => chunk.replace(/[^A-Z0-9]/g, ""))
    .filter(Boolean);

  const candidates: string[] = [];
  for (let i = 0; i < directChunks.length; i += 1) {
    const one = directChunks[i];
    if (one) candidates.push(one);
    const two = `${directChunks[i] ?? ""}${directChunks[i + 1] ?? ""}`;
    if (two) candidates.push(two);
    const three = `${directChunks[i] ?? ""}${directChunks[i + 1] ?? ""}${directChunks[i + 2] ?? ""}`;
    if (three) candidates.push(three);
  }

  const raw = normalizeSpelledPlate(source);
  candidates.push(raw);

  for (const candidate of candidates) {
    if (!candidate) continue;
    const modern = candidate.match(/(\d{4}[A-Z]{3})/);
    if (modern?.[1]) return modern[1];
    const legacy = candidate.match(/([A-Z]{1,2}\d{3,4}[A-Z]{1,3})/);
    if (legacy?.[1]) return legacy[1];
    const generic = candidate.match(/([A-Z0-9]{5,10})/);
    if (generic?.[1] && /[A-Z]/.test(generic[1]) && /\d/.test(generic[1])) return generic[1];
  }

  const modern = raw.match(/(\d{4}[A-Z]{3})/);
  if (modern?.[1]) return modern[1];
  const legacy = raw.match(/([A-Z]{1,2}\d{3,4}[A-Z]{1,3})/);
  if (legacy?.[1]) return legacy[1];
  return null;
}

function parseWorkTypeFromVoice(text: string): string {
  const m = text.match(/(?:trabajo|servicio|motivo|aver[ií]a|incidencia)\s*(?:es|:)?\s*([A-Za-zÁÉÍÓÚÑáéíóúñ0-9\s.,-]{3,120})/i);
  return cleanSpaces(m?.[1] ?? text);
}

function parseTimeFromVoice(text: string): { hour: number; minute: number } | null {
  const m = text.match(/(\d{1,2})(?:[:h\. ](\d{2}))?/i);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function formatSlotTime(iso: string) {
  return new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

function hasTechnicianSlots(t: AvailabilityTechnicianDay) {
  return t.slots.morning.length + t.slots.afternoon.length > 0;
}

function isAffirmative(text: string) {
  const n = normalizeText(text);
  return n.includes("confirm") || n === "si" || n === "sí" || n === "ok" || n.includes("guardar");
}

function isNegative(text: string) {
  const n = normalizeText(text);
  return n.includes("no") || n.includes("cancel");
}

function speechErrorMessage(code?: string) {
  if (code === "not-allowed" || code === "service-not-allowed") {
    return "El micrófono está bloqueado. Actívalo y vuelve a probar.";
  }
  if (code === "audio-capture") {
    return "No encuentro ningún micrófono.";
  }
  if (code === "no-speech") {
    return "No he oído nada. Habla más cerca del micrófono.";
  }
  if (code === "network") {
    return "Se ha cortado la conexión mientras escuchaba.";
  }
  if (code === "aborted") {
    return "La escucha se ha detenido.";
  }
  return "No he podido entender bien el audio.";
}

export default function CitasAsistentePage() {
  const { hasRole } = useSession();
  const canCreate = hasRole("Administración") || hasRole("Oficina");

  const [step, setStep] = useState(1);
  const [voiceStep, setVoiceStep] = useState<VoiceWizardStep>("NAME");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [plate, setPlate] = useState("");
  const [workType, setWorkType] = useState("Revisión tacógrafo");
  const [notes, setNotes] = useState("");
  const [duration, setDuration] = useState(60);

  const [selectedDate, setSelectedDate] = useState(todayLocalYmd());
  const [technicians, setTechnicians] = useState<AvailabilityTechnicianDay[]>([]);
  const [selectedTechId, setSelectedTechId] = useState("");
  const [rangeDays, setRangeDays] = useState<AvailabilityDayDetail[]>([]);
  const [dayDetail, setDayDetail] = useState<AvailabilityDayDetail | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<{ startAt: string; endAt: string } | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [lastWhatsappUrl, setLastWhatsappUrl] = useState("");

  const [voiceSupported, setVoiceSupported] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceArmed, setVoiceArmed] = useState(false);
  const [voiceText, setVoiceText] = useState("");
  const [voiceStatus, setVoiceStatus] = useState("");
  const [voiceMode, setVoiceMode] = useState(true);
  const [handsFreeMode, setHandsFreeMode] = useState(true);
  const [recognition, setRecognition] = useState<SpeechRecognitionLike | null>(null);
  const applyVoiceStepRef = useRef<(text: string) => Promise<void> | void>(() => {});
  const committedVoiceRef = useRef("");
  const turnFinalRef = useRef("");
  const turnInterimRef = useRef("");
  const autoListenTimerRef = useRef<number | null>(null);
  const [flowStartedAt] = useState(Date.now());

  const hasClientData = name.trim().length > 1 && phone.trim().length > 6;
  const availableTechnicians = useMemo(
    () => technicians.filter((t) => hasTechnicianSlots(t) && t.dayStatus !== "RED"),
    [technicians],
  );
  const selectedTechnician = useMemo(
    () => technicians.find((t) => t.technicianId === selectedTechId) ?? null,
    [technicians, selectedTechId],
  );
  const allDaySlots = useMemo(
    () => [...(dayDetail?.morningSlots ?? []), ...(dayDetail?.afternoonSlots ?? [])],
    [dayDetail],
  );
  const daySlotsSpeech = useMemo(() => {
    if (allDaySlots.length === 0) return "";
    const labels = allDaySlots.slice(0, 10).map((slot) => formatSlotTime(slot.startAt));
    if (allDaySlots.length > 10) labels.push("y más");
    return labels.join(", ");
  }, [allDaySlots]);

  const assistantPrompt = useMemo(() => {
    if (voiceStep === "NAME") return "Asistente: Nombre y apellidos del cliente.";
    if (voiceStep === "PLATE") return "Asistente: Matrícula del vehículo. Puedes decir sin matrícula.";
    if (voiceStep === "PHONE") return "Asistente: Teléfono del cliente.";
    if (voiceStep === "WORK") return "Asistente: Motivo del trabajo.";
    if (voiceStep === "DURATION") return "Asistente: Duración estimada en minutos. Ejemplo: 60 minutos.";
    if (voiceStep === "DATE") return "Asistente: Día de la cita. Puedes decir hoy, mañana o fecha 12/03.";
    if (voiceStep === "TECHNICIAN") {
      if (availableTechnicians.length === 0) {
        return `Asistente: No hay técnicos disponibles para ${selectedDate}. Di otra fecha.`;
      }
      return `Asistente: Técnicos disponibles para ${selectedDate}: ${availableTechnicians.map((t) => t.name).join(", ")}. ¿A quién asignamos?`;
    }
    if (voiceStep === "TIME") {
      if (!selectedTechnician) return "Asistente: Selecciona técnico.";
      if (allDaySlots.length === 0) {
        return `Asistente: ${selectedTechnician.name} no tiene huecos ese día. Elige otro técnico o fecha.`;
      }
      return `Asistente: Horas disponibles de ${selectedTechnician.name}: ${daySlotsSpeech}. ¿Qué hora reservamos?`;
    }
    if (voiceStep === "CONFIRM") {
      const summary = selectedSlot ? new Date(selectedSlot.startAt).toLocaleString("es-ES") : "sin hora";
      return `Asistente: Resumen. Cliente ${name}, matrícula ${plate || "sin matrícula"}, técnico ${selectedTechnician?.name ?? "-"}, ${summary}. ¿Confirmar cita?`;
    }
    return "Asistente: Cita creada correctamente.";
  }, [voiceStep, availableTechnicians, selectedDate, selectedTechnician, allDaySlots.length, daySlotsSpeech, selectedSlot, name, plate]);

  function speak(text: string) {
    if (!voiceMode || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    if (autoListenTimerRef.current) {
      window.clearTimeout(autoListenTimerRef.current);
      autoListenTimerRef.current = null;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "es-ES";
    utter.rate = 1;
    utter.onstart = () => {
      setIsSpeaking(true);
      recognition?.stop();
      setIsListening(false);
    };
    utter.onend = () => {
      setIsSpeaking(false);
      if (handsFreeMode && voiceSupported && voiceStep !== "DONE") {
        autoListenTimerRef.current = window.setTimeout(() => {
          void startListening();
        }, 900);
      }
    };
    synth.speak(utter);
  }

  async function loadTechniciansForDate(date: string): Promise<AvailabilityTechnicianDay[]> {
    setLoading(true);
    setError("");
    try {
      const rows = await getTechniciansAvailabilityByDate({
        date,
        durationMinutes: duration,
      });
      setTechnicians(rows);
      if (!selectedTechId && rows[0]) setSelectedTechId(rows[0].technicianId);
      return rows;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar técnicos");
      setTechnicians([]);
      return [];
    } finally {
      setLoading(false);
    }
  }

  async function loadRangeForTech(techId: string, fromDate: string): Promise<AvailabilityDayDetail[]> {
    setLoading(true);
    setError("");
    try {
      const toDate = addDaysYmd(fromDate, 6);
      const days = await getTechnicianAvailabilityRange({
        technicianId: techId,
        from: fromDate,
        to: toDate,
        durationMinutes: duration,
      });
      setRangeDays(days);
      return days;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar disponibilidad por días");
      setRangeDays([]);
      return [];
    } finally {
      setLoading(false);
    }
  }

  async function pickDay(date: string, techId: string = selectedTechId): Promise<AvailabilityDayDetail | null> {
    if (!techId) return null;
    setSelectedDate(date);
    setSelectedSlot(null);
    setLoading(true);
    setError("");
    try {
      const days = await getTechnicianAvailabilityRange({
        technicianId: techId,
        from: date,
        to: date,
        durationMinutes: duration,
      });
      const detail = days[0] ?? null;
      setDayDetail(detail);
      setStep(4);
      setVoiceStep("TIME");
      return detail;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar horas del día");
      setDayDetail(null);
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function confirmAppointment() {
    if (!selectedSlot || !selectedTechId || !hasClientData) return;
    setSaving(true);
    setError("");
    setOkMsg("");
    setLastWhatsappUrl("");
    try {
      const res = await createAppointment({
        client: { name: name.trim(), phone: phone.trim() },
        vehicle: { plate: plate.trim() || undefined },
        technicianId: selectedTechId,
        startAt: selectedSlot.startAt,
        endAt: selectedSlot.endAt,
        durationMinutes: duration,
        workType: workType.trim(),
        notes: notes.trim() || undefined,
      });
      setOkMsg(`Cita confirmada (OT #${res.workOrder.id}).`);
      if (res.googleCalendar?.enabled && res.googleCalendar.synced) {
        setOkMsg((prev) => `${prev} Google Calendar sincronizado.`);
      } else if (res.googleCalendar?.enabled && !res.googleCalendar.synced) {
        setError(`La cita se guardó, pero Google Calendar falló: ${res.googleCalendar.error ?? "error desconocido"}`);
      }
      if (!res.whatsappAutoSent && res.whatsappUrl) {
        setLastWhatsappUrl(res.whatsappUrl);
        window.open(res.whatsappUrl, "_blank", "noopener,noreferrer");
      }
      setStep(6);
      setVoiceStep("DONE");
      trackUxEvent({
        name: "appointment_create",
        role: "Oficina",
        ok: true,
        durationMs: Date.now() - flowStartedAt,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo confirmar la cita");
      trackUxEvent({ name: "appointment_create", role: "Oficina", ok: false });
    } finally {
      setSaving(false);
    }
  }

  const applyVoiceStep = useCallback(async (text: string) => {
    const t = text.trim();
    if (!t) return;
    const n = normalizeText(t);
    setError("");
    setNotes((prev) => (prev ? `${prev}\n[Audio] ${t}` : `[Audio] ${t}`));

    if (voiceStep === "NAME") {
      const parsed = parseNameFromVoice(t);
      if (parsed.length < 3) {
        setVoiceStatus("No entendí el nombre. Repítelo con nombre y apellidos.");
        return;
      }
      setName(parsed);
      setStep(1);
      setVoiceStep("PLATE");
      setVoiceStatus(`Nombre guardado: ${parsed}.`);
      return;
    }

    if (voiceStep === "PLATE") {
      if (n.includes("sin matricula") || n.includes("sin placa") || n.includes("no tengo matricula")) {
        setPlate("");
        setVoiceStep("PHONE");
        setVoiceStatus("Matrícula vacía guardada.");
        return;
      }
      const parsed = parsePlateFromVoice(t);
      if (!parsed) {
        setVoiceStatus("No entendí la matrícula. Ejemplo: 1234 ABC.");
        return;
      }
      setPlate(parsed);
      setStep(1);
      setVoiceStep("PHONE");
      setVoiceStatus(`Matrícula guardada: ${parsed}.`);
      return;
    }

    if (voiceStep === "PHONE") {
      const parsed = parsePhoneFromVoice(t);
      if (!parsed) {
        setVoiceStatus("No entendí el teléfono. Dilo completo con prefijo si aplica.");
        return;
      }
      setPhone(parsed);
      setStep(1);
      setVoiceStep("WORK");
      setVoiceStatus(`Teléfono guardado: ${parsed}.`);
      return;
    }

    if (voiceStep === "WORK") {
      const parsed = parseWorkTypeFromVoice(t);
      if (parsed.length < 3) {
        setVoiceStatus("No entendí el motivo. Dime el trabajo a realizar.");
        return;
      }
      setWorkType(parsed);
      setStep(1);
      setVoiceStep("DURATION");
      setVoiceStatus(`Motivo guardado: ${parsed}.`);
      return;
    }

    if (voiceStep === "DURATION") {
      const parsed = parseDurationFromVoice(t);
      if (!parsed) {
        setVoiceStatus("Duración no válida. Usa 30, 60, 90, 120 o 180 minutos.");
        return;
      }
      setDuration(parsed);
      setStep(1);
      setVoiceStep("DATE");
      setVoiceStatus(`Duración guardada: ${parsed} minutos.`);
      return;
    }

    if (voiceStep === "DATE") {
      const parsedDate = parseDateFromVoice(t, todayLocalYmd());
      if (!parsedDate) {
        setVoiceStatus("No entendí la fecha. Dila como hoy, mañana o 12/03.");
        return;
      }
      setSelectedDate(parsedDate);
      setSelectedTechId("");
      setDayDetail(null);
      setSelectedSlot(null);
      const rows = await loadTechniciansForDate(parsedDate);
      const available = rows.filter((row) => hasTechnicianSlots(row) && row.dayStatus !== "RED");
      if (available.length === 0) {
        setVoiceStatus(`No hay técnicos disponibles el ${parsedDate}. Elige otra fecha.`);
        return;
      }
      setStep(2);
      setVoiceStep("TECHNICIAN");
      setVoiceStatus(`Fecha guardada: ${parsedDate}.`);
      return;
    }

    if (voiceStep === "TECHNICIAN") {
      const source = availableTechnicians.length > 0 ? availableTechnicians : technicians;
      if (source.length === 0) {
        setVoiceStep("DATE");
        setStep(1);
        setVoiceStatus("No tengo técnicos para esa fecha. Elige otra fecha.");
        return;
      }
      const picked = source.find((row) => {
        const normalizedName = normalizeText(row.name);
        return normalizedName.includes(n) || n.includes(normalizedName);
      });
      if (!picked) {
        setVoiceStatus(`No encontré ese técnico. Disponibles: ${source.map((row) => row.name).join(", ")}.`);
        return;
      }
      setSelectedTechId(picked.technicianId);
      setStep(3);
      const detail = await pickDay(selectedDate, picked.technicianId);
      const slots = [...(detail?.morningSlots ?? []), ...(detail?.afternoonSlots ?? [])];
      if (!detail || slots.length === 0) {
        setVoiceStatus(`${picked.name} no tiene huecos ese día. Elige otro técnico o otra fecha.`);
        setVoiceStep("TECHNICIAN");
        setStep(2);
        return;
      }
      setStep(4);
      setVoiceStep("TIME");
      setVoiceStatus(`Técnico guardado: ${picked.name}.`);
      return;
    }

    if (voiceStep === "TIME") {
      const parsed = parseTimeFromVoice(t);
      if (!parsed) {
        setVoiceStatus("No entendí la hora. Dila como 10:30.");
        return;
      }
      const picked = allDaySlots.find((s) => {
        const d = new Date(s.startAt);
        return d.getHours() === parsed.hour && d.getMinutes() === parsed.minute;
      });
      if (!picked) {
        setVoiceStatus(`Esa hora no está libre. Horas disponibles: ${daySlotsSpeech || "sin huecos"}.`);
        return;
      }
      setSelectedSlot(picked);
      setStep(5);
      setVoiceStep("CONFIRM");
      setVoiceStatus(`Hora guardada: ${formatSlotTime(picked.startAt)}.`);
      return;
    }

    if (voiceStep === "CONFIRM") {
      if (isAffirmative(n)) {
        await confirmAppointment();
        return;
      }
      if (isNegative(n)) {
        setVoiceStep("TIME");
        setStep(4);
        setVoiceStatus("Cita no confirmada. Elige otra hora.");
        return;
      }
      setVoiceStatus("Indica confirmar o cancelar.");
    }
  }, [
    voiceStep,
    technicians,
    availableTechnicians,
    selectedDate,
    daySlotsSpeech,
    allDaySlots,
    loadTechniciansForDate,
    pickDay,
  ]);

  async function ensureMicrophonePermission() {
    if (typeof navigator === "undefined") return false;
    if (!navigator.mediaDevices?.getUserMedia) return true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      return true;
    } catch {
      return false;
    }
  }

  async function activateHandsFree() {
    const ok = await ensureMicrophonePermission();
    if (!ok) {
      setVoiceArmed(false);
      setVoiceStatus("Micrófono bloqueado. Permítelo en el navegador y pulsa 'Activar manos libres'.");
      return;
    }
    setVoiceArmed(true);
    setVoiceStatus("Asistente manos libres activo.");
    if (!isSpeaking && !isListening && voiceMode) {
      speak(assistantPrompt);
    }
  }

  async function startListening() {
    if (!voiceSupported || !recognition || isSpeaking) return;
    if (isListening) return;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const synth = window.speechSynthesis;
      if (synth.speaking || synth.pending) {
        if (handsFreeMode && voiceSupported && voiceStep !== "DONE") {
          if (autoListenTimerRef.current) {
            window.clearTimeout(autoListenTimerRef.current);
          }
          autoListenTimerRef.current = window.setTimeout(() => {
            void startListening();
          }, 350);
        }
        return;
      }
    }
    if (!voiceArmed) {
      const ok = await ensureMicrophonePermission();
      if (!ok) {
        setIsListening(false);
        setVoiceStatus("No se pudo acceder al micrófono. Pulsa 'Activar manos libres'.");
        return;
      }
      setVoiceArmed(true);
    }
    turnFinalRef.current = "";
    turnInterimRef.current = "";
    setVoiceStatus("Escuchando respuesta...");
    setIsListening(true);
    try {
      recognition.start();
    } catch (e) {
      setIsListening(false);
      setVoiceStatus(e instanceof Error ? e.message : "No se pudo iniciar el reconocimiento.");
    }
  }

  function stopListening() {
    recognition?.stop();
    setIsListening(false);
    setVoiceStatus("Escucha detenida.");
  }

  useEffect(() => {
    applyVoiceStepRef.current = applyVoiceStep;
  }, [applyVoiceStep]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const ctor = (window as Window & { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition
      ?? (window as Window & { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor }).webkitSpeechRecognition;
    if (!ctor) {
      setVoiceSupported(false);
      return;
    }
    const recog = new ctor();
    recog.lang = "es-ES";
    recog.continuous = false;
    recog.interimResults = true;
    recog.maxAlternatives = 1;
    recog.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const chunk = cleanSpaces(event.results[i][0].transcript ?? "");
        if (!chunk) continue;
        if (event.results[i].isFinal) {
          turnFinalRef.current = cleanSpaces(`${turnFinalRef.current} ${chunk}`);
        } else {
          interim = cleanSpaces(`${interim} ${chunk}`);
        }
      }
      turnInterimRef.current = interim;
      const preview = cleanSpaces(`${turnFinalRef.current} ${turnInterimRef.current}`);
      setVoiceText(preview);
    };
    recog.onerror = (event) => {
      setIsListening(false);
      if (event.error === "not-allowed") {
        setVoiceStatus("El navegador bloqueó el micro. Pulsa 'Activar manos libres' para reactivar.");
        setVoiceArmed(false);
      } else {
        setVoiceStatus(speechErrorMessage(event.error));
      }
    };
    recog.onend = () => {
      setIsListening(false);
      const answer = cleanSpaces(turnFinalRef.current || turnInterimRef.current);
      turnFinalRef.current = "";
      turnInterimRef.current = "";
      if (answer) {
        committedVoiceRef.current = cleanSpaces(`${committedVoiceRef.current} ${answer}`);
        setVoiceText(answer);
        void applyVoiceStepRef.current(answer);
      } else {
        setVoiceText("");
      }
      if (handsFreeMode && voiceSupported && voiceStep !== "DONE") {
        if (autoListenTimerRef.current) {
          window.clearTimeout(autoListenTimerRef.current);
        }
        autoListenTimerRef.current = window.setTimeout(() => {
          void startListening();
        }, 450);
      }
    };
    setRecognition(recog);
    setVoiceSupported(true);
    return () => {
      recog.stop();
      if (autoListenTimerRef.current) {
        window.clearTimeout(autoListenTimerRef.current);
        autoListenTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (step >= 2) void loadTechniciansForDate(selectedDate);
  }, [duration, step, selectedDate]);

  useEffect(() => {
    if (step >= 3 && selectedTechId) void loadRangeForTech(selectedTechId, selectedDate);
  }, [selectedTechId, selectedDate, duration, step]);

  useEffect(() => {
    speak(assistantPrompt);
  }, [assistantPrompt]);

  useEffect(() => {
    if (!voiceSupported || !recognition || voiceArmed || !handsFreeMode) return;
    void activateHandsFree();
  }, [voiceSupported, recognition, voiceArmed, handsFreeMode]);

  useEffect(() => {
    if (!voiceSupported || !handsFreeMode || voiceStep === "DONE") return;
    if (isListening || isSpeaking) return;
    if (autoListenTimerRef.current) {
      window.clearTimeout(autoListenTimerRef.current);
    }
    autoListenTimerRef.current = window.setTimeout(() => {
      void startListening();
    }, 700);
  }, [assistantPrompt, voiceSupported, handsFreeMode, voiceStep, isListening, isSpeaking]);

  const summaryRows: Array<[string, string]> = [
    ["Cliente", name],
    ["Teléfono", phone],
    ["Matrícula", plate || "-"],
    ["Trabajo", workType],
    ["Duración", `${duration} min`],
    ["Técnico", selectedTechnician?.name ?? "-"],
    ["Día y hora", selectedSlot ? new Date(selectedSlot.startAt).toLocaleString("es-ES", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "-"],
  ];

  return (
    <Shell back="/calendario">
      <PageHeader
        title="Asistente de cita"
        subtitle="Crea la cita por voz o paso a paso."
        right={<Link href="/citas/nueva" className="shrink-0 rounded-lg border border-slate-400 px-3 py-2 text-[16px] font-bold text-[#0f2a44] hover:bg-slate-50">Modo normal</Link>}
      />

      {/* Voz */}
      <div className="rounded-xl border border-slate-300 p-4">
        <p className="flex items-start gap-3 text-[18px] font-semibold text-[#0f2a44]">
          <MicIcon className={`mt-0.5 h-6 w-6 shrink-0 ${isListening ? "animate-pulse text-red-600" : ""}`} />
          <span>{assistantPrompt}</span>
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" kind="outline" size="sm" onClick={() => void activateHandsFree()} disabled={!voiceSupported || voiceArmed}>
            {voiceArmed ? "Manos libres activo" : "Activar manos libres"}
          </Button>
          <Button type="button" kind="outline" size="sm" onClick={() => stopListening()} disabled={!isListening}>
            Detener escucha
          </Button>
          <Button type="button" kind="outline" size="sm" onClick={() => setVoiceMode((v) => !v)} aria-pressed={voiceMode}>
            Voz asistente: {voiceMode ? "ON" : "OFF"}
          </Button>
          <Button type="button" kind="outline" size="sm" onClick={() => setHandsFreeMode((v) => !v)} aria-pressed={handsFreeMode}>
            Manos libres: {handsFreeMode ? "ON" : "OFF"}
          </Button>
          <Button type="button" kind="ghost" size="sm" onClick={() => setVoiceText("")}>
            Limpiar texto
          </Button>
        </div>
        <div className="mt-4">
          <Field label="Lo que he oído">
            <textarea className={inputCls} rows={2} value={voiceText} onChange={(e) => setVoiceText(e.target.value)} placeholder={voiceSupported ? "Transcripción de voz..." : "Navegador sin reconocimiento de voz"} />
          </Field>
        </div>
        {voiceStatus && <p className="mt-2 text-[15px] text-slate-600">{voiceStatus}</p>}
      </div>

      {!canCreate ? (
        <div className="mt-6"><Msg tone="warn">No tienes permiso para crear citas.</Msg></div>
      ) : (
        <>
          <SectionHeader
            title={["Cliente y trabajo", "Técnico", "Día", "Hora", "Resumen", "Cita creada"][step - 1] ?? ""}
            right={step <= 5 ? `Paso ${step} de 5` : undefined}
          />
          <div className="mt-4">
            {step === 1 && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Nombre del cliente *">
                  <input className={inputCls} placeholder="Nombre y apellidos" value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label="Teléfono *">
                  <input className={inputCls} placeholder="Número de contacto" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
                </Field>
                <Field label="Matrícula">
                  <input className={`${inputCls} uppercase`} placeholder="1234-ABC" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} />
                </Field>
                <Field label="Duración">
                  <select className={inputCls} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                    <option value={30}>30 min</option>
                    <option value={60}>60 min</option>
                    <option value={90}>90 min</option>
                    <option value={120}>120 min</option>
                    <option value={180}>180 min</option>
                  </select>
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Motivo / trabajo *">
                    <input className={inputCls} placeholder="Revisión tacógrafo" value={workType} onChange={(e) => setWorkType(e.target.value)} />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Notas (opcional)">
                    <textarea className={inputCls} rows={3} placeholder="Notas opcionales" value={notes} onChange={(e) => setNotes(e.target.value)} />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Button
                    type="button"
                    full
                    size="lg"
                    onClick={() => {
                      setStep(2);
                      setVoiceStep("TECHNICIAN");
                    }}
                    disabled={!hasClientData || workType.trim().length < 3}
                  >
                    Continuar: elegir técnico
                  </Button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div>
                <Field label="Día a partir del que buscar">
                  <input type="date" className={inputCls} value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} />
                </Field>
                <div className="mt-4 space-y-2">
                  {loading && <p className="text-[17px] text-slate-500">Cargando técnicos…</p>}
                  {technicians.map((t) => (
                    <ChoiceRow
                      key={t.technicianId}
                      title={t.name}
                      status={t.dayStatus}
                      selected={selectedTechId === t.technicianId}
                      onClick={() => {
                        setSelectedTechId(t.technicianId);
                        setStep(3);
                        setVoiceStep("DATE");
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            {step === 3 && (
              <div>
                <p className="text-[17px] text-slate-600">Próximos 7 días de {selectedTechnician?.name ?? "este técnico"}. Toca un día.</p>
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {rangeDays.map((d) => (
                    <ChoiceRow
                      key={d.date}
                      title={new Date(`${d.date}T12:00:00`).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "short" })}
                      status={d.status}
                      selected={d.date === selectedDate && !!dayDetail}
                      onClick={() => void pickDay(d.date)}
                    />
                  ))}
                </div>
              </div>
            )}

            {step === 4 && (
              <div>
                <SlotPicker morning={dayDetail?.morningSlots ?? []} afternoon={dayDetail?.afternoonSlots ?? []} selected={selectedSlot} onPick={setSelectedSlot} />
                <div className="mt-6">
                  <Button
                    type="button"
                    full
                    size="lg"
                    onClick={() => {
                      setStep(5);
                      setVoiceStep("CONFIRM");
                    }}
                    disabled={!selectedSlot}
                  >
                    Continuar: ver resumen
                  </Button>
                </div>
              </div>
            )}

            {step === 5 && (
              <div>
                <div>
                  {summaryRows.map(([label, value]) => (
                    <div key={label} className="flex items-baseline gap-3 border-b border-slate-200 py-3.5">
                      <span className="w-28 shrink-0 text-[16px] text-slate-600">{label}</span>
                      <span className="min-w-0 flex-1 break-words text-[18px] font-bold text-[#0f2a44]">{value}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-6">
                  <Button type="button" full size="lg" icon="calendar" onClick={() => void confirmAppointment()} disabled={saving || !selectedSlot}>
                    {saving ? "Confirmando…" : "Confirmar cita"}
                  </Button>
                </div>
              </div>
            )}

            {step === 6 && okMsg && (
              <div className="space-y-3">
                <Msg tone="ok">{okMsg}</Msg>
                {lastWhatsappUrl && (
                  <a href={lastWhatsappUrl} target="_blank" rel="noreferrer" className="flex w-full items-center justify-center gap-2 rounded-xl border border-green-600 bg-white px-5 py-3 text-[18px] font-bold text-green-700 hover:bg-green-50">
                    <I name="whatsapp" className="h-5 w-5" strokeWidth={2.2} />
                    Abrir WhatsApp manualmente
                  </a>
                )}
                <Link href="/citas/nueva" className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-400 bg-white px-5 py-3 text-[18px] font-bold text-[#0f2a44] hover:bg-slate-50">
                  <I name="plus" className="h-5 w-5" strokeWidth={2.2} />
                  Crear otra cita
                </Link>
              </div>
            )}

            {error && <div className="mt-4"><Msg tone="error">{error}</Msg></div>}
          </div>
        </>
      )}
    </Shell>
  );
}
