'use client';

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Empty, PageHeader, Shell, TextLink, Toast } from "../../../components/ds";
import { euros, fechaCorta } from "../../../core/albaranesApi";
import { anularPedido, fotoPedido, getPedido, type Pedido } from "../../../core/pedidosApi";

const cuando = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });

export default function PedidoPage() {
  const { id } = useParams<{ id: string }>();
  const [p, setP] = useState<Pedido | null>(null);
  const [foto, setFoto] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let vivo = true;
    getPedido(id)
      .then(async (r) => {
        if (!vivo) return;
        setP(r);
        if (new URLSearchParams(window.location.search).has("nuevo")) {
          setToast("Pedido guardado.");
          setTimeout(() => setToast(""), 3000);
          window.history.replaceState(null, "", window.location.pathname);
        }
        if (r.conFoto) {
          const f = await fotoPedido(id);
          if (vivo) setFoto(f.foto);
        }
      })
      .catch((e) => vivo && setError(e instanceof Error ? e.message : "No se pudo abrir el pedido."));
    return () => { vivo = false; };
  }, [id]);

  async function anular() {
    if (!p || busy || !window.confirm(`¿Anular el pedido ${p.numero}? Dejará de sumar en el mes.`)) return;
    setBusy(true);
    setError("");
    try {
      setP(await anularPedido(id));
      setToast("Pedido anulado.");
      setTimeout(() => setToast(""), 3000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo anular.");
    } finally {
      setBusy(false);
    }
  }

  const fila = (k: string, v: string) => v && (
    <div className="flex justify-between gap-4 border-b border-slate-200 py-3 text-[17px]"><span className="text-slate-500">{k}</span><span className="text-right font-bold text-[#0f2a44]">{v}</span></div>
  );

  return (
    <Shell back="/inventario/pedidos" wide>
      <p className="mb-2 hidden lg:block"><TextLink href="/inventario/pedidos">‹ Pedidos</TextLink></p>
      {error && <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!p ? !error && <Empty>Cargando…</Empty> : (
        <>
          <PageHeader title={`Pedido ${p.numero}`} subtitle={`${p.proveedor} · ${fechaCorta(p.fecha)}`} />
          {p.anulado && <p className="mb-4 rounded-xl bg-slate-100 px-4 py-3 text-[16px] font-semibold text-slate-700">Anulado{p.anuladoPor ? ` por ${p.anuladoPor}` : ""}.</p>}
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              {fila("Importe", euros(p.importe))}
              {fila("Producto", p.producto)}
              {fila("Vehículo", p.vehiculo)}
              {fila("Litros", p.litros === null ? "" : String(p.litros).replace(".", ","))}
              {fila("Lo firma", p.firmadoPor)}
              {fila("CIF", p.cif)}
              {fila("Guardado", `${cuando(p.guardadoEl)}${p.guardadoPor ? ` · ${p.guardadoPor}` : ""}`)}
              {!p.anulado && <p className="mt-5"><TextLink onClick={() => void anular()}>Anular este pedido</TextLink></p>}
            </div>
            {foto && (
              <a href={foto} target="_blank" rel="noopener" className="self-start overflow-hidden rounded-2xl border border-slate-200">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={foto} alt={`Vale ${p.numero}`} className="block w-full" />
              </a>
            )}
          </div>
        </>
      )}
      <Toast message={toast} />
    </Shell>
  );
}
