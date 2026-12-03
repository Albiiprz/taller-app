'use client';

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AlbaranFila, encaja } from "../../../../components/AlbaranFila";
import { Button, Empty, Field, inputCls, PageHeader, SearchBox, Shell, TextLink } from "../../../../components/ds";
import { euros, listarAlbaranes, type AlbaranResumen } from "../../../../core/albaranesApi";

type Periodo = "todo" | "mes" | "pasado" | "ano" | "fechas";
type Estado = "activos" | "anulados" | "todos";
type Orden = "nuevos" | "antiguos" | "importe";

const ymd = (d: Date) => d.toLocaleDateString("en-CA");
const importeDe = (a: AlbaranResumen) => a.total ?? a.base ?? 0;

/** Desde y hasta de cada periodo (vacío = sin límite). */
function limites(p: Periodo, desde: string, hasta: string): [string, string] {
  const h = new Date();
  if (p === "mes") return [ymd(new Date(h.getFullYear(), h.getMonth(), 1)), ymd(new Date(h.getFullYear(), h.getMonth() + 1, 0))];
  if (p === "pasado") return [ymd(new Date(h.getFullYear(), h.getMonth() - 1, 1)), ymd(new Date(h.getFullYear(), h.getMonth(), 0))];
  if (p === "ano") return [`${h.getFullYear()}-01-01`, `${h.getFullYear()}-12-31`];
  return p === "fechas" ? [desde, hasta] : ["", ""];
}

/** Los albaranes de un proveedor, con filtros. */
export default function CarpetaAlbaranesPage() {
  const key = decodeURIComponent(useParams<{ key: string }>().key);
  const router = useRouter();
  const [lista, setLista] = useState<AlbaranResumen[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [periodo, setPeriodo] = useState<Periodo>("todo");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [estado, setEstado] = useState<Estado>("activos");
  const [orden, setOrden] = useState<Orden>("nuevos");

  useEffect(() => {
    listarAlbaranes()
      .then((r) => setLista(r.filter((a) => a.carpeta === key)))
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudieron cargar los albaranes."));
  }, [key]);

  const vistos = useMemo(() => {
    const [d, h] = limites(periodo, desde, hasta);
    return (lista ?? [])
      .filter((a) => (estado === "todos" || a.anulado === (estado === "anulados")) && (!d || a.fecha >= d) && (!h || a.fecha <= h) && encaja(a, q))
      .sort((a, b) => (orden === "importe" ? importeDe(b) - importeDe(a) : orden === "antiguos" ? a.fecha.localeCompare(b.fecha) : b.fecha.localeCompare(a.fecha)));
  }, [lista, q, periodo, desde, hasta, estado, orden]);

  const total = vistos.filter((a) => !a.anulado).reduce((s, a) => s + importeDe(a), 0);
  const filtrado = q.trim() !== "" || periodo !== "todo" || estado !== "activos";
  const limpiar = () => { setQ(""); setPeriodo("todo"); setDesde(""); setHasta(""); setEstado("activos"); };

  return (
    <Shell back="/inventario/albaranes" wide>
      <p className="mb-2 hidden lg:block"><TextLink href="/inventario/albaranes">‹ Todas las carpetas</TextLink></p>
      <PageHeader
        title={lista?.[0]?.proveedor ?? "Albaranes"}
        right={<Button kind="outline" size="sm" icon="camera" className="shrink-0" onClick={() => router.push("/inventario/albaranes/nuevo")}>Añadir</Button>}
      />
      <SearchBox value={q} onChange={setQ} placeholder="Número, fecha, referencia o pieza" />
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Field label="Fechas">
          <select className={inputCls} value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)}>
            <option value="todo">Todas</option>
            <option value="mes">Este mes</option>
            <option value="pasado">Mes pasado</option>
            <option value="ano">Este año</option>
            <option value="fechas">Elegir fechas</option>
          </select>
        </Field>
        <Field label="Estado">
          <select className={inputCls} value={estado} onChange={(e) => setEstado(e.target.value as Estado)}>
            <option value="activos">Guardados</option>
            <option value="anulados">Anulados</option>
            <option value="todos">Todos</option>
          </select>
        </Field>
        <div className="col-span-2 lg:col-span-1">
          <Field label="Orden">
            <select className={inputCls} value={orden} onChange={(e) => setOrden(e.target.value as Orden)}>
              <option value="nuevos">Más nuevos primero</option>
              <option value="antiguos">Más antiguos primero</option>
              <option value="importe">Mayor importe primero</option>
            </select>
          </Field>
        </div>
        {periodo === "fechas" && (
          <>
            <Field label="Desde"><input type="date" className={inputCls} value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} /></Field>
            <Field label="Hasta"><input type="date" className={inputCls} value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} /></Field>
          </>
        )}
      </div>
      {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!lista && !error && <Empty>Cargando…</Empty>}
      {lista && (
        <>
          <div className="mt-5 flex items-center justify-between gap-3">
            <p className="text-[17px] font-bold text-[#0f2a44]">{vistos.length} {vistos.length === 1 ? "albarán" : "albaranes"} · {euros(total)}</p>
            {filtrado && <TextLink onClick={limpiar}>Quitar filtros</TextLink>}
          </div>
          {vistos.length === 0 ? <Empty>{filtrado ? "No hay ninguno con esos filtros." : "Esta carpeta está vacía."}</Empty> : vistos.map((a) => <AlbaranFila key={a.id} a={a} conProveedor={false} />)}
        </>
      )}
    </Shell>
  );
}
