'use client';

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button, Empty, Eyebrow, Field, I, inputCls, PageHeader, SearchBox, Shell, Sheet } from "../components/ds";
import { useSession } from "../components/useSession";
import { getClient, listClients, listWorkOrders, searchClients, updateClient, type ClientDetail, type ClientSummary } from "../core/ordersApi";
import type { OtItem } from "../core/workflow";

function fmtDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}

function ChevronRow({ title, sub, onClick }: { title: React.ReactNode; sub?: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 border-b border-slate-200 py-4 text-left">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[19px] font-extrabold tracking-tight text-[#0f2a44]">{title}</span>
        {sub && <span className="mt-0.5 block truncate text-[16px] text-slate-600">{sub}</span>}
      </span>
      <I name="chevron" className="h-6 w-6 shrink-0 text-slate-500" />
    </button>
  );
}

export default function ClientesPage() {
  const { hasRole } = useSession();
  const canEdit = hasRole("Administración") || hasRole("Oficina");

  const [q, setQ] = useState("");
  const [results, setResults] = useState<ClientSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [orders, setOrders] = useState<OtItem[]>([]);
  const [selected, setSelected] = useState<ClientDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [editing, setEditing] = useState(false);
  const VACIO = { name: "", phone: "", mobile: "", email: "", company: "", tax_id: "", address: "", postal_code: "", city: "", province: "" };
  const [editForm, setEditForm] = useState(VACIO);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Recientes: los últimos clientes que han traído un vehículo.
  useEffect(() => {
    listWorkOrders().then(setOrders).catch(() => setOrders([]));
  }, []);

  // Todos los clientes de la A a la Z, de 50 en 50.
  const [todos, setTodos] = useState<ClientSummary[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cargandoMas, setCargandoMas] = useState(false);
  async function cargarMas() {
    setCargandoMas(true);
    try {
      const r = await listClients(todos.length, 50);
      setTotal(r.total);
      setTodos((prev) => [...prev, ...r.items.filter((c) => !prev.some((p) => p.id === c.id))]);
    } catch {
      setTotal((t) => t ?? 0);
    } finally {
      setCargandoMas(false);
    }
  }
  useEffect(() => { void cargarMas(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const recent = useMemo(() => {
    const t = (o: OtItem) => new Date(o.appointmentStart ?? o.scheduledStart ?? o.createdAt ?? 0).getTime();
    const seen = new Set<string>();
    const out: OtItem[] = [];
    for (const o of [...orders].sort((a, b) => t(b) - t(a))) {
      const name = (o.clientName ?? "").trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push(o);
      if (out.length >= 8) break;
    }
    return out;
  }, [orders]);

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        setResults(await searchClients(q));
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  async function openClient(id: number) {
    setError("");
    setLoadingDetail(true);
    try {
      setSelected(await getClient(id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo abrir el cliente.");
    } finally {
      setLoadingDetail(false);
    }
  }

  async function openRecent(o: OtItem) {
    const name = (o.clientName ?? "").trim();
    try {
      const found = await searchClients(o.plate);
      const match = found.find((c) => c.name.trim().toLowerCase() === name.toLowerCase()) ?? found[0];
      if (match) return void openClient(match.id);
    } catch { /* sigue con la búsqueda por nombre */ }
    setQ(name);
  }

  function startEdit() {
    if (!selected) return;
    setEditForm({
      name: selected.name, phone: selected.phone ?? "", mobile: selected.mobile ?? "", email: selected.email ?? "", company: selected.company ?? "",
      tax_id: selected.tax_id ?? "", address: selected.address ?? "", postal_code: selected.postal_code ?? "",
      city: selected.city ?? "", province: selected.province ?? "",
    });
    setEditing(true);
  }

  async function saveEdit() {
    if (!selected) return;
    setSaving(true);
    try {
      const updated = await updateClient(selected.id, editForm);
      if (updated) setSelected(updated);
      setEditing(false);
    } catch (e) {
      alert(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  }

  if (selected) {
    const datos = [
      { label: "Teléfono", value: selected.phone },
      { label: "Móvil", value: selected.mobile },
      { label: "Email", value: selected.email },
      { label: "Empresa", value: selected.company },
      { label: "CIF / NIF", value: selected.tax_id },
      { label: "Dirección", value: [selected.address, [selected.postal_code, selected.city].filter(Boolean).join(" "), selected.province && selected.province.toLowerCase() !== (selected.city ?? "").toLowerCase() ? selected.province : ""].filter(Boolean).join(", ") },
      { label: "Código de cliente", value: selected.code },
      { label: "Cliente desde", value: fmtDate(selected.created_at) },
    ];
    return (
      <Shell>
        <button type="button" onClick={() => setSelected(null)} className="mb-3 flex items-center gap-1 text-[16px] text-slate-600">
          <I name="back" className="h-5 w-5" /> Clientes
        </button>
        <PageHeader title={selected.name}
          right={canEdit ? <Button kind="outline" size="sm" icon="pencil" onClick={startEdit}>Editar</Button> : undefined} />

        <div>
          {datos.map((d) => (
            <div key={d.label} className="flex items-center justify-between gap-4 border-b border-slate-200 py-3.5 text-[17px]">
              <span className="text-slate-600">{d.label}</span>
              <span className="min-w-0 break-words text-right font-semibold text-[#0f2a44]">{d.value || "—"}</span>
            </div>
          ))}
        </div>

        {selected.vehicles.length > 0 && (
          <>
            <Eyebrow>Vehículos</Eyebrow>
            {selected.vehicles.map((v) => (
              <div key={v.id} className="border-b border-slate-200 py-3.5">
                <p className="text-[19px] font-extrabold text-[#0f2a44]">{v.plate}</p>
                <p className="text-[16px] text-slate-600">{[v.model || v.vehicle_type, v.vin].filter(Boolean).join(" · ") || "—"}</p>
              </div>
            ))}
          </>
        )}

        {selected.appointments.length > 0 && (
          <>
            <Eyebrow>Últimas citas</Eyebrow>
            {selected.appointments.map((a) => (
              <Link key={a.id} href={a.work_order_id ? `/ordenes/${a.work_order_id}` : `/citas/${a.id}?volver=/clientes`} className="flex items-center gap-3 border-b border-slate-200 py-3.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[18px] font-bold text-[#0f2a44]">{a.work_type || "Sin tipo"}</span>
                  <span className="block text-[16px] text-slate-600">{[a.plate, a.status === "DRAFT" ? "Borrador, sin hora" : a.status === "CANCELLED" ? "Cancelada" : fmtDate(a.start_at)].filter(Boolean).join(" · ")}</span>
                </span>
                <I name="chevron" className="h-6 w-6 shrink-0 text-slate-500" />
              </Link>
            ))}
          </>
        )}

        <Sheet open={editing} title="Editar cliente" onClose={() => setEditing(false)}>
          <div className="space-y-4">
            {([
              { label: "Nombre", key: "name" as const },
              { label: "Teléfono", key: "phone" as const },
              { label: "Móvil (si el teléfono es un fijo)", key: "mobile" as const },
              { label: "Email", key: "email" as const },
              { label: "Empresa", key: "company" as const },
              { label: "CIF / NIF", key: "tax_id" as const },
              { label: "Dirección", key: "address" as const },
              { label: "Código postal", key: "postal_code" as const },
              { label: "Población", key: "city" as const },
              { label: "Provincia", key: "province" as const },
            ]).map(({ label, key }) => (
              <Field key={key} label={label}>
                <input className={inputCls} value={editForm[key]} onChange={(e) => setEditForm((f) => ({ ...f, [key]: e.target.value }))} />
              </Field>
            ))}
            <Button full onClick={() => void saveEdit()} disabled={saving}>{saving ? "Guardando…" : "Guardar"}</Button>
          </div>
        </Sheet>
      </Shell>
    );
  }

  const searchingMode = q.trim().length >= 2;

  return (
    <Shell>
      <PageHeader title="Clientes" />
      <SearchBox value={q} onChange={setQ} placeholder="Buscar cliente, teléfono, CIF o matrícula" />

      {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {loadingDetail && <Empty>Abriendo…</Empty>}

      {searchingMode ? (
        <>
          <Eyebrow>Resultados</Eyebrow>
          {!searching && results.length === 0 && <Empty>No hay clientes con «{q.trim()}».</Empty>}
          {results.map((c) => (
            <ChevronRow key={c.id} onClick={() => void openClient(c.id)}
              title={c.company && c.company !== c.name ? `${c.name} · ${c.company}` : c.name}
              sub={[c.code ? `nº ${c.code}` : null, c.plates.join(", "), c.phone, c.city].filter(Boolean).join(" · ") || undefined} />
          ))}
        </>
      ) : (
        <>
          {recent.length > 0 && (
            <>
              <Eyebrow>Recientes</Eyebrow>
              {recent.map((o) => (
                <ChevronRow key={o.id} onClick={() => void openRecent(o)} title={o.clientName}
                  sub={`${o.plate} · ${o.appointmentWorkType || o.title}`} />
              ))}
            </>
          )}
          <Eyebrow>{total != null ? `Todos los clientes · ${total.toLocaleString("es-ES")}` : "Todos los clientes"}</Eyebrow>
          {total === 0 && <Empty>Todavía no hay clientes.</Empty>}
          {todos.map((c) => (
            <ChevronRow key={c.id} onClick={() => void openClient(c.id)}
              title={c.company && c.company !== c.name ? `${c.name} · ${c.company}` : c.name}
              sub={[c.code ? `nº ${c.code}` : null, c.plates.join(", "), c.city, c.phone].filter(Boolean).join(" · ") || undefined} />
          ))}
          {total != null && todos.length < total && (
            <div className="mt-4">
              <Button full kind="outline" disabled={cargandoMas} onClick={() => void cargarMas()}>
                {cargandoMas ? "Cargando…" : `Ver más (${(total - todos.length).toLocaleString("es-ES")} más)`}
              </Button>
            </div>
          )}
          <p className="mt-6 text-[15px] text-slate-500">Están los clientes del programa de facturación y los que se crean al dar una cita. Para encontrar uno rápido, escribe su nombre, teléfono, CIF o matrícula arriba.</p>
        </>
      )}
    </Shell>
  );
}
