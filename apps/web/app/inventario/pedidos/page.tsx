'use client';

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import AlmacenTabs from "../../components/AlmacenTabs";
import { Button, Empty, I, PageHeader, SearchBox, Segmented, Shell } from "../../components/ds";
import { FilaMaterial } from "../../components/MaterialPedido";
import { euros, fechaCorta } from "../../core/albaranesApi";
import { listarMaterial, porLlegar, type Material } from "../../core/materialApi";
import { listarPedidos, type Pedido } from "../../core/pedidosApi";

const plano = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const mesDe = (ymd: string) => {
  const t = new Date(`${ymd}T12:00:00`).toLocaleDateString("es-ES", { month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Pedidos: los de material (por llegar y recibidos) y los vales de la gasolinera, por meses y con su total. */
export default function PedidosPage() {
  const router = useRouter();
  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [material, setMaterial] = useState<Material[] | null>(null);
  const [parte, setParte] = useState<"llegar" | "recibidos" | "gasolina">("llegar");
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    listarMaterial().then(setMaterial).catch((e) => setError(e instanceof Error ? e.message : "No se pudieron cargar los pedidos."));
    listarPedidos().then(setLista).catch((e) => setError(e instanceof Error ? e.message : "No se pudieron cargar los pedidos."));
  }, []);

  const meses = useMemo(() => {
    const t = plano(q.trim());
    const vistos = (lista ?? []).filter((p) => !t || plano([p.numero, p.vehiculo, p.producto, p.proveedor, p.firmadoPor, String(p.importe).replace(".", ","), fechaCorta(p.fecha)].join(" ")).includes(t));
    const m = new Map<string, Pedido[]>();
    for (const p of vistos) m.set(p.fecha.slice(0, 7), [...(m.get(p.fecha.slice(0, 7)) ?? []), p]);
    return [...m.values()];
  }, [lista, q]);

  const pendientes = (material ?? []).filter(porLlegar);
  const t = plano(q.trim());
  const vistos = (parte === "llegar" ? pendientes : (material ?? []).filter((m) => !porLlegar(m)).reverse())
    .filter((m) => !t || plano([m.proveedor, m.numero, ...m.otros, m.nuestra, m.para?.tipo === "cliente" ? m.para.nombre : "", ...m.albaranes.map((a) => a.numero), ...m.lineas.flatMap((l) => [l.referencia, l.descripcion])].join(" ")).includes(t));

  return (
    <Shell wide>
      <PageHeader title="Almacén" />
      <AlmacenTabs />
      <Button full size="lg" icon="camera" onClick={() => router.push("/inventario/pedidos/nuevo")}>Añadir pedido</Button>
      <div className="mt-5"><Segmented value={parte} onChange={setParte} options={[{ value: "llegar", label: `Por llegar${pendientes.length ? ` (${pendientes.length})` : ""}` }, { value: "recibidos", label: "Recibidos" }, { value: "gasolina", label: "Gasolina" }]} /></div>
      <div className="mt-3"><SearchBox value={q} onChange={setQ} placeholder={parte === "gasolina" ? "Buscar: número, vehículo, importe o quién firma" : "Buscar: cliente, proveedor, número o pieza"} /></div>
      {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {parte !== "gasolina" && (
        <div className="mt-3">
          {!material && !error && <Empty>Cargando…</Empty>}
          {material && vistos.length === 0 && <Empty>{t ? "No hay ninguno con eso." : parte === "llegar" ? "No hay ningún pedido por llegar." : "Todavía no se ha recibido ninguno."}</Empty>}
          {vistos.map((m) => <FilaMaterial key={m.id} m={m} />)}
        </div>
      )}
      {parte === "gasolina" && !lista && !error && <Empty>Cargando…</Empty>}
      {parte === "gasolina" && lista && meses.length === 0 && <Empty>{q.trim() ? "No hay ninguno con eso." : "Todavía no hay vales. Haz una foto al primero."}</Empty>}
      {parte === "gasolina" && meses.map((ps) => {
        const buenos = ps.filter((p) => !p.anulado);
        return (
          <section key={ps[0].fecha.slice(0, 7)} className="mt-6">
            <div className="flex items-baseline justify-between gap-3 border-b-2 border-[#0f2a44] pb-1.5">
              <h2 className="text-[20px] font-extrabold tracking-tight text-[#0f2a44]">{mesDe(ps[0].fecha)}</h2>
              <p className="text-[17px] text-slate-600">{buenos.length} {buenos.length === 1 ? "pedido" : "pedidos"} · <b className="text-[#0f2a44]">{euros(buenos.reduce((a, p) => a + p.importe, 0))}</b></p>
            </div>
            {ps.map((p) => (
              <Link key={p.id} href={`/inventario/pedidos/${p.id}`} className={`flex items-center gap-3 border-b border-slate-200 py-3.5 hover:bg-slate-50 ${p.anulado ? "opacity-50" : ""}`}>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[18px] font-extrabold tracking-tight text-[#0f2a44] ${p.anulado ? "line-through" : ""}`}>{p.producto}{p.vehiculo ? ` · ${p.vehiculo}` : ""}</span>
                  <span className="block truncate text-[15px] text-slate-500">{fechaCorta(p.fecha)} · nº {p.numero}{p.firmadoPor ? ` · ${p.firmadoPor}` : ""}{p.anulado ? " · anulado" : ""}</span>
                </span>
                <b className="shrink-0 text-[18px] tabular-nums text-[#0f2a44]">{euros(p.importe)}</b>
                <I name="chevron" className="h-5 w-5 shrink-0 text-slate-400" />
              </Link>
            ))}
          </section>
        );
      })}
    </Shell>
  );
}
