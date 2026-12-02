'use client';

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Button, Empty, Field, I, inputCls, PageHeader, SectionHeader, Shell } from "../../components/ds";
import { getAppointment, getClient, listUsers, searchClients, updateAppointment, type ClientSummary } from "../../core/ordersApi";
import { AvisoTelefono, fichasConTelefono } from "../nueva/parts";
import { TRABAJOS_ID, TrabajosSugeridos } from "../../components/TrabajosSugeridos";

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

type Vehiculo = { plate: string; model: string | null; vin: string | null; vehicle_type: string | null };
const normPlate = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
const listCls = "absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-300 bg-white shadow-xl";

export default function EditarCitaPage() {
  const params = useParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;

  const [loading, setLoading] = useState(true);
  const [backHref, setBackHref] = useState("/calendario");
  useEffect(() => {
    // ?volver=/ordenes/5 o /inicio: se vuelve a la pantalla desde la que se abrió.
    const v = new URLSearchParams(window.location.search).get("volver");
    if (v && v.startsWith("/") && !v.startsWith("//")) setBackHref(v);
  }, []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [lastWhatsappUrl, setLastWhatsappUrl] = useState("");

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [plate, setPlate] = useState("");
  const [vin, setVin] = useState("");
  const [model, setModel] = useState("");
  const [workType, setWorkType] = useState("");
  const [notes, setNotes] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [status, setStatus] = useState<"ACTIVE" | "CANCELLED" | "DRAFT">("DRAFT");
  // Cliente elegido de la base de datos (si se cambia) y listas que salen al escribir.
  const [clientId, setClientId] = useState<number | undefined>(undefined);
  // Cliente y teléfono con los que se abrió la cita, para avisar solo si el teléfono cambia o no tenía cliente.
  const [original, setOriginal] = useState<{ id: number | null; phone: string }>({ id: null, phone: "" });
  const [otras, setOtras] = useState<ClientSummary[]>([]);
  const [clientSuggestions, setClientSuggestions] = useState<ClientSummary[]>([]);
  const [clientVehicles, setClientVehicles] = useState<Vehiculo[]>([]);
  const [plateSuggestions, setPlateSuggestions] = useState<Array<{ plate: string; client: ClientSummary }>>([]);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [technicianId, setTechnicianId] = useState("");
  const [technicianOptions, setTechnicianOptions] = useState<Array<{ id: string; name: string }>>([]);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const appt = await getAppointment({ id });
      setStatus(appt.status);
      setOriginal({ id: appt.client.id, phone: appt.client.phone ?? "" });
      setName(appt.client.name ?? "");
      setPhone(appt.client.phone ?? "");
      setEmail(appt.client.email ?? "");
      setCompany(appt.client.company ?? "");
      setPlate(appt.vehicle.plate ?? "");
      setVin(appt.vehicle.vin ?? "");
      setModel(appt.vehicle.model ?? "");
      setWorkType(appt.workType ?? "");
      setNotes(appt.notes ?? "");
      setStartAt(appt.startAt ? toLocalInput(appt.startAt) : "");
      setEndAt(appt.endAt ? toLocalInput(appt.endAt) : "");
      setTechnicianId(appt.technicianId ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude abrir esta cita.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [id]);

  useEffect(() => {
    listUsers({ role: "TECNICO" })
      .then((users) => setTechnicianOptions(users.map((u) => ({ id: String(u.id), name: u.name }))))
      .catch(() => setTechnicianOptions([]));
  }, []);

  /** Espera a que se deje de escribir y busca en los clientes. */
  function buscar(q: string, min: number, pinta: (found: ClientSummary[]) => void) {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (q.trim().length < min) { pinta([]); return; }
    searchTimer.current = setTimeout(() => { searchClients(q).then(pinta).catch(() => undefined); }, 300);
  }

  function handleNameChange(val: string) {
    setName(val);
    buscar(val, 2, setClientSuggestions);
  }

  function handlePlateChange(val: string) {
    const v = val.toUpperCase();
    setPlate(v);
    // Cliente cambiado y matrícula a mano: es otro vehículo, no hereda el bastidor del que había.
    if (clientId !== undefined) { setVin(""); setModel(""); }
    const n = normPlate(v);
    buscar(n, 4, (found) => setPlateSuggestions(found.flatMap((c) => c.plates.filter((p) => normPlate(p).includes(n) && normPlate(p) !== n).map((p) => ({ plate: p, client: c }))).slice(0, 8)));
  }

  function chooseVehicle(v: Vehiculo) {
    setPlate(v.plate);
    setModel(v.vehicle_type ?? v.model ?? "");
    setVin(v.vin ?? "");
  }

  /** Se pone el cliente elegido con todos sus datos; con un solo vehículo (o la matrícula elegida), también su vehículo. */
  async function chooseClient(c: ClientSummary, chosenPlate?: string) {
    setClientSuggestions([]);
    setPlateSuggestions([]);
    setClientId(c.id);
    setName(c.name);
    setPhone(c.phone ?? "");
    setEmail(c.email ?? "");
    setCompany(c.company ?? "");
    if (chosenPlate) { setPlate(chosenPlate); setModel(""); setVin(""); }
    try {
      const vehicles = (await getClient(c.id))?.vehicles ?? [];
      setClientVehicles(vehicles);
      const v = chosenPlate ? vehicles.find((x) => normPlate(x.plate) === normPlate(chosenPlate)) : vehicles.length === 1 ? vehicles[0] : undefined;
      if (v) chooseVehicle(v);
    } catch { /* se puede escribir a mano */ }
  }

  /** `ficha` viene del aviso «ese teléfono ya está guardado». */
  async function save(ficha?: { id?: number; newClient?: boolean }) {
    setSaving(true);
    setError("");
    setOkMsg("");
    setLastWhatsappUrl("");
    if (!ficha && clientId === undefined && phone.trim() && phone.trim() !== original.phone.trim()) {
      const r = await fichasConTelefono(phone, name, original.id).catch(() => ({ mia: undefined, otras: [] as ClientSummary[] }));
      if (r.mia) ficha = { id: r.mia.id };
      if (r.otras.length) { setOtras(r.otras); setSaving(false); return; }
    }
    try {
      const res = await updateAppointment({
        id,
        client: {
          id: ficha?.id ?? clientId,
          newClient: ficha?.newClient,
          name: name || undefined,
          phone: phone || undefined,
          email: email || undefined,
          company: company || undefined,
        },
        vehicle: {
          plate: plate || undefined,
          vin: vin || undefined,
          model: model || undefined,
        },
        workType: workType || undefined,
        notes,
        technicianId: technicianId || undefined,
        startAt: startAt ? new Date(startAt).toISOString() : undefined,
        endAt: endAt ? new Date(endAt).toISOString() : undefined,
      });
      setOriginal({ id: res.appointment.client.id, phone });
      setStatus(res.appointment.status);
      setOkMsg(res.whatsappAutoSent ? "Cita actualizada y WhatsApp enviado automáticamente." : "Cita actualizada.");
      if (res.googleCalendar?.enabled && res.googleCalendar.synced) {
        setOkMsg((prev) => `${prev} Google Calendar sincronizado.`);
      } else if (res.googleCalendar?.enabled && !res.googleCalendar.synced) {
        setError(`La cita está guardada, pero no se pudo pasar a Google Calendar: ${res.googleCalendar.error ?? "motivo desconocido"}`);
      }
      if (res.whatsappUrl) {
        setLastWhatsappUrl(res.whatsappUrl);
        window.open(res.whatsappUrl, "_blank", "noopener,noreferrer");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude guardar los cambios.");
    } finally {
      setSaving(false);
    }
  }

  const back = backHref;
  const statusText = status === "ACTIVE" ? "Activa" : status === "CANCELLED" ? "Cancelada" : "Borrador";
  const statusCls = status === "ACTIVE" ? "bg-green-50 text-green-700" : status === "CANCELLED" ? "bg-red-50 text-red-600" : "bg-slate-100 text-slate-700";

  return (
    <Shell back={back}>
      <PageHeader
        title={`Editar cita #${id}`}
        subtitle="Puedes completar o corregir esta cita sin empezar de cero."
        right={
          <div className="flex shrink-0 items-center gap-3">
            <span className={`inline-flex rounded-lg px-3 py-1 text-[16px] font-semibold ${statusCls}`} title={`Estado: ${status}`}>{statusText}</span>
            <Link href={back} className="hidden rounded-xl border border-slate-400 px-4 py-2 text-[16px] font-bold text-[#0f2a44] hover:bg-slate-50 lg:inline-flex">Volver</Link>
          </div>
        }
      />

      {loading ? (
        <Empty>Abriendo cita...</Empty>
      ) : (
        <>
          <SectionHeader title="Cliente" />
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="relative sm:col-span-2">
              <Field label="Nombre">
                <input className={inputCls} placeholder="Nombre, teléfono, CIF o código" autoComplete="off" value={name}
                  onChange={(e) => handleNameChange(e.target.value)} onBlur={() => setTimeout(() => setClientSuggestions([]), 150)} />
              </Field>
              {clientSuggestions.length > 0 && (
                <ul className={listCls}>
                  {clientSuggestions.map((c) => (
                    <li key={c.id} className="border-b border-slate-200 last:border-b-0">
                      <button type="button" className="w-full px-4 py-3 text-left hover:bg-slate-50 active:bg-slate-100" onMouseDown={() => void chooseClient(c)}>
                        <p className="text-[18px] font-extrabold text-[#0f2a44]">{c.name}{c.company ? ` — ${c.company}` : ""}</p>
                        <p className="text-[15px] text-slate-600">{[c.phone, c.city, c.plates.length > 1 ? `${c.plates.length} vehículos` : c.plates[0], c.code ? `nº ${c.code}` : ""].filter(Boolean).join(" · ")}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Field label="Teléfono"><input className={inputCls} placeholder="Teléfono" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
            <Field label="Email"><input className={inputCls} placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Empresa"><input className={inputCls} placeholder="Empresa" value={company} onChange={(e) => setCompany(e.target.value)} /></Field>
          </div>

          <SectionHeader title="Vehículo" />
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            {clientVehicles.length > 1 && (
              <div className="sm:col-span-3">
                <p className="text-[15px] font-semibold text-slate-600">Este cliente tiene {clientVehicles.length} vehículos. ¿Cuál trae?</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {clientVehicles.map((v) => {
                    const on = normPlate(plate) === normPlate(v.plate);
                    return (
                      <button key={v.plate} type="button" onClick={() => chooseVehicle(v)}
                        className={`rounded-xl border px-3 py-2 text-left transition ${on ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-300 bg-white text-[#0f2a44] hover:bg-slate-50"}`}>
                        <span className="block text-[17px] font-extrabold tracking-wide">{v.plate}</span>
                        {(v.vehicle_type ?? v.model) && <span className={`block text-[13px] ${on ? "text-white/80" : "text-slate-500"}`}>{v.vehicle_type ?? v.model}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="relative">
              <Field label="Matrícula">
                <input className={`${inputCls} font-bold uppercase`} placeholder="Matrícula" autoComplete="off" value={plate}
                  onChange={(e) => handlePlateChange(e.target.value)} onBlur={() => setTimeout(() => setPlateSuggestions([]), 150)} />
              </Field>
              {plateSuggestions.length > 0 && (
                <ul className={listCls}>
                  {plateSuggestions.map((sug) => (
                    <li key={`${sug.plate}_${sug.client.id}`} className="border-b border-slate-200 last:border-b-0">
                      <button type="button" className="w-full px-4 py-3 text-left hover:bg-slate-50 active:bg-slate-100" onMouseDown={() => void chooseClient(sug.client, sug.plate)}>
                        <p className="text-[18px] font-extrabold tracking-wide text-[#0f2a44]">{sug.plate}</p>
                        <p className="text-[15px] text-slate-600">{sug.client.name}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Field label="VIN"><input className={inputCls} placeholder="VIN" value={vin} onChange={(e) => setVin(e.target.value)} /></Field>
            <Field label="Modelo"><input className={inputCls} placeholder="Modelo" value={model} onChange={(e) => setModel(e.target.value)} /></Field>
          </div>

          <SectionHeader title="Trabajo y hora" />
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Técnico">
                <select className={inputCls} value={technicianId} onChange={(e) => setTechnicianId(e.target.value)}>
                  <option value="">Selecciona técnico</option>
                  {technicianOptions.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Trabajo"><input className={inputCls} placeholder="Trabajo" list={TRABAJOS_ID} value={workType} onChange={(e) => setWorkType(e.target.value)} /><TrabajosSugeridos /></Field>
            </div>
            <Field label="Empieza"><input type="datetime-local" className={inputCls} value={startAt} onChange={(e) => setStartAt(e.target.value)} /></Field>
            <Field label="Termina"><input type="datetime-local" className={inputCls} value={endAt} onChange={(e) => setEndAt(e.target.value)} /></Field>
            <div className="sm:col-span-2">
              <Field label="Notas"><textarea className={inputCls} rows={4} placeholder="Notas" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            </div>
          </div>
        </>
      )}

      {error && <p className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {okMsg && <p className="mt-5 rounded-xl bg-green-50 px-4 py-3 text-[16px] font-semibold text-green-700">{okMsg}</p>}
      {lastWhatsappUrl && (
        <a
          href={lastWhatsappUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-green-300 bg-white px-5 py-3 text-[18px] font-bold text-green-700 hover:bg-green-50"
        >
          <I name="whatsapp" className="h-5 w-5" />
          Abrir WhatsApp ahora
        </a>
      )}

      <AvisoTelefono name={name} otras={otras} otroLabel="No, es otro cliente: guardar así" onClose={() => setOtras([])}
        onUsar={(c) => { setOtras([]); void chooseClient(c); }}
        onOtro={() => { setOtras([]); void save({ newClient: true }); }} />
      <Button size="lg" full className="mt-6" onClick={() => void save()} disabled={loading || saving} icon="check">
        {saving ? "Guardando..." : "Guardar cambios"}
      </Button>
    </Shell>
  );
}
