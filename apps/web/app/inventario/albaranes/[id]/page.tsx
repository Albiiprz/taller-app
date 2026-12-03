'use client';

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Empty, PageHeader, Shell, TextLink, Toast } from "../../../components/ds";
import { Hojas } from "../../../components/MaterialPedido";
import { fotoMaterial } from "../../../core/materialApi";
import { anularAlbaran, euros, fechaCorta, fotoAlbaran, getAlbaran, type AlbaranGuardado } from "../../../core/albaranesApi";

const cuando = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });

export default function AlbaranPage() {
  const { id } = useParams<{ id: string }>();
  const [a, setA] = useState<AlbaranGuardado | null>(null);
  const [fotos, setFotos] = useState<string[]>([]);
  const [pedidos, setPedidos] = useState<Record<string, string[]>>({});
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let vivo = true;
    getAlbaran(id)
      .then(async (r) => {
        if (!vivo) return;
        setA(r);
        if (new URLSearchParams(window.location.search).has("nuevo")) {
          setToast("Guardado. Las piezas ya están en el inventario.");
          setTimeout(() => setToast(""), 4000);
          window.history.replaceState(null, "", window.location.pathname);
        }
        for (let n = 1; n <= r.fotos; n++) {
          const f = await fotoAlbaran(id, n);
          if (vivo) setFotos((v) => [...v.slice(0, n - 1), f]);
        }
        for (const p of r.pedidos) {
          const g: string[] = [];
          for (let n = 1; n <= p.fotos; n++) g.push(await fotoMaterial(p.id, n));
          if (vivo) setPedidos((x) => ({ ...x, [p.id]: g }));
        }
      })
      .catch((e) => vivo && setError(e instanceof Error ? e.message : "No se pudo abrir el albarán."));
    return () => { vivo = false; };
  }, [id]);

  async function anular() {
    if (!a || busy || !window.confirm(`¿Anular el albarán ${a.numero}? Se quitarán del inventario las unidades que sumó.`)) return;
    setBusy(true);
    setError("");
    try {
      setA(await anularAlbaran(id));
      setToast("Anulado. Se han quitado las unidades.");
      setTimeout(() => setToast(""), 4000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo anular.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell back={a ? `/inventario/albaranes/carpeta/${encodeURIComponent(a.carpeta)}` : "/inventario/albaranes"} wide>
      {error && <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!a ? !error && <Empty>Cargando…</Empty> : (
        <>
          <p className="mb-2 hidden lg:block"><TextLink href={`/inventario/albaranes/carpeta/${encodeURIComponent(a.carpeta)}`}>‹ Albaranes de {a.proveedor.nombre}</TextLink></p>
          <PageHeader title={a.proveedor.nombre} subtitle={`Albarán nº ${a.numero} · ${fechaCorta(a.fecha)}${a.proveedor.cif ? ` · CIF ${a.proveedor.cif}` : ""}`} />
          {a.anuladoEl && <p className="mb-4 rounded-xl bg-slate-100 px-4 py-3 text-[16px] font-semibold text-slate-700">Anulado el {cuando(a.anuladoEl)}{a.anuladoPor ? ` por ${a.anuladoPor}` : ""}.</p>}
          <div className="lg:grid lg:grid-cols-[1fr_300px] lg:items-start lg:gap-8">
            <div>
              {a.lineas.map((l, i) => (
                <div key={i} className="flex items-start justify-between gap-4 border-b border-slate-200 py-3.5">
                  <div className="min-w-0">
                    <p className="text-[18px] font-bold text-[#0f2a44]">{l.productName ?? l.descripcion}{l.nueva && <span className="ml-2 rounded-md bg-green-50 px-2 py-0.5 text-[13px] font-semibold text-green-700">Nueva</span>}</p>
                    <p className="text-[15px] text-slate-500">
                      {[l.referencia && `Ref. ${l.referencia}`, l.productName && l.descripcion !== l.productName && l.descripcion, l.precio !== null && `${euros(l.precio)}${l.dto ? ` − ${String(l.dto).replace(".", ",")} %` : ""}`, !l.productId && "No fue al inventario"].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[18px] font-extrabold tabular-nums text-[#0f2a44]">{l.cantidad > 0 && l.productId ? "+" : ""}{l.cantidad} ud.</p>
                    <p className="text-[15px] tabular-nums text-slate-500">{euros(l.importe)}</p>
                  </div>
                </div>
              ))}
              {(a.base !== null || a.total !== null) && (
                <div className="ml-auto mt-4 max-w-xs space-y-1 text-[17px] text-slate-700">
                  <p className="flex justify-between"><span>Base</span><span className="tabular-nums">{euros(a.base)}</span></p>
                  <p className="flex justify-between"><span>IVA</span><span className="tabular-nums">{euros(a.iva)}</span></p>
                  <p className="flex justify-between font-extrabold text-[#0f2a44]"><span>Total</span><span className="tabular-nums">{euros(a.total)}</span></p>
                </div>
              )}
              <p className="mt-5 text-[15px] text-slate-500">Guardado el {cuando(a.guardadoEl)}{a.guardadoPor ? ` por ${a.guardadoPor}` : ""}.</p>
              {!a.anuladoEl && <p className="mt-3"><TextLink onClick={() => void anular()}>{busy ? "Anulando…" : "Anular este albarán"}</TextLink></p>}
            </div>
            <aside className="mt-6 space-y-6 lg:mt-0">
              <Hojas titulo={`Albarán ${a.numero}`} fotos={fotos} />
              {a.pedidos.map((p) => (
                <Hojas key={p.id} titulo={`Pedido ${p.numero}`} fotos={pedidos[p.id] ?? []}
                  boton={<Link href={`/inventario/pedidos/material/${p.id}`} className="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-[16px] font-bold text-[#0f2a44] hover:bg-slate-50">Ver pedido</Link>} />
              ))}
            </aside>
          </div>
        </>
      )}
      <Toast message={toast} />
    </Shell>
  );
}
