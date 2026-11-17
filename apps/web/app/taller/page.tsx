'use client';

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession, type Role } from "../components/useSession";
import { Empty, Eyebrow, I, PageHeader, Row, SearchBox, SectionHeader, Shell, StepPill, type IconName } from "../components/ds";
import { listWorkOrders, updateWorkOrderStatus } from "../core/ordersApi";
import { stepOf } from "../core/ordenApi";
import {
  canRoleMoveOt,
  filterOrdersForRoleDay,
  getAllowedNextStatuses,
  isOrderForDay,
  statusLabel,
  WORKSHOP_BOARD_COLUMNS,
  type OtItem,
  type OtStatus,
} from "../core/workflow";
import { listOpenHelpRequests, type HelpRequest } from "../core/helpRequests";

// Tablero del taller con el diseño claro: mismas vistas por rol, mismo buscador
// y mismas formas de mover trabajos (arrastrar o elegir en la lista y «Mover»).

function roleIntro(role: Role) {
  switch (role) {
    case "Técnico":
      return "Tu trabajo de ahora, sin menús ni ruido.";
    case "Jefe de Taller":
      return "Mira atascos, ayudas y mueve lo que toque.";
    case "Oficina":
      return "Llegadas del día y trabajos programados.";
    case "Inventario":
      return "Solicitudes, material pendiente y acceso rápido a stock.";
    case "Contabilidad":
      return "Trabajos listos para cierre y facturación.";
    default:
      return "Resumen operativo del taller y decisiones pendientes.";
  }
}

function todayYmd() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function orderSortWeight(item: OtItem) {
  const schedule = item.scheduledStart ?? "9999-12-31T23:59:59.999Z";
  const prio = item.prio === "Urgente" ? 0 : item.prio === "Alta" ? 1 : 2;
  const stage = ["PROGRAMADA", "RECEPCION", "REPARACION", "QC", "LISTO_ENTREGA", "ENTREGADO", "FACTURADO", "CERRADO", "DIAGNOSTICO"].indexOf(item.stage);
  return `${schedule}-${prio}-${stage === -1 ? 99 : stage}`;
}

function pickCurrentWork(items: OtItem[]) {
  // Lo ya terminado o entregado no es «trabajo actual».
  const open = items.filter((i) => !["LISTO_ENTREGA", "ENTREGADO", "FACTURADO", "CERRADO"].includes(i.stage));
  const ranked = [...open].sort((a, b) => orderSortWeight(a).localeCompare(orderSortWeight(b)));
  return ranked[0] ?? null;
}

function isDelayStage(item: OtItem) {
  return item.stage === "PROGRAMADA" || item.stage === "PRESUPUESTO_ENVIADO";
}

function formatTimeShort(iso?: string | null): string {
  if (!iso) return "Sin hora";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Sin hora";
  return d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

function isOverduePending(item: OtItem): boolean {
  if (item.stage !== "PROGRAMADA" || !item.scheduledStart) return false;
  return new Date(item.scheduledStart).getTime() < Date.now();
}

// ── Piezas ──────────────────────────────────────────────────

function PrioChip({ prio }: { prio: OtItem["prio"] }) {
  if (prio === "Normal") return null;
  const cls = prio === "Urgente" ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-700";
  return <span className={`inline-flex shrink-0 rounded-lg px-2.5 py-0.5 text-[14px] font-bold ${cls}`}>{prio}</span>;
}

type KpiColor = "amber" | "navy" | "green" | "rose" | "slate";
const KPI_TONE: Record<KpiColor, string> = {
  amber: "bg-amber-50 text-amber-600",
  navy: "bg-slate-100 text-[#0f2a44]",
  green: "bg-green-50 text-green-700",
  rose: "bg-red-50 text-red-600",
  slate: "bg-slate-100 text-[#0f2a44]",
};

function KpiStrip({ items }: { items: Array<{ label: string; value: number; note: string; color: KpiColor; href: string }> }) {
  return (
    <div className={`grid gap-3 ${items.length === 4 ? "grid-cols-2 sm:grid-cols-4" : items.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
      {items.map((item) => (
        <Link key={item.label} href={item.href} className={`block rounded-xl px-4 py-3.5 ${KPI_TONE[item.color]}`}>
          <p className="text-[36px] font-extrabold leading-none">{item.value}</p>
          <p className="mt-1.5 text-[17px] font-semibold leading-tight">{item.label}</p>
          <p className="mt-0.5 text-[14px] opacity-80">{item.note}</p>
        </Link>
      ))}
    </div>
  );
}

function HelpList({ title, helps, hrefSuffix = "", showTech = true }: { title: string; helps: HelpRequest[]; hrefSuffix?: string; showTech?: boolean }) {
  if (helps.length === 0) return null;
  return (
    <div>
      <SectionHeader title={title} right={`${helps.length}`} />
      {helps.map((help) => (
        <Row
          key={help.id}
          highlight="red"
          href={`/ordenes/${help.workOrderId}${hrefSuffix}`}
          title={<span className="text-red-700">{showTech ? `${help.technicianName} · ${help.plate}` : help.plate}</span>}
          sub={<span className="text-red-600">{help.message}</span>}
          right={<I name="chevron" className="h-6 w-6 shrink-0 text-red-400" />}
        />
      ))}
    </div>
  );
}

function OrderMiniCard({
  item,
  primaryLabel,
  primaryHref,
  secondaryHref,
  secondaryLabel,
}: {
  item: OtItem;
  primaryLabel: string;
  primaryHref: string;
  secondaryHref?: string;
  secondaryLabel?: string;
}) {
  return (
    <article className="border-b border-slate-200 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[20px] font-extrabold tracking-tight text-[#0f2a44]">{item.plate}</p>
          <p className="mt-0.5 truncate text-[16px] text-slate-600">{item.clientName || item.title}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <PrioChip prio={item.prio} />
          <StepPill step={stepOf(item.stage)} />
        </div>
      </div>
      <p className="mt-1 text-[14px] text-slate-500">Trabajo #{item.id}</p>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Link href={primaryHref} className="inline-flex items-center justify-center rounded-xl bg-[#0f2a44] px-4 py-3 text-[17px] font-bold text-white hover:bg-[#163a5c]">
          {primaryLabel}
        </Link>
        {secondaryHref && secondaryLabel ? (
          <Link href={secondaryHref} className="inline-flex items-center justify-center rounded-xl border border-slate-400 bg-white px-4 py-3 text-[17px] font-bold text-[#0f2a44] hover:bg-slate-50">
            {secondaryLabel}
          </Link>
        ) : null}
      </div>
    </article>
  );
}

// Colores por columna: banda suave arriba y barra a la izquierda de cada tarjeta.
const COLUMN_TONE: Partial<Record<OtStatus, { band: string; bar: string }>> = {
  PROGRAMADA: { band: "bg-slate-100 text-[#0f2a44]", bar: "bg-slate-400" },
  RECEPCION: { band: "bg-amber-50 text-amber-700", bar: "bg-amber-400" },
  REPARACION: { band: "bg-orange-50 text-orange-700", bar: "bg-orange-500" },
  LISTO_ENTREGA: { band: "bg-green-50 text-green-700", bar: "bg-green-600" },
};
const DEFAULT_TONE = { band: "bg-slate-100 text-[#0f2a44]", bar: "bg-slate-400" };

function MoveCard({
  item,
  currentRole,
  onMoved,
  busy,
  bar,
}: {
  item: OtItem;
  currentRole: Role;
  onMoved: (id: string, next: OtStatus) => Promise<void>;
  busy: boolean;
  bar: string;
}) {
  const forceRoles: Role[] = ["Administración", "Oficina", "Jefe de Taller"];
  const canForce = forceRoles.includes(currentRole);
  const allStatuses: OtStatus[] = ["PROGRAMADA", "RECEPCION", "DIAGNOSTICO", "PRESUPUESTO_ENVIADO", "APROBADO", "REPARACION", "QC", "LISTO_ENTREGA", "ENTREGADO", "FACTURADO", "CERRADO"];
  const options = canForce
    ? [item.stage, ...allStatuses.filter((stage) => stage !== item.stage)]
    : [item.stage, ...getAllowedNextStatuses(item.stage).filter((stage) => stage !== item.stage && canRoleMoveOt(currentRole, item.stage, stage))];
  const canMove = options.length > 1;
  const [nextStage, setNextStage] = useState<OtStatus>(() => item.stage);
  const work = item.appointmentWorkType || item.title;

  return (
    <article className="relative overflow-hidden rounded-xl border border-slate-200 bg-white py-3 pl-5 pr-3">
      <span className={`absolute inset-y-0 left-0 w-1.5 ${bar}`} aria-hidden="true" />
      <Link href={`/ordenes/${item.id}`} className="block">
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 truncate text-[20px] font-extrabold tracking-tight text-[#0f2a44]">{item.plate}</p>
          <PrioChip prio={item.prio} />
        </div>
        <p className="mt-0.5 truncate text-[16px] font-semibold text-slate-700">{item.clientName || item.title}</p>
        {work ? <p className="truncate text-[15px] text-slate-500">{work}</p> : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StepPill step={stepOf(item.stage)} />
          {item.scheduledStart ? (
            <span className="text-[15px] font-semibold tabular-nums text-slate-600">
              {new Date(item.scheduledStart).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit" })} · {formatTimeShort(item.scheduledStart)}
            </span>
          ) : null}
          {isOverduePending(item) ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-0.5 text-[14px] font-bold text-amber-700">
              <I name="bell" className="h-4 w-4" />
              Hora pasada
            </span>
          ) : null}
        </div>
      </Link>
      <div className="mt-3">
        {canMove ? (
          <div className="flex gap-2">
            <select
              aria-label="Pasar a"
              className="min-w-0 flex-1 truncate rounded-lg border border-slate-300 bg-white px-3 py-2 text-[16px] text-slate-900 outline-none focus:border-[#0f2a44]"
              value={nextStage}
              onChange={(e) => setNextStage(e.target.value as OtStatus)}
            >
              {options.map((option) => (
                <option key={option} value={option}>
                  {statusLabel(option)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="shrink-0 rounded-lg border border-slate-400 bg-white px-3 py-2 text-[16px] font-bold text-[#0f2a44] hover:bg-slate-50 disabled:opacity-40"
              disabled={busy || nextStage === item.stage}
              onClick={() => void onMoved(item.id, nextStage)}
              title="Mover"
            >
              Mover
            </button>
          </div>
        ) : (
          <p className="text-[15px] text-slate-500">Sin cambio disponible</p>
        )}
      </div>
    </article>
  );
}

function BoardSection({
  items,
  currentRole,
  onMoved,
  busy,
  flashId,
}: {
  items: OtItem[];
  currentRole: Role;
  onMoved: (id: string, next: OtStatus) => Promise<void>;
  busy: boolean;
  flashId: string | null;
}) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<OtStatus | null>(null);

  const grouped = useMemo(() => {
    const base: Record<OtStatus, OtItem[]> = {
      PROGRAMADA: [],
      RECEPCION: [],
      DIAGNOSTICO: [],
      PRESUPUESTO_ENVIADO: [],
      APROBADO: [],
      REPARACION: [],
      QC: [],
      LISTO_ENTREGA: [],
      ENTREGADO: [],
      FACTURADO: [],
      CERRADO: [],
    };
    for (const item of items) {
      if (item.stage === "DIAGNOSTICO") {
        base.RECEPCION.push(item);
        continue;
      }
      base[item.stage].push(item);
    }
    return base;
  }, [items]);

  function handleDragStart(e: React.DragEvent, itemId: string) {
    setDraggedId(itemId);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", itemId);
  }

  function handleDragOver(e: React.DragEvent, colKey: OtStatus) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragOverCol(colKey);
  }

  function handleDrop(e: React.DragEvent, colKey: OtStatus) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || draggedId;
    setDraggedId(null);
    setDragOverCol(null);
    if (!id) return;
    const item = items.find((i) => i.id === id);
    if (!item || item.stage === colKey) return;
    void onMoved(id, colKey);
  }

  return (
    <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {WORKSHOP_BOARD_COLUMNS.map((column) => {
        const rows = grouped[column.key];
        const tone = COLUMN_TONE[column.key] ?? DEFAULT_TONE;
        const isOver = dragOverCol === column.key;
        return (
          <section
            key={column.key}
            data-column={column.key}
            className={`flex flex-col overflow-hidden rounded-xl border bg-slate-50/60 transition-colors ${isOver ? "border-[#0f2a44] ring-2 ring-[#0f2a44]/20" : "border-slate-200"}`}
            onDragOver={(e) => handleDragOver(e, column.key)}
            onDragLeave={() => setDragOverCol(null)}
            onDrop={(e) => handleDrop(e, column.key)}
          >
            <header className={`flex items-center justify-between gap-3 px-4 py-3 ${tone.band}`}>
              <div className="min-w-0">
                <h3 className="text-[18px] font-extrabold leading-tight">{column.title}</h3>
                <p className="text-[14px] opacity-80">{column.subtitle}</p>
              </div>
              <span className="inline-flex min-w-[2.25rem] items-center justify-center rounded-full bg-white px-2 py-1 text-[16px] font-extrabold text-[#0f2a44]">
                {rows.length}
              </span>
            </header>
            <div className={`flex-1 space-y-3 p-3 ${isOver ? "bg-slate-100" : ""}`}>
              {rows.length === 0 ? (
                <div className={`rounded-xl border-2 border-dashed p-4 text-center text-[15px] ${isOver ? "border-[#0f2a44]/40 text-[#0f2a44]" : "border-slate-200 text-slate-500"}`}>
                  {isOver ? "Soltar aquí" : "Nada aquí ahora mismo."}
                </div>
              ) : null}
              {rows.map((item) => (
                <div
                  key={`${item.id}-${item.stage}`}
                  id={`ot-${item.id}`}
                  className={flashId === item.id ? "rounded-xl ring-4 ring-[#0f2a44]/20" : ""}
                >
                  <div
                    draggable
                    onDragStart={(e) => handleDragStart(e, item.id)}
                    onDragEnd={() => { setDraggedId(null); setDragOverCol(null); }}
                    style={{ cursor: "grab", userSelect: "none", opacity: draggedId === item.id ? 0.4 : 1 }}
                  >
                    <MoveCard item={item} currentRole={currentRole} onMoved={onMoved} busy={busy} bar={tone.bar} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function QuickTile({ href, icon, label, danger }: { href: string; icon: IconName; label: string; danger?: boolean }) {
  return (
    <Link href={href} className={`flex flex-col items-center gap-2 rounded-xl border p-4 text-center ${danger ? "border-red-200 bg-red-50 text-red-600" : "border-slate-200 bg-white text-[#0f2a44]"}`}>
      <I name={icon} className="h-7 w-7" />
      <span className="text-[16px] font-bold">{label}</span>
    </Link>
  );
}

function FeatureLink({ href, icon, eyebrow, title, sub }: { href: string; icon: IconName; eyebrow?: string; title: string; sub: string }) {
  return (
    <Link href={href} className="flex w-full items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 hover:bg-slate-50">
      <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[#0f2a44]">
        <I name={icon} className="h-7 w-7" />
      </span>
      <span className="min-w-0 flex-1">
        {eyebrow ? <span className="block text-[14px] font-extrabold uppercase tracking-wide text-amber-600">{eyebrow}</span> : null}
        <span className="block truncate text-[20px] font-extrabold text-[#0f2a44]">{title}</span>
        <span className="block truncate text-[16px] text-slate-600">{sub}</span>
      </span>
      <I name="chevron" className="h-6 w-6 shrink-0 text-slate-500" />
    </Link>
  );
}

// ── Pantalla ───────────────────────────────────────────────

function TallerPageContent() {
  const { activeUser } = useSession();
  const searchParams = useSearchParams();
  const currentRole = (activeUser?.roles?.[0] ?? "Administración") as Role;
  const currentUserId = activeUser?.id ?? "";
  const activeUserName = activeUser?.name ?? "Usuario";

  const [items, setItems] = useState<OtItem[]>([]);
  const [helpRequests, setHelpRequests] = useState<HelpRequest[]>([]);
  const [q, setQ] = useState("");
  const [flashId, setFlashId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isMoving, setIsMoving] = useState(false);
  const today = useMemo(() => todayYmd(), []);

  async function loadFromApi() {
    setError("");
    try {
      const rows = await listWorkOrders();
      setItems(rows);
      setHelpRequests(listOpenHelpRequests());
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el taller.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadFromApi();

    const onFocus = () => void loadFromApi();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void loadFromApi();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    const newId = searchParams.get("new");
    if (!newId) return;
    setFlashId(newId);
    const timer = setTimeout(() => setFlashId(null), 2200);
    return () => clearTimeout(timer);
  }, [searchParams]);

  const roleVisibleItems = useMemo(
    () => [...filterOrdersForRoleDay(items, currentRole, today)].sort((a, b) => orderSortWeight(a).localeCompare(orderSortWeight(b))),
    [items, currentRole, today],
  );

  const filteredItems = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return roleVisibleItems;
    return roleVisibleItems.filter((item) => (
      item.id.toLowerCase().includes(query) ||
      item.plate.toLowerCase().includes(query) ||
      item.title.toLowerCase().includes(query) ||
      statusLabel(item.stage).toLowerCase().includes(query)
    ));
  }, [roleVisibleItems, q]);

  const todaysItems = useMemo(() => [...items.filter((item) => isOrderForDay(item, today))].sort((a, b) => orderSortWeight(a).localeCompare(orderSortWeight(b))), [items, today]);
  const programmedToday = useMemo(() => todaysItems.filter((item) => item.stage === "PROGRAMADA"), [todaysItems]);
  const openToday = useMemo(() => todaysItems.filter((item) => item.stage !== "CERRADO" && item.stage !== "FACTURADO"), [todaysItems]);
  const supervisorItems = useMemo(() => filteredItems.filter((item) => ["PROGRAMADA", "RECEPCION", "REPARACION", "QC", "LISTO_ENTREGA", "DIAGNOSTICO"].includes(item.stage)), [filteredItems]);
  const urgentItems = useMemo(() => filteredItems.filter((item) => item.prio === "Urgente"), [filteredItems]);
  const blockedItems = useMemo(() => filteredItems.filter((item) => isDelayStage(item)), [filteredItems]);
  const inventoryWaiting = useMemo(() => filteredItems.filter((item) => item.stage === "REPARACION" || item.stage === "RECEPCION" || item.stage === "DIAGNOSTICO"), [filteredItems]);
  const accountingItems = useMemo(() => filteredItems.filter((item) => ["LISTO_ENTREGA", "ENTREGADO", "FACTURADO"].includes(item.stage)), [filteredItems]);
  const assignedToday = useMemo(() => {
    const mine = roleVisibleItems.filter((item) => item.assignedToUserId && item.assignedToUserId === currentUserId);
    return mine.length > 0 ? mine : roleVisibleItems;
  }, [roleVisibleItems, currentUserId]);
  const currentWork = useMemo(() => pickCurrentWork(assignedToday), [assignedToday]);

  async function moveItem(id: string, nextStage: OtStatus) {
    if (isMoving) return;
    const current = items.find((item) => item.id === id);
    if (!current) return;
    const canStandard = canRoleMoveOt(currentRole, current.stage, nextStage);
    const canForce = currentRole === "Administración" || currentRole === "Oficina" || currentRole === "Jefe de Taller";
    if (!canStandard && !canForce) {
      window.alert("No puedes mover este trabajo desde aquí.");
      return;
    }
    setIsMoving(true);
    try {
      const updated = await updateWorkOrderStatus({
        id,
        toStatus: nextStage,
        actorRole: currentRole,
        actorName: activeUserName,
        reason: `Cambio desde taller a ${statusLabel(nextStage)}`,
        force: !canStandard,
        origin: "web",
      });
      setItems((prev) => prev.map((item) => (item.id === id ? updated : item)));
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "No se pudo mover el trabajo.");
    } finally {
      setIsMoving(false);
    }
  }

  const board = (
    <BoardSection items={supervisorItems} currentRole={currentRole} onMoved={moveItem} busy={isMoving} flashId={flashId} />
  );

  // ── Vistas por rol ─────────────────────────────────────

  function renderTecnico() {
    const currentHref = currentWork && (currentWork.stage === "REPARACION" || currentWork.stage === "QC") ? "/tecnico/simple" : `/ordenes/${currentWork?.id}`;
    return (
      <div>
        <KpiStrip items={[
          { label: "Mi trabajo", value: currentWork ? 1 : 0, note: "En marcha", color: "navy", href: "/tecnico/simple" },
          { label: "Hoy", value: assignedToday.length, note: "Trabajos del día", color: "amber", href: "/ordenes" },
          { label: "Listos", value: assignedToday.filter((i) => i.stage === "LISTO_ENTREGA").length, note: "Para entregar", color: "green", href: "/ordenes" },
        ]} />

        <Eyebrow>Trabajo actual</Eyebrow>
        {currentWork ? (
          <Link href={currentHref} className="relative block overflow-hidden rounded-xl border border-slate-200 bg-white py-5 pl-7 pr-5 hover:bg-slate-50">
            <span className="absolute inset-y-0 left-0 w-1.5 bg-[#0f2a44]" aria-hidden="true" />
            <span className="block text-[44px] font-extrabold leading-none tracking-tight text-[#0f2a44]">{currentWork.plate}</span>
            <span className="mt-2 block text-[19px] text-slate-700">{currentWork.title}</span>
            <span className="mt-4 flex items-center justify-between gap-3">
              <StepPill step={stepOf(currentWork.stage)} />
              <span className="inline-flex items-center gap-1 rounded-xl bg-[#0f2a44] px-5 py-3 text-[18px] font-bold text-white">
                Empezar <I name="chevron" className="h-5 w-5" strokeWidth={2.4} />
              </span>
            </span>
          </Link>
        ) : (
          <div className="rounded-xl border-2 border-dashed border-slate-300">
            <Empty>Hoy no tienes trabajo pendiente</Empty>
          </div>
        )}

        {currentWork && (
          <div className="mt-4 grid grid-cols-3 gap-3">
            <QuickTile href={`/ordenes/${currentWork.id}#fotos`} icon="camera" label="Foto" />
            <QuickTile href={`/ordenes/${currentWork.id}#material`} icon="box" label="Material" />
            <QuickTile href="/tecnico/simple" icon="alert" label="Ayuda" danger />
          </div>
        )}
      </div>
    );
  }

  function renderJefe() {
    return (
      <div>
        <KpiStrip items={[
          { label: "Atascos", value: blockedItems.length, note: "Sin mover", color: "amber", href: "/taller" },
          { label: "Ayudas", value: helpRequests.length, note: "Esperando respuesta", color: "rose", href: "/taller" },
          { label: "Urgentes", value: urgentItems.length, note: "No retrasar", color: "rose", href: "/ordenes" },
          { label: "Listos", value: roleVisibleItems.filter((i) => i.stage === "LISTO_ENTREGA").length, note: "Para entregar", color: "green", href: "/ordenes" },
        ]} />
        <HelpList title="Ayudas activas" helps={helpRequests.slice(0, 3)} />
        <SectionHeader title="Estado del taller" right={`${supervisorItems.length} trabajos`} />
        {board}
      </div>
    );
  }

  function renderOficina() {
    return (
      <div>
        <KpiStrip items={[
          { label: "Llegadas", value: programmedToday.length, note: "Hoy", color: "amber", href: "/ordenes" },
          { label: "Abiertos", value: openToday.length, note: "En curso", color: "navy", href: "/ordenes" },
          { label: "Listos", value: roleVisibleItems.filter((i) => i.stage === "LISTO_ENTREGA").length, note: "Avisar", color: "green", href: "/ordenes" },
        ]} />
        <SectionHeader title="Fases del taller" right={`${supervisorItems.length} trabajos`} />
        {board}
      </div>
    );
  }

  function renderAdmin() {
    return (
      <div>
        <KpiStrip items={[
          { label: "Activos", value: filteredItems.length, note: "En operación", color: "navy", href: "/ordenes" },
          { label: "Atascos", value: blockedItems.length, note: "Sin mover", color: "amber", href: "/taller" },
          { label: "Ayudas", value: helpRequests.length, note: "Esperando", color: "rose", href: "/taller" },
          { label: "Listos", value: filteredItems.filter((i) => i.stage === "LISTO_ENTREGA").length, note: "Para avisar", color: "green", href: "/ordenes" },
        ]} />
        <HelpList title="Ayudas activas" helps={helpRequests.slice(0, 3)} />
        <SectionHeader title="Estado del taller" right={`${supervisorItems.length} trabajos`} />
        {board}
      </div>
    );
  }

  function renderInventario() {
    return (
      <div>
        <KpiStrip items={[
          { label: "Solicitudes", value: helpRequests.length, note: "Pendientes", color: helpRequests.length > 0 ? "rose" : "slate", href: "/inventario" },
          { label: "Esperando", value: inventoryWaiting.length, note: "Material", color: "amber", href: "/inventario" },
        ]} />
        <div className="mt-4">
          <FeatureLink href="/inventario" icon="box" title="Abrir inventario" sub="Escanea, revisa stock y gestiona movimientos" />
        </div>
        <HelpList title="Solicitudes de material" helps={helpRequests.slice(0, 4)} hrefSuffix="#material" showTech={false} />
        {inventoryWaiting.length > 0 && (
          <div>
            <SectionHeader title="Trabajos esperando material" right={`${inventoryWaiting.length}`} />
            {inventoryWaiting.slice(0, 5).map((item) => (
              <OrderMiniCard key={item.id} item={item} primaryLabel="Ver solicitud" primaryHref={`/ordenes/${item.id}#material`} secondaryHref="/inventario" secondaryLabel="Inventario" />
            ))}
          </div>
        )}
      </div>
    );
  }

  function renderContabilidad() {
    return (
      <div>
        <KpiStrip items={[
          { label: "Para cobrar", value: accountingItems.filter((i) => i.stage === "LISTO_ENTREGA" || i.stage === "ENTREGADO").length, note: "Entregados", color: "amber", href: "/ordenes" },
          { label: "Pendientes", value: accountingItems.length, note: "Sin cerrar", color: "navy", href: "/ordenes" },
        ]} />
        {accountingItems[0] && (
          <div className="mt-4">
            <FeatureLink href={`/ordenes/${accountingItems[0].id}`} icon="clipboard" eyebrow="Primero cerrar" title={accountingItems[0].plate} sub={accountingItems[0].title} />
          </div>
        )}
        <SectionHeader title="Pendientes de cierre" right={`${accountingItems.length}`} />
        {accountingItems.slice(0, 6).map((item) => (
          <OrderMiniCard key={item.id} item={item} primaryLabel="Abrir trabajo" primaryHref={`/ordenes/${item.id}`} />
        ))}
        {accountingItems.length === 0 && <Empty>Nada pendiente de cierre o facturación.</Empty>}
      </div>
    );
  }

  function renderByRole() {
    if (currentRole === "Técnico") return renderTecnico();
    if (currentRole === "Jefe de Taller") return renderJefe();
    if (currentRole === "Oficina") return renderOficina();
    if (currentRole === "Inventario") return renderInventario();
    if (currentRole === "Contabilidad") return renderContabilidad();
    return renderAdmin();
  }

  return (
    <Shell wide>
      <PageHeader
        title="Taller"
        subtitle={<><b className="font-semibold text-slate-700">{activeUserName}</b> · {roleIntro(currentRole)}</>}
        right={<span className="mb-1 inline-flex shrink-0 rounded-lg bg-slate-100 px-3 py-1 text-[16px] font-semibold text-[#0f2a44]">{currentRole}</span>}
      />

      {currentRole !== "Técnico" && (
        <div className="mb-5">
          <SearchBox value={q} onChange={setQ} placeholder="Buscar matrícula, número o trabajo…" />
        </div>
      )}

      {error ? <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p> : null}

      {loading ? <Empty>Cargando taller...</Empty> : renderByRole()}
    </Shell>
  );
}

export default function TallerPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-white p-6 text-[17px] text-slate-500">Cargando taller...</main>}>
      <TallerPageContent />
    </Suspense>
  );
}
