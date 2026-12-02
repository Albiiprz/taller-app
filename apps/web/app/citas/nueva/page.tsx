'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Field, I, inputCls, PageHeader, SectionHeader, Sheet, Shell } from "../../components/ds";
import { useSession } from "../../components/useSession";
import { TRABAJOS_ID, TrabajosSugeridos } from "../../components/TrabajosSugeridos";
import { AvisoTelefono, ChoiceRow, CloseIcon, fichasConTelefono, Msg, SlotPicker, StatusText } from "./parts";
import {
  createAppointment,
  createAppointmentDraft,
  getClient,
  getTechnicianAvailabilityRange,
  getTechniciansAvailabilityByDate,
  searchClients,
  type AvailabilityTechnicianDay,
  type ClientSummary,
} from "../../core/ordersApi";
import { trackUxEvent } from "../../core/uxMetrics";
type Ficha = { id?: number; newClient?: boolean };
type QuickHistoryItem = { name: string; phone: string; plate: string; email?: string; company?: string };
const QUICK_HISTORY_KEY = "taller_quick_clients_v1";

function todayLocalYmd(): string {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function NuevaCitaForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { hasRole, activeUser } = useSession();
  const canCreate = hasRole("Administración") || hasRole("Oficina");
  const activeRole = activeUser?.roles?.[0] ?? "Oficina";

  const [name, setName] = useState(() => searchParams.get("nombre") ?? "");
  const [phone, setPhone] = useState(() => searchParams.get("telefono") ?? "");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [plate, setPlate] = useState(() => searchParams.get("matricula") ?? "");
  const [vin, setVin] = useState("");
  const [model, setModel] = useState("");
  const [workType, setWorkType] = useState(() => searchParams.get("trabajo") ?? "Revisión tacógrafo");
  const [notes, setNotes] = useState(() => searchParams.get("notas") ?? "");
  const [duration, setDuration] = useState(60);
  const [date, setDate] = useState(() => searchParams.get("fecha") ?? todayLocalYmd());
  const [technicians, setTechnicians] = useState<AvailabilityTechnicianDay[]>([]);
  const [selectedTechId, setSelectedTechId] = useState("");
  const [dayStatus, setDayStatus] = useState<"GREEN" | "YELLOW" | "RED">("RED");
  const [morningSlots, setMorningSlots] = useState<Array<{ startAt: string; endAt: string }>>([]);
  const [afternoonSlots, setAfternoonSlots] = useState<Array<{ startAt: string; endAt: string }>>([]);
  const [selectedSlot, setSelectedSlot] = useState<{ startAt: string; endAt: string } | null>(null);
  // Si se viene desde un hueco del calendario: persona y hora ya elegidas.
  const wantedTech = useRef(searchParams.get("tecnico"));
  const wantedTime = useRef(searchParams.get("hora"));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [lastWhatsappUrl, setLastWhatsappUrl] = useState("");
  const [formStartedAt] = useState(Date.now());
  const [quickHistory, setQuickHistory] = useState<QuickHistoryItem[]>([]);
  const [clientSuggestions, setClientSuggestions] = useState<ClientSummary[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  /** Ficha elegida de la lista. Si después se cambia el nombre o el teléfono a mano, deja de valer. */
  const [clientId, setClientId] = useState<number | undefined>(undefined);
  const [aviso, setAviso] = useState<{ otras: ClientSummary[]; seguir: (c: Ficha) => void } | null>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Vehículos del cliente elegido (puede tener varios): se ofrecen para escoger. */
  const [clientVehicles, setClientVehicles] = useState<Array<{ plate: string; model: string | null }>>([]);
  /** Lista que sale al escribir la matrícula. */
  const [plateSuggestions, setPlateSuggestions] = useState<Array<{ plate: string; model?: string | null; client?: ClientSummary }>>([]);
  const [showPlateSuggestions, setShowPlateSuggestions] = useState(false);
  const plateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [plateScanOpen, setPlateScanOpen] = useState(false);
  const [plateScanError, setPlateScanError] = useState("");
  const [plateScanMessage, setPlateScanMessage] = useState("");
  const plateVideoRef = useRef<HTMLVideoElement | null>(null);
  const plateStreamRef = useRef<MediaStream | null>(null);
  const plateScanTimerRef = useRef<number | null>(null);

  const hasClient = name.trim().length > 1 && phone.trim().length > 5;
  const canDraft = canCreate && Boolean(name.trim() || phone.trim() || plate.trim() || workType.trim() || notes.trim());
  const canSave = canCreate && hasClient && !!selectedTechId && !!selectedSlot && workType.trim().length > 2;

  useEffect(() => {
    const raw = localStorage.getItem(QUICK_HISTORY_KEY);
    if (!raw) return;
    try {
      const rows = JSON.parse(raw) as QuickHistoryItem[];
      if (Array.isArray(rows)) setQuickHistory(rows);
    } catch {
      // ignore parse errors
    }
  }, []);

  useEffect(() => {
    return () => { stopPlateScan(); };
  }, []);

  useEffect(() => {
    if (!name.trim()) return;
    const match = quickHistory.find((row) => row.name.toLowerCase() === name.trim().toLowerCase());
    if (!match) return;
    if (!phone.trim() && match.phone) setPhone(match.phone);
    if (!email.trim() && match.email) setEmail(match.email);
    if (!company.trim() && match.company) setCompany(match.company);
    if (!plate.trim() && match.plate && clientVehicles.length <= 1) setPlate(match.plate);
  }, [name, quickHistory, phone, email, company, plate, clientVehicles.length]);

  function handleNameChange(val: string) {
    setName(val);
    setClientId(undefined);
    setClientVehicles([]);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (val.trim().length < 2) { setClientSuggestions([]); setShowSuggestions(false); return; }
    searchTimerRef.current = setTimeout(async () => {
      try {
        const results = await searchClients(val);
        setClientSuggestions(results);
        setShowSuggestions(results.length > 0);
      } catch { /* silencioso */ }
    }, 300);
  }

  function fillClient(c: ClientSummary) {
    setClientId(c.id);
    setName(c.name);
    if (c.phone) setPhone(c.phone);
    if (c.email) setEmail(c.email);
    if (c.company) setCompany(c.company);
  }

  function applyClientSuggestion(c: ClientSummary) {
    fillClient(c);
    setShowSuggestions(false);
    setClientSuggestions([]);
    // Con un solo vehículo se pone solo; con varios, se ofrecen para escoger.
    setClientVehicles(c.plates.map((p) => ({ plate: p, model: null })));
    if (c.plates.length === 1) {
      setPlate(c.plates[0]!);
      if (c.models[0]) setModel(c.models[0]);
    } else if (c.plates.length > 1) {
      setPlate("");
      setModel("");
    }
    void getClient(c.id)
      .then((d) => { if (d) setClientVehicles(d.vehicles.map((v) => ({ plate: v.plate, model: v.model }))); })
      .catch(() => undefined);
  }

  const normPlate = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

  function choosePlate(sug: { plate: string; model?: string | null; client?: ClientSummary }) {
    setPlate(sug.plate);
    if (sug.model) setModel(sug.model);
    if (sug.client && !name.trim()) fillClient(sug.client);
    setShowPlateSuggestions(false);
  }

  /** Al escribir la matrícula: primero los vehículos del cliente; si no hay cliente, se busca en todos. */
  function handlePlateChange(val: string) {
    const v = val.toUpperCase();
    setPlate(v);
    const n = normPlate(v);
    if (plateTimerRef.current) clearTimeout(plateTimerRef.current);
    if (clientVehicles.length) {
      const list = clientVehicles.filter((x) => !n || normPlate(x.plate).includes(n));
      setPlateSuggestions(list);
      setShowPlateSuggestions(list.length > 0 && !(list.length === 1 && normPlate(list[0]!.plate) === n));
      return;
    }
    if (n.length < 3) { setPlateSuggestions([]); setShowPlateSuggestions(false); return; }
    plateTimerRef.current = setTimeout(async () => {
      try {
        const found = await searchClients(v);
        const list = found.flatMap((c) => c.plates.filter((p) => normPlate(p).includes(n)).map((p) => ({ plate: p, client: c }))).slice(0, 8);
        setPlateSuggestions(list);
        setShowPlateSuggestions(list.length > 0);
      } catch { /* silencioso */ }
    }, 300);
  }

  async function loadAvailability() {
    setError("");
    setLoading(true);
    setSelectedSlot(null);
    setMorningSlots([]);
    setAfternoonSlots([]);
    try {
      const rows = await getTechniciansAvailabilityByDate({ date, durationMinutes: duration });
      setTechnicians(rows);
      if (!selectedTechId && rows[0]) {
        // Desde un hueco del calendario: la persona pedida o, si no, la primera libre a esa hora.
        const freeAt = (r: AvailabilityTechnicianDay) => [...r.slots.morning, ...r.slots.afternoon]
          .some((sl) => new Date(sl.startAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) === wantedTime.current);
        const pick = rows.find((r) => r.technicianId === wantedTech.current) ?? (wantedTime.current ? rows.find(freeAt) : undefined) ?? rows[0];
        setSelectedTechId(pick.technicianId);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude mirar los huecos libres.");
      setTechnicians([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadAvailability(); }, [date, duration]);

  useEffect(() => {
    async function loadTechDay() {
      if (!selectedTechId) return;
      try {
        const days = await getTechnicianAvailabilityRange({
          technicianId: selectedTechId,
          from: date,
          to: date,
          durationMinutes: duration,
        });
        const day = days[0];
        if (!day) return;
        setDayStatus(day.status);
        // Las horas de hoy que ya han pasado no se ofrecen.
        const upcoming = (slot: { startAt: string }) => new Date(slot.startAt).getTime() > Date.now();
        setMorningSlots(day.morningSlots.filter(upcoming));
        setAfternoonSlots(day.afternoonSlots.filter(upcoming));
        if (wantedTime.current) {
          const hora = wantedTime.current;
          wantedTime.current = null;
          const hit = [...day.morningSlots, ...day.afternoonSlots].filter(upcoming)
            .find((s) => new Date(s.startAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) === hora);
          if (hit) setSelectedSlot(hit);
          else setError(`A las ${hora} no hay hueco con esta persona: elige otra hora u otra persona.`);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "No pude cargar las horas libres de ese día.");
        setDayStatus("RED");
        setMorningSlots([]);
        setAfternoonSlots([]);
      }
    }
    void loadTechDay();
  }, [selectedTechId, date, duration]);

  /** Antes de guardar: si el teléfono ya es de otra ficha, se pregunta. */
  async function conFicha(guardar: (c: Ficha) => void) {
    if (clientId !== undefined) return guardar({ id: clientId });
    setSaving(true);
    const { mia, otras } = await fichasConTelefono(phone, name).catch(() => ({ mia: undefined, otras: [] }));
    setSaving(false);
    if (otras.length) setAviso({ otras, seguir: guardar });
    else guardar(mia ? { id: mia.id } : {});
  }

  async function saveAppointment(ficha: Ficha) {
    if (!canSave || !selectedSlot) return;
    setSaving(true);
    setError("");
    setOkMsg("");
    setLastWhatsappUrl("");
    try {
      const res = await createAppointment({
        client: { ...ficha, name: name.trim(), phone: phone.trim(), email: email.trim() || undefined, company: company.trim() || undefined },
        vehicle: { plate: plate.trim() || undefined, vin: vin.trim() || undefined, model: model.trim() || undefined, notes: notes.trim() || undefined },
        technicianId: selectedTechId,
        startAt: selectedSlot.startAt,
        endAt: selectedSlot.endAt,
        durationMinutes: duration,
        workType: workType.trim(),
        notes: notes.trim() || undefined,
      });
      setOkMsg(
        res.whatsappAutoSent
          ? `Cita guardada. Trabajo #${res.workOrder.id} creado y WhatsApp enviado.`
          : `Cita guardada. Trabajo #${res.workOrder.id} creado.`,
      );
      trackUxEvent({ name: "appointment_create", role: activeRole, ok: true, durationMs: Date.now() - formStartedAt });
      if (res.googleCalendar?.enabled && !res.googleCalendar.synced) {
        setError(`La cita está guardada, pero no se pudo pasar a Google Calendar: ${res.googleCalendar.error ?? "motivo desconocido"}`);
      }
      if (!res.whatsappAutoSent && res.whatsappUrl) {
        setLastWhatsappUrl(res.whatsappUrl);
        window.open(res.whatsappUrl, "_blank", "noopener,noreferrer");
      }
      saveQuickHistory({ name, phone, plate, email, company });
      await loadAvailability();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude guardar la cita.");
      trackUxEvent({ name: "appointment_create", role: activeRole, ok: false });
    } finally {
      setSaving(false);
    }
  }

  async function saveDraft(ficha: Ficha) {
    if (!canDraft) return;
    setSaving(true);
    setError("");
    setOkMsg("");
    try {
      const res = await createAppointmentDraft({
        client: { ...ficha, name: name.trim() || undefined, phone: phone.trim() || undefined, email: email.trim() || undefined, company: company.trim() || undefined },
        vehicle: { plate: plate.trim() || undefined, vin: vin.trim() || undefined, model: model.trim() || undefined, notes: notes.trim() || undefined },
        workType: workType.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      saveQuickHistory({ name, phone, plate, email, company });
      setOkMsg(`Borrador guardado. Cita #${res.appointment.id}.`);
      router.push(`/citas/${res.appointment.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude guardar el borrador.");
    } finally {
      setSaving(false);
    }
  }

  function saveQuickHistory(item: QuickHistoryItem) {
    const normalized: QuickHistoryItem = {
      name: item.name.trim(),
      phone: item.phone.trim(),
      plate: item.plate.trim().toUpperCase(),
      email: item.email?.trim() || "",
      company: item.company?.trim() || "",
    };
    if (!normalized.name || !normalized.phone) return;
    const base = quickHistory.filter((x) => x.phone !== normalized.phone && x.name.toLowerCase() !== normalized.name.toLowerCase());
    const next = [normalized, ...base].slice(0, 60);
    setQuickHistory(next);
    localStorage.setItem(QUICK_HISTORY_KEY, JSON.stringify(next));
  }

  function stopPlateScan() {
    if (plateScanTimerRef.current) { window.clearInterval(plateScanTimerRef.current); plateScanTimerRef.current = null; }
    if (plateStreamRef.current) { plateStreamRef.current.getTracks().forEach((track) => track.stop()); plateStreamRef.current = null; }
  }

  function applyScannedPlate(raw: string) {
    const plateRaw = raw.replace(/[^A-Z0-9]/gi, "").toUpperCase();
    if (!plateRaw) return;
    setPlate(plateRaw);
    setPlateScanMessage(`Matrícula detectada: ${plateRaw}`);
    stopPlateScan();
    setPlateScanOpen(false);
  }

  async function startPlateScan() {
    setPlateScanError("");
    setPlateScanMessage("");
    setPlateScanOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      plateStreamRef.current = stream;
      if (plateVideoRef.current) { plateVideoRef.current.srcObject = stream; await plateVideoRef.current.play(); }
    } catch (e) {
      setPlateScanError(e instanceof Error ? e.message : "No pude abrir la cámara.");
      return;
    }
    if (!window.BarcodeDetector) {
      setPlateScanError("Este navegador no deja escanear. Escribe la matrícula o prueba Chrome móvil.");
      return;
    }
    const detector = new window.BarcodeDetector({ formats: ["code_39", "code_128", "ean_13", "ean_8"] });
    plateScanTimerRef.current = window.setInterval(async () => {
      if (!plateVideoRef.current) return;
      try {
        const found = await detector.detect(plateVideoRef.current);
        const raw = found.find((x) => x.rawValue)?.rawValue ?? "";
        if (!raw) return;
        applyScannedPlate(raw);
      } catch { /* keep scanning */ }
    }, 350);
  }

  const techMap = useMemo(() => {
    const map = new Map<string, AvailabilityTechnicianDay>();
    technicians.forEach((t) => map.set(t.technicianId, t));
    return map;
  }, [technicians]);

  const selectedTech = selectedTechId ? techMap.get(selectedTechId) : undefined;
  const closeBtn = (
    <button
      type="button"
      onClick={() => router.push("/calendario")}
      title="Cancelar y cerrar"
      aria-label="Cancelar y cerrar"
      className="rounded-xl border border-slate-300 p-2 text-[#0f2a44] hover:border-red-300 hover:text-red-600"
    >
      <CloseIcon />
    </button>
  );

  return (
    <Shell back="/calendario">
      <PageHeader title="Nueva cita" subtitle="Cliente, vehículo, trabajo y hora." right={closeBtn} />

      {!canCreate ? (
        <Msg tone="warn">No tienes permiso para crear citas.</Msg>
      ) : (
        <>
          {/* Cliente */}
          <SectionHeader title="Cliente" />
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="relative sm:col-span-2">
              <Field label="Nombre y apellidos *">
                <input
                  className={inputCls}
                  placeholder="Nombre del cliente"
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  autoComplete="off"
                />
              </Field>
              {showSuggestions && clientSuggestions.length > 0 && (
                <ul className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-300 bg-white shadow-xl">
                  {clientSuggestions.map((c) => (
                    <li key={c.id} className="border-b border-slate-200 last:border-b-0">
                      <button
                        type="button"
                        className="w-full px-4 py-3 text-left hover:bg-slate-50 active:bg-slate-100"
                        onMouseDown={() => applyClientSuggestion(c)}
                      >
                        <p className="text-[18px] font-extrabold text-[#0f2a44]">{c.name}{c.company ? ` — ${c.company}` : ""}</p>
                        <p className="text-[15px] text-slate-600">
                          {[c.phone, c.city, c.plates.length > 1 ? `${c.plates.length} vehículos` : c.plates[0], c.code ? `nº ${c.code}` : ""].filter(Boolean).join(" · ")}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Field label="Teléfono *">
              <input className={inputCls} placeholder="Número de contacto" inputMode="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setClientId(undefined); }} />
            </Field>
            <Field label="Email (opcional)">
              <input className={inputCls} placeholder="correo@ejemplo.com" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Empresa (opcional)">
                <input className={inputCls} placeholder="Nombre de la empresa" value={company} onChange={(e) => setCompany(e.target.value)} />
              </Field>
            </div>
          </div>

          {/* Vehículo */}
          <SectionHeader title="Vehículo" />
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="relative sm:col-span-2">
              {clientVehicles.length > 1 && (
                <div className="mb-3">
                  <p className="text-[15px] font-semibold text-slate-600">Este cliente tiene {clientVehicles.length} vehículos. ¿Cuál trae?</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {clientVehicles.map((v) => {
                      const on = normPlate(plate) === normPlate(v.plate);
                      return (
                        <button key={v.plate} type="button" onClick={() => choosePlate(v)}
                          className={`rounded-xl border px-3 py-2 text-left transition ${on ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-300 bg-white text-[#0f2a44] hover:bg-slate-50"}`}>
                          <span className="block text-[17px] font-extrabold tracking-wide">{v.plate}</span>
                          {v.model && <span className={`block text-[13px] ${on ? "text-white/80" : "text-slate-500"}`}>{v.model}</span>}
                        </button>
                      );
                    })}
                    <button type="button" onClick={() => { setPlate(""); setModel(""); setShowPlateSuggestions(false); }}
                      className="rounded-xl border border-dashed border-slate-400 px-3 py-2 text-[15px] font-semibold text-slate-600">
                      Otro vehículo
                    </button>
                  </div>
                </div>
              )}
              <Field label="Matrícula">
                <div className="flex gap-2">
                  <input className={`${inputCls} uppercase`} placeholder="1234-ABC" autoCapitalize="characters" autoComplete="off" value={plate}
                    onChange={(e) => handlePlateChange(e.target.value)}
                    onFocus={() => { if (clientVehicles.length > 1 && !plate) { setPlateSuggestions(clientVehicles); setShowPlateSuggestions(true); } }}
                    onBlur={() => setTimeout(() => setShowPlateSuggestions(false), 150)}
                    list="plate-suggestions" />
                  <Button type="button" kind="outline" icon="scan" className="shrink-0" onClick={() => void startPlateScan()}>
                    Escanear
                  </Button>
                </div>
              </Field>
              {showPlateSuggestions && plateSuggestions.length > 0 && (
                <ul className="absolute left-0 right-0 z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-300 bg-white shadow-xl">
                  {plateSuggestions.map((sug) => (
                    <li key={`${sug.plate}_${sug.client?.id ?? ""}`} className="border-b border-slate-200 last:border-b-0">
                      <button type="button" className="w-full px-4 py-3 text-left hover:bg-slate-50 active:bg-slate-100" onMouseDown={() => choosePlate(sug)}>
                        <p className="text-[18px] font-extrabold tracking-wide text-[#0f2a44]">{sug.plate}</p>
                        <p className="text-[15px] text-slate-600">{[sug.model, sug.client?.name].filter(Boolean).join(" · ") || "Vehículo del cliente"}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {plateScanMessage && !plateScanOpen ? <p className="mt-2 text-[15px] font-semibold text-green-700">{plateScanMessage}</p> : null}
            </div>
            <Field label="Modelo (opcional)">
              <input className={inputCls} placeholder="Marca y modelo" value={model} onChange={(e) => setModel(e.target.value)} />
            </Field>
            <Field label="Bastidor / VIN (opcional)">
              <input className={inputCls} placeholder="VIN" value={vin} onChange={(e) => setVin(e.target.value)} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Notas (opcional)">
                <textarea className={inputCls} placeholder="Notas del vehículo" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
            </div>
          </div>

          {/* Trabajo y fecha */}
          <SectionHeader title="Trabajo y día" />
          <div className="mt-4 grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <Field label="Trabajo a realizar *">
                <input className={inputCls} placeholder="Revisión tacógrafo" list={TRABAJOS_ID} value={workType} onChange={(e) => setWorkType(e.target.value)} />
                <TrabajosSugeridos />
              </Field>
            </div>
            <Field label="Duración">
              <select className={inputCls} value={duration} onChange={(e) => { setDuration(Number(e.target.value)); }}>
                <option value={30}>30 min</option>
                <option value={60}>60 min</option>
                <option value={90}>90 min</option>
                <option value={120}>120 min</option>
                <option value={180}>180 min</option>
              </select>
            </Field>
            <Field label="Día">
              <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>

          {/* Técnico */}
          <SectionHeader title="Técnico" />
          {loading ? (
            <p className="py-5 text-[17px] text-slate-500">Mirando quién está disponible…</p>
          ) : technicians.length === 0 ? (
            <p className="py-5 text-[17px] text-slate-500">No hay técnicos con horario ese día.</p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {technicians.map((t) => (
                <ChoiceRow key={t.technicianId} title={t.name} status={t.dayStatus} selected={selectedTechId === t.technicianId} onClick={() => setSelectedTechId(t.technicianId)} />
              ))}
            </div>
          )}

          {/* Hora libre */}
          <SectionHeader title="Hora" right={selectedTech ? <span className="inline-flex items-center gap-3">{selectedTech.name}<StatusText status={dayStatus} /></span> : undefined} />
          <div className="mt-4">
            <SlotPicker morning={morningSlots} afternoon={afternoonSlots} selected={selectedSlot} onPick={setSelectedSlot} />
          </div>

          {/* Mensajes y acciones */}
          <div className="mt-8 space-y-3">
            {error ? <Msg tone="error">{error}</Msg> : null}
            {okMsg ? <Msg tone="ok">{okMsg}</Msg> : null}
            {lastWhatsappUrl ? (
              <a href={lastWhatsappUrl} target="_blank" rel="noreferrer" className="flex w-full items-center justify-center gap-2 rounded-xl border border-green-600 bg-white px-5 py-3 text-[18px] font-bold text-green-700 hover:bg-green-50">
                <I name="whatsapp" className="h-5 w-5" strokeWidth={2.2} />
                Abrir WhatsApp ahora
              </a>
            ) : null}

            <Button type="button" full size="lg" icon="calendar" onClick={() => void conFicha((c) => void saveAppointment(c))} disabled={!canSave || saving}>
              {saving ? "Guardando…" : "Guardar cita"}
            </Button>
            {!canSave && !saving ? (
              <p className="text-center text-[15px] text-slate-500">Para guardar: nombre, teléfono, trabajo, técnico y hora.</p>
            ) : null}
            <Button type="button" full kind="outline" onClick={() => void conFicha((c) => void saveDraft(c))} disabled={!canDraft || saving}>
              Guardar borrador (sin hora)
            </Button>
          </div>

          <datalist id="client-name-suggestions">
            {quickHistory.map((row) => <option key={`n_${row.phone}_${row.name}`} value={row.name} />)}
          </datalist>
          <datalist id="client-phone-suggestions">
            {quickHistory.map((row) => <option key={`p_${row.phone}`} value={row.phone} />)}
          </datalist>
          <datalist id="plate-suggestions">
            {quickHistory.filter((row) => row.plate).map((row) => <option key={`m_${row.plate}`} value={row.plate} />)}
          </datalist>

          <AvisoTelefono name={name} otras={aviso?.otras ?? []} otroLabel="No, es otro cliente: crear su ficha" onClose={() => setAviso(null)}
            onUsar={(c) => { const a = aviso; setAviso(null); fillClient(c); a?.seguir({ id: c.id }); }}
            onOtro={() => { const a = aviso; setAviso(null); a?.seguir({ newClient: true }); }} />

          <Sheet open={plateScanOpen} title="Escanear matrícula" onClose={() => { stopPlateScan(); setPlateScanOpen(false); }}>
            <video ref={plateVideoRef} className="h-60 w-full rounded-xl border border-slate-300 bg-black object-cover" muted playsInline />
            <p className="mt-3 text-[16px] text-slate-600">Apunta al código de barras de la matrícula.</p>
            {plateScanMessage ? <div className="mt-3"><Msg tone="ok">{plateScanMessage}</Msg></div> : null}
            {plateScanError ? <div className="mt-3"><Msg tone="error">{plateScanError}</Msg></div> : null}
          </Sheet>
        </>
      )}
    </Shell>
  );
}

export default function NuevaCitaPage() {
  return (
    <Suspense>
      <NuevaCitaForm />
    </Suspense>
  );
}
