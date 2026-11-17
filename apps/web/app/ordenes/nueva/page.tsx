'use client';

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, inputCls, PageHeader, Shell } from "../../components/ds";
import { useSession } from "../../components/useSession";
import { createWorkOrder, createWorkOrderNote } from "../../core/ordersApi";

export default function NuevaOTPage() {
  const router = useRouter();
  const { activeUser } = useSession();
  const [matricula, setMatricula] = useState("");
  const [titulo, setTitulo] = useState("");
  const [cliente, setCliente] = useState("");
  const [telefono, setTelefono] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const canCreate = matricula.trim().length > 0 && titulo.trim().length > 0;

  async function crear() {
    if (saving || !canCreate) return;
    setError("");
    setSaving(true);
    const actorRole = activeUser?.roles?.[0] ?? "Oficina";
    const actorName = activeUser?.name ?? "Usuario";
    try {
      const created = await createWorkOrder({
        plate: matricula.trim().toUpperCase(),
        title: titulo.trim(),
        priority: "Normal",
        actorRole,
        actorName,
      });
      // La orden aún no guarda cliente ni teléfono: los dejamos apuntados en una nota.
      const contacto = [cliente.trim() && `Cliente: ${cliente.trim()}`, telefono.trim() && `Teléfono: ${telefono.trim()}`].filter(Boolean).join(" · ");
      if (contacto) {
        await createWorkOrderNote({ id: created.id, text: contacto, actorRole, actorName }).catch(() => undefined);
      }
      router.push(`/ordenes/${created.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear la orden.");
      setSaving(false);
    }
  }

  return (
    <Shell back="/ordenes">
      <PageHeader title="Trabajo sin cita" subtitle="Para un vehículo que llega sin cita." />

      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void crear(); }}>
        <Field label="Matrícula *">
          <input className={`${inputCls} uppercase`} value={matricula} onChange={(e) => setMatricula(e.target.value)}
            placeholder="1234-ABC" autoCapitalize="characters" autoComplete="off" autoFocus />
        </Field>
        <Field label="Trabajo *">
          <input className={inputCls} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Revisión tacógrafo" />
        </Field>
        <Field label="Cliente (opcional)">
          <input className={inputCls} value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Nombre del cliente" />
        </Field>
        <Field label="Teléfono (opcional)">
          <input className={inputCls} value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="Número de contacto" inputMode="tel" />
        </Field>

        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}

        <Button type="submit" full size="lg" disabled={!canCreate || saving}>
          {saving ? "Creando…" : "Crear orden de trabajo"}
        </Button>
      </form>
    </Shell>
  );
}
