'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Button, Empty, Field, I, inputCls, PageHeader, SectionHeader, Shell } from "../../components/ds";
import { getAppointment, listUsers, updateAppointment } from "../../core/ordersApi";
import { TRABAJOS_ID, TrabajosSugeridos } from "../../components/TrabajosSugeridos";

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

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
  const [technicianId, setTechnicianId] = useState("");
  const [technicianOptions, setTechnicianOptions] = useState<Array<{ id: string; name: string }>>([]);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const appt = await getAppointment({ id });
      setStatus(appt.status);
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

  async function save() {
    setSaving(true);
    setError("");
    setOkMsg("");
    setLastWhatsappUrl("");
    try {
      const res = await updateAppointment({
        id,
        client: {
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
            <Field label="Nombre"><input className={inputCls} placeholder="Nombre" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Teléfono"><input className={inputCls} placeholder="Teléfono" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
            <Field label="Email"><input className={inputCls} placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Empresa"><input className={inputCls} placeholder="Empresa" value={company} onChange={(e) => setCompany(e.target.value)} /></Field>
          </div>

          <SectionHeader title="Vehículo" />
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Matrícula"><input className={`${inputCls} font-bold uppercase`} placeholder="Matrícula" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} /></Field>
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

      <Button size="lg" full className="mt-6" onClick={() => void save()} disabled={loading || saving} icon="check">
        {saving ? "Guardando..." : "Guardar cambios"}
      </Button>
    </Shell>
  );
}
