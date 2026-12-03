'use client';

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlbaranFila, encaja } from "../../components/AlbaranFila";
import { Button, Empty, I, PageHeader, SearchBox, Shell, TextLink } from "../../components/ds";
import { fechaCorta, listarAlbaranes, type AlbaranResumen } from "../../core/albaranesApi";

type Carpeta = { key: string; nombre: string; cuantos: number; ultimo: string };

/** Albaranes: una carpeta por proveedor. El buscador mira en todas a la vez. */
export default function AlbaranesPage() {
  const router = useRouter();
  const [lista, setLista] = useState<AlbaranResumen[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    listarAlbaranes().then(setLista).catch((e) => setError(e instanceof Error ? e.message : "No se pudieron cargar los albaranes."));
  }, []);

  const carpetas = useMemo(() => {
    const m = new Map<string, Carpeta>();
    // Vienen de más nuevo a más antiguo: el nombre de la carpeta es el último que se usó
    for (const a of lista ?? []) {
      const c = m.get(a.carpeta) ?? { key: a.carpeta, nombre: a.proveedor, cuantos: 0, ultimo: "" };
      if (!a.anulado) {
        c.cuantos += 1;
        if (a.fecha > c.ultimo) c.ultimo = a.fecha;
      }
      m.set(a.carpeta, c);
    }
    return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [lista]);

  const buscando = q.trim() !== "";
  const vistos = buscando ? (lista ?? []).filter((a) => encaja(a, q)) : [];

  return (
    <Shell back="/inventario" wide>
      <p className="mb-2 hidden lg:block"><TextLink href="/inventario">‹ Inventario</TextLink></p>
      <PageHeader title="Albaranes" subtitle="Una carpeta por proveedor" />
      <Button full size="lg" icon="camera" onClick={() => router.push("/inventario/albaranes/nuevo")}>Añadir albarán</Button>
      <div className="mt-5">
        <SearchBox value={q} onChange={setQ} placeholder="Buscar en todas: proveedor, número o pieza" />
      </div>
      {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!lista && !error && <Empty>Cargando…</Empty>}
      {lista && buscando && (
        <div className="mt-2">
          {vistos.length === 0 ? <Empty>No hay ninguno con eso.</Empty> : vistos.map((a) => <AlbaranFila key={a.id} a={a} conProveedor />)}
        </div>
      )}
      {lista && !buscando && (
        carpetas.length === 0 ? <Empty>Todavía no hay albaranes. Haz una foto al primero.</Empty> : (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {carpetas.map((c) => (
              <Link key={c.key} href={`/inventario/albaranes/carpeta/${encodeURIComponent(c.key)}`} className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-4 shadow-sm transition hover:bg-slate-50">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><I name="folder" className="h-8 w-8" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[19px] font-extrabold tracking-tight text-[#0f2a44]">{c.nombre}</span>
                  <span className="block truncate text-[15px] text-slate-500">
                    {c.cuantos} {c.cuantos === 1 ? "albarán" : "albaranes"}{c.ultimo && ` · último ${fechaCorta(c.ultimo)}`}
                  </span>
                </span>
                <I name="chevron" className="h-5 w-5 shrink-0 text-slate-400" />
              </Link>
            ))}
          </div>
        )
      )}
    </Shell>
  );
}
