'use client';

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useEscaner } from "./EscanerFoto";
import { Button, Field, I, inputCls, TextLink } from "./ds";
import { Hojas } from "./MaterialPedido";
import { encogerFoto, euros, proveedoresAlbaran, proveedorPorCif, type ProveedorAlbaran } from "../core/albaranesApi";
import { leerVale } from "../core/pedidosApi";
import ParaQuien from "./ParaQuien";
import { guardarMaterial, type MaterialLeido, type Para } from "../core/materialApi";

type Linea = { key: number; referencia: string; descripcion: string; cantidad: string; precio: string; importe: string };
const num = (v: string) => (v.trim() === "" ? null : Number(v.trim().replace(/\s|€/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")));
const txt = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));
const eur2 = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toFixed(2).replace(".", ","));
let siguiente = 1;
const aLinea = (l: MaterialLeido["lineas"][number]): Linea => ({ key: siguiente++, referencia: l.referencia, descripcion: l.descripcion, cantidad: txt(l.cantidad), precio: txt(l.precio), importe: eur2(l.importe) });
const vacia = (): Linea => ({ key: siguiente++, referencia: "", descripcion: "", cantidad: "1", precio: "", importe: "" });

/** Pedido de material: se revisa lo leído en la foto y se guarda como pendiente de llegar. */
export default function MaterialForm({ leido, foto, onEntera }: { leido: MaterialLeido | null; foto: string | null; onEntera?: () => void }) {
  const router = useRouter();
  const [d, setD] = useState({
    proveedor: leido?.proveedor.nombre ?? "", cif: leido?.proveedor.cif ?? "", numero: leido?.numero ?? "", otros: (leido?.otros ?? []).join(", "),
    nuestra: leido?.nuestra ?? "", fecha: leido?.fecha ?? "", entrega: leido?.entrega ?? "", base: eur2(leido?.base), iva: eur2(leido?.iva), total: eur2(leido?.total),
  });
  const [lineas, setLineas] = useState<Linea[]>(() => (leido?.lineas.length ? leido.lineas.map(aLinea) : [vacia()]));
  const [fotos, setFotos] = useState<string[]>(foto ? [foto] : []);
  const [para, setPara] = useState<Para | null>(leido?.para ?? null);
  const [faltaPara, setFaltaPara] = useState(false);
  const arriba = useRef<HTMLDivElement>(null);
  const [repetido, setRepetido] = useState(leido?.repetido ?? null);
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const galeria = useRef<HTMLInputElement>(null);

  const escaner = useEscaner(() => galeria.current?.click());

  const [proveedores, setProveedores] = useState<ProveedorAlbaran[]>([]);
  useEffect(() => { proveedoresAlbaran().then(setProveedores).catch(() => undefined); }, []);

  const campo = (k: keyof typeof d, c: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className={inputCls} value={d[k]} onChange={(e) => {
      // Un proveedor que ya tenemos: con el nombre se pone su CIF, y con el CIF su nombre
      const p = k === "proveedor" ? proveedores.find((x) => x.nombre.toLowerCase() === e.target.value.trim().toLowerCase()) : undefined;
      const x = k === "cif" ? proveedorPorCif(proveedores, e.target.value) : undefined;
      setD({ ...d, [k]: e.target.value, ...(p?.cif ? { cif: p.cif } : {}), ...(x ? { proveedor: x.nombre } : {}) }); if (k === "numero" || k === "proveedor") setRepetido(null); }} {...c} />
  );
  const cambia = (key: number, c: Partial<Linea>) => setLineas((v) => v.map((l) => {
    if (l.key !== key) return l;
    const n = { ...l, ...c };
    const [q, p] = [num(n.cantidad), num(n.precio)];
    return !("importe" in c) && q !== null && p !== null && Number.isFinite(q * p) ? { ...n, importe: eur2(Math.round(q * p * 100) / 100) } : n;
  }));
  const mala = (l: Linea) => { const q = num(l.cantidad); return q === null || !Number.isInteger(q) || q <= 0; };
  const suma = Math.round(lineas.reduce((s, l) => s + (num(l.importe) || 0), 0) * 100) / 100;
  const base = num(d.base);

  async function otraHoja(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    setLeyendo(true);
    setError("");
    const hoja = await escaner.preparar(f).catch(() => null);
    try {
      if (!hoja) return;
      const url = hoja.url;
      const v = await leerVale(await encogerFoto(url, 2400, 0.85));
      const chica = await encogerFoto(url, 1700, 0.75, v.giro);
      setFotos((x) => [...x, chica]);
      if (v.material?.lineas.length) setLineas((x) => [...x.filter((l) => l.referencia || l.descripcion), ...v.material!.lineas.map(aLinea)]);
      else setError("En esa hoja no he encontrado piezas. La foto se queda guardada.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo leer la foto.");
    } finally {
      hoja?.soltar();
      setLeyendo(false);
      if (galeria.current) galeria.current.value = "";
    }
  }

  async function guardar() {
    setError("");
    if (!para) {
      setFaltaPara(true);
      arriba.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const falta = [!d.proveedor.trim() && "proveedor", !d.numero.trim() && "número de pedido"].filter(Boolean).join(", ");
    if (falta) return setError(`Falta: ${falta}.`);
    if (!lineas.length) return setError("Añade al menos una pieza.");
    const i = lineas.findIndex(mala);
    if (i >= 0) return setError(`Línea ${i + 1}: la cantidad tiene que ser un número entero.`);
    if ([d.base, d.iva, d.total, ...lineas.flatMap((l) => [l.precio, l.importe])].some((v) => Number.isNaN(num(v)))) return setError("Hay un número mal escrito.");
    setGuardando(true);
    try {
      const m = await guardarMaterial({
        proveedor: d.proveedor, cif: d.cif, numero: d.numero, otros: d.otros.split(/[,;]/).map((x) => x.trim()).filter(Boolean), nuestra: d.nuestra, fecha: d.fecha, entrega: d.entrega,
        base: num(d.base), iva: num(d.iva), total: num(d.total), fotos, para,
        lineas: lineas.map((l) => ({ referencia: l.referencia, descripcion: l.descripcion, cantidad: num(l.cantidad), precio: num(l.precio), importe: num(l.importe) })),
      });
      router.replace(`/inventario/pedidos/material/${m.id}?nuevo=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
      setGuardando(false);
    }
  }

  return (
    <div className="lg:grid lg:grid-cols-[1fr_340px] lg:items-start lg:gap-8">
      <input ref={galeria} type="file" accept="image/*" className="hidden" onChange={(e) => void otraHoja(e.target.files)} />
      <div className="space-y-5">
        {leido?.esAlbaran && (
          <p role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-[17px] font-bold text-amber-900">
            <span>Esta hoja parece un albarán{leido.albaranDe ? `, del pedido ${leido.albaranDe.numero}` : ""}.</span>
            <Link className="underline underline-offset-4" href={leido.albaranDe ? `/inventario/albaranes/nuevo?pedido=${leido.albaranDe.id}` : "/inventario/albaranes/nuevo"}>{leido.albaranDe ? "Recibir ese pedido" : "Ir a Albaranes"}</Link>
          </p>
        )}
        {repetido && (
          <p role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-[17px] font-bold text-red-700">
            <span className="flex items-center gap-2"><I name="alert" className="h-6 w-6" />Este pedido ya está guardado.</span>
            <Link href={`/inventario/pedidos/material/${repetido}`} className="underline underline-offset-4">Verlo</Link>
          </p>
        )}
        <div ref={arriba} className="scroll-mt-24"><ParaQuien value={para} onChange={setPara} leido={!!para && para === leido?.para} falta={faltaPara} /></div>
        <datalist id="proveedores-pedido">{proveedores.map((p) => <option key={p.carpeta} value={p.nombre} />)}</datalist>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Proveedor">{campo("proveedor", { placeholder: "Nombre del proveedor", list: "proveedores-pedido" })}</Field>
          <Field label="CIF">{campo("cif")}</Field>
          <Field label="Nº de pedido">{campo("numero")}</Field>
          <Field label="Otros números (SAP…)" hint="Con ellos se reconoce el albarán">{campo("otros")}</Field>
          <Field label="Entrega prevista">{campo("entrega", { type: "date" })}</Field>
          <Field label="Nuestro nombre en el pedido">{campo("nuestra")}</Field>
        </div>
        <div>
          <p className="text-[20px] font-extrabold text-[#0f2a44]">Piezas ({lineas.length})</p>
          <div className="mt-3 space-y-3">
            {lineas.map((l) => (
              <div key={l.key} className={`rounded-2xl border p-4 ${mala(l) ? "border-amber-400 bg-amber-50/50" : "border-slate-200"}`}>
                <div className="flex items-end gap-3">
                  <div className="w-[38%] shrink-0"><Field label="Referencia"><input className={inputCls} value={l.referencia} onChange={(e) => cambia(l.key, { referencia: e.target.value })} /></Field></div>
                  <div className="min-w-0 flex-1"><Field label="Pieza"><input className={inputCls} value={l.descripcion} onChange={(e) => cambia(l.key, { descripcion: e.target.value })} /></Field></div>
                  <button type="button" aria-label="Quitar línea" onClick={() => setLineas((v) => v.filter((x) => x.key !== l.key))} className="mb-2.5 p-1 text-slate-400 hover:text-red-600"><I name="trash" className="h-6 w-6" /></button>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 sm:gap-3">
                  <Field label="Uds."><input className={`${inputCls} !px-2.5`} inputMode="numeric" value={l.cantidad} onChange={(e) => cambia(l.key, { cantidad: e.target.value })} /></Field>
                  <Field label="Precio"><input className={`${inputCls} !px-2.5`} inputMode="decimal" value={l.precio} onChange={(e) => cambia(l.key, { precio: e.target.value })} /></Field>
                  <Field label="Importe"><input className={`${inputCls} !px-2.5`} inputMode="decimal" value={l.importe} onChange={(e) => cambia(l.key, { importe: e.target.value })} /></Field>
                </div>
              </div>
            ))}
          </div>
          <Button kind="outline" size="sm" icon="plus" className="mt-3" onClick={() => setLineas((v) => [...v, vacia()])}>Añadir línea</Button>
        </div>
        <div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Base">{campo("base", { inputMode: "decimal" })}</Field>
            <Field label="IVA">{campo("iva", { inputMode: "decimal" })}</Field>
            <Field label="Total">{campo("total", { inputMode: "decimal" })}</Field>
          </div>
          {base !== null && suma > 0 && Math.abs(base - suma) > 0.05 && <p className="mt-2 text-[15px] font-semibold text-amber-700">Las líneas suman {euros(suma)} y la base pone {euros(base)}. Mira si falta alguna pieza.</p>}
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
        <Button full size="lg" disabled={guardando || leyendo || !!repetido} onClick={() => void guardar()}>{guardando ? "Guardando…" : "Guardar pedido"}</Button>
        <p className="text-center text-[15px] text-slate-500">El inventario no cambia hasta que llegue y añadas su albarán.</p>
      </div>
      <aside className="mt-6 lg:sticky lg:top-24 lg:mt-0">
        {escaner.dialogo}
        <Hojas titulo="Foto del pedido" fotos={fotos} />
        {onEntera && fotos.length === 1 && <p className="mt-2 text-center"><TextLink onClick={onEntera}>¿Se ha cortado algo? Leer la foto entera</TextLink></p>}
        <Button kind="outline" size="sm" full icon="plus" className="mt-3" disabled={leyendo} onClick={() => galeria.current?.click()}>{leyendo ? "Leyendo…" : fotos.length ? "Añadir otra hoja" : "Añadir foto"}</Button>
      </aside>
    </div>
  );
}
