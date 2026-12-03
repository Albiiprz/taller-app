'use client';

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Button, Empty, PageHeader, Shell, TextLink, Toast } from "../../../../components/ds";
import ParaQuien, { ParaChip } from "../../../../components/ParaQuien";
import { EstadoPedido, Hojas } from "../../../../components/MaterialPedido";
import { euros, fechaCorta, fotoAlbaran } from "../../../../core/albaranesApi";
import { anularMaterial, cambiarPara, cerrarMaterial, fotoMaterial, getMaterial, porLlegar, type Material, type Para } from "../../../../core/materialApi";

const cuando = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });

/** Pedido de material: su hoja, lo que falta por llegar y, cuando llega, su albarán al lado. */
export default function MaterialPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [m, setM] = useState<Material | null>(null);
  const [fotos, setFotos] = useState<string[]>([]);
  const [notas, setNotas] = useState<Record<string, string[]>>({});
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [cambiando, setCambiando] = useState(false);

  const decir = (t: string) => { setToast(t); setTimeout(() => setToast(""), 4000); };

  useEffect(() => {
    let vivo = true;
    getMaterial(id)
      .then(async (r) => {
        if (!vivo) return;
        setM(r);
        if (new URLSearchParams(window.location.search).has("nuevo")) {
          decir("Pedido guardado. Está pendiente de llegar.");
          window.history.replaceState(null, "", window.location.pathname);
        }
        const f: string[] = [];
        for (let n = 1; n <= r.fotos; n++) f.push(await fotoMaterial(id, n));
        if (vivo) setFotos(f);
        for (const a of r.albaranes) {
          const g: string[] = [];
          for (let n = 1; n <= a.fotos; n++) g.push(await fotoAlbaran(a.id, n));
          if (vivo) setNotas((x) => ({ ...x, [a.id]: g }));
        }
      })
      .catch((e) => vivo && setError(e instanceof Error ? e.message : "No se pudo abrir el pedido."));
    return () => { vivo = false; };
  }, [id]);

  async function hacer(pregunta: string, f: () => Promise<Material>, hecho: string) {
    if (busy || !window.confirm(pregunta)) return;
    setBusy(true);
    setError("");
    try { setM(await f()); decir(hecho); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo hacer."); } finally { setBusy(false); }
  }

  async function guardarPara(p: Para | null) {
    if (!p || busy) return;
    setBusy(true);
    setError("");
    try { setM(await cambiarPara(id, p)); setCambiando(false); decir("Guardado para quién es."); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar."); } finally { setBusy(false); }
  }

  return (
    <Shell back="/inventario/pedidos" wide>
      <p className="mb-2 hidden lg:block"><TextLink href="/inventario/pedidos">‹ Pedidos</TextLink></p>
      {error && <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {!m ? !error && <Empty>Cargando…</Empty> : (
        <>
          <PageHeader title={m.proveedor} subtitle={`Pedido nº ${m.numero}${m.entrega ? ` · entrega prevista ${fechaCorta(m.entrega)}` : ""}`} />
          <p className="mb-4"><EstadoPedido m={m} /></p>
          {m.estado !== "anulado" && (cambiando || (!m.para && porLlegar(m))
            ? <div className="mb-5"><ParaQuien value={cambiando ? null : m.para} onChange={(p) => void guardarPara(p)} />{cambiando && <p className="mt-2"><TextLink onClick={() => setCambiando(false)}>Dejarlo como estaba</TextLink></p>}</div>
            : m.para && <p className="mb-5 flex flex-wrap items-center gap-4"><ParaChip para={m.para} grande /><TextLink onClick={() => setCambiando(true)}>Cambiar</TextLink></p>)}
          {porLlegar(m) && <Button full size="lg" kind="success" icon="check" onClick={() => router.push(`/inventario/albaranes/nuevo?pedido=${m.id}`)}>Recibido</Button>}
          {porLlegar(m) && <p className="mt-2 text-center text-[15px] text-slate-500">Pulsa cuando llegue: se pide la foto del albarán y se comprueba solo.</p>}
          <div className="mt-5 lg:grid lg:grid-cols-[1fr_1fr] lg:items-start lg:gap-8">
            <div>
              {m.lineas.map((l) => (
                <div key={l.n} className="flex items-start justify-between gap-4 border-b border-slate-200 py-3.5">
                  <div className="min-w-0">
                    <p className="text-[18px] font-bold text-[#0f2a44]">{l.descripcion || l.referencia}</p>
                    <p className="text-[15px] text-slate-500">{[l.referencia && `Ref. ${l.referencia}`, l.precio !== null && euros(l.precio)].filter(Boolean).join(" · ")}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[18px] font-extrabold tabular-nums text-[#0f2a44]">{l.cantidad} ud.</p>
                    <p className={`text-[15px] font-semibold ${l.recibidas === l.cantidad ? "text-green-700" : l.recibidas > 0 ? "text-amber-700" : "text-slate-500"}`}>
                      {l.recibidas === 0 ? "No ha llegado" : l.recibidas < l.cantidad ? `Han llegado ${l.recibidas}` : l.recibidas > l.cantidad ? `Han llegado ${l.recibidas}, sobran ${l.recibidas - l.cantidad}` : "Ha llegado"}
                    </p>
                  </div>
                </div>
              ))}
              {(m.base !== null || m.total !== null) && (
                <div className="ml-auto mt-4 max-w-xs space-y-1 text-[17px] text-slate-700">
                  <p className="flex justify-between"><span>Base</span><span className="tabular-nums">{euros(m.base)}</span></p>
                  <p className="flex justify-between"><span>IVA</span><span className="tabular-nums">{euros(m.iva)}</span></p>
                  <p className="flex justify-between font-extrabold text-[#0f2a44]"><span>Total</span><span className="tabular-nums">{euros(m.total)}</span></p>
                </div>
              )}
              <div className="mt-5 space-y-1 text-[15px] text-slate-500">
                {m.otros.length > 0 && <p>Otros números: {m.otros.join(", ")}</p>}
                {m.nuestra && <p>Nuestro nombre en el pedido: {m.nuestra}</p>}
                <p>Guardado el {cuando(m.guardadoEl)}{m.guardadoPor ? ` por ${m.guardadoPor}` : ""}.</p>
                {m.estado === "cerrado" && <p>Cerrado sin llegar todo{m.cerradoPor ? ` por ${m.cerradoPor}` : ""}.</p>}
                {m.estado === "anulado" && <p>Anulado{m.anuladoPor ? ` por ${m.anuladoPor}` : ""}.</p>}
              </div>
              <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
                {porLlegar(m) && m.albaranes.length > 0 && <TextLink onClick={() => void hacer("¿Lo que falta ya no va a llegar? El pedido saldrá de pendientes.", () => cerrarMaterial(id, true), "Pedido cerrado.")}>Lo que falta no va a llegar</TextLink>}
                {m.estado === "cerrado" && <TextLink onClick={() => void hacer("¿Volver a ponerlo como pendiente?", () => cerrarMaterial(id, false), "Vuelve a estar pendiente.")}>Volver a esperarlo</TextLink>}
                {porLlegar(m) && m.albaranes.length === 0 && <TextLink onClick={() => void hacer(`¿Anular el pedido ${m.numero}?`, () => anularMaterial(id), "Pedido anulado.")}>Anular este pedido</TextLink>}
              </div>
            </div>
            <aside className="mt-6 space-y-6 lg:mt-0">
              <Hojas titulo={`Pedido ${m.numero}`} fotos={fotos} />
              {m.albaranes.map((a) => (
                <Hojas key={a.id} titulo={`Albarán ${a.numero}`} fotos={notas[a.id] ?? []}
                  boton={<Link href={`/inventario/albaranes/${a.id}`} className="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-[16px] font-bold text-[#0f2a44] hover:bg-slate-50">Ver albarán</Link>} />
              ))}
            </aside>
          </div>
        </>
      )}
      <Toast message={toast} />
    </Shell>
  );
}
