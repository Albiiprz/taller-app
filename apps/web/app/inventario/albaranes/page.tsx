'use client';

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Empty, PageHeader, Row, SearchBox, Shell } from "../../components/ds";
import { euros, fechaCorta, listarAlbaranes, type AlbaranResumen } from "../../core/albaranesApi";

const plano = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Historial de albaranes de recambios. */
export default function AlbaranesPage() {
  const router = useRouter();
  const [lista, setLista] = useState<AlbaranResumen[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    listarAlbaranes().then(setLista).catch((e) => setError(e instanceof Error ? e.message : "No se pudieron cargar los albaranes."));
  }, []);

  const palabras = plano(q).split(/\s+/).filter(Boolean);
  const vistos = (lista ?? []).filter((a) => {
    const t = plano(`${a.proveedor} ${a.numero} ${fechaCorta(a.fecha)} ${a.texto}`);
    return palabras.every((p) => t.includes(p));
  });

  return (
    <Shell back="/inventario">
      <PageHeader title="Albaranes" subtitle="Recambios que han entrado" />
      <Button full size="lg" icon="camera" onClick={() => router.push("/inventario/albaranes/nuevo")}>Añadir albarán</Button>
      <div className="mt-5">
        <SearchBox value={q} onChange={setQ} placeholder="Proveedor, número o pieza" />
      </div>
      {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      <div className="mt-2">
        {!lista && !error && <Empty>Cargando…</Empty>}
        {lista && vistos.length === 0 && <Empty>{q ? "No hay ninguno con eso." : "Todavía no hay albaranes. Haz una foto al primero."}</Empty>}
        {vistos.map((a) => (
          <Row
            key={a.id}
            href={`/inventario/albaranes/${a.id}`}
            title={<span className={a.anulado ? "text-slate-400 line-through" : ""}>{a.proveedor}</span>}
            sub={`${fechaCorta(a.fecha)} · nº ${a.numero} · ${a.lineas} ${a.lineas === 1 ? "línea" : "líneas"}`}
            right={a.anulado
              ? <span className="shrink-0 rounded-lg bg-slate-100 px-3 py-1 text-[15px] font-semibold text-slate-600">Anulado</span>
              : <span className="shrink-0 text-[18px] font-bold tabular-nums text-[#0f2a44]">{euros(a.total ?? a.base)}</span>}
          />
        ))}
      </div>
    </Shell>
  );
}
