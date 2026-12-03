'use client';

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEscaner } from "../../../components/EscanerFoto";
import MaterialForm from "../../../components/MaterialForm";
import { Button, Field, I, inputCls, PageHeader, Shell, TextLink } from "../../../components/ds";
import { encogerFoto, euros, fechaCorta } from "../../../core/albaranesApi";
import type { MaterialLeido } from "../../../core/materialApi";
import { ayudaPedidos, guardarPedido, leerVale, type AyudaPedido } from "../../../core/pedidosApi";

type Datos = { proveedor: string; cif: string; numero: string; fecha: string; vehiculo: string; producto: string; litros: string; importe: string; firmadoPor: string };
const VACIO: Datos = { proveedor: "Pérez Carvajal, C.B.", cif: "E45248317", numero: "", fecha: "", vehiculo: "", producto: "Gasóleo A", litros: "", importe: "", firmadoPor: "" };
const num = (v: string) => (v.trim() === "" ? null : Number(v.trim().replace(/\s|€/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(/[,']/g, ".")));
const eur2 = (n: number | null) => (n === null ? "" : n.toFixed(2).replace(".", ","));

/** Añadir un pedido (material o vale de la gasolinera): foto → se lee solo → se comprueba → se guarda. */
export default function NuevoPedidoPage() {
  const router = useRouter();
  const [ayuda, setAyuda] = useState<AyudaPedido>({ vehiculos: [], personas: [], productos: [] });
  const [datos, setDatos] = useState<Datos | null>(null);
  const [foto, setFoto] = useState<string | null>(null);
  const [derecho, setDerecho] = useState<string | null>(null);
  const [fechas, setFechas] = useState<string[]>([]);
  const [importes, setImportes] = useState<number[]>([]);
  const [dudas, setDudas] = useState<string[]>([]);
  const [repetido, setRepetido] = useState<string | null>(null);
  /** No es un vale de la gasolinera: es un pedido de material. */
  const [material, setMaterial] = useState<{ leido: MaterialLeido | null; foto: string | null } | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [grande, setGrande] = useState(false);
  /** La foto, si se ha recortado: por si se ha cortado algo y hay que leerla entera. */
  const [recortada, setRecortada] = useState<File | null>(null);
  const camara = useRef<HTMLInputElement>(null);
  const galeria = useRef<HTMLInputElement>(null);

  const escaner = useEscaner(() => camara.current?.click());

  useEffect(() => { ayudaPedidos().then(setAyuda).catch(() => undefined); }, []);

  async function leer(files: FileList | File[] | null, entera = false) {
    const f = files?.[0];
    if (!f) return;
    setLeyendo(true);
    setError("");
    setRepetido(null);
    const hoja = await escaner.preparar(f, entera).catch(() => null);
    const url = hoja?.url ?? "";
    try {
      if (!hoja) return;
      setRecortada(hoja.recortada ? f : null);
      const buena = await encogerFoto(url, 2400, 0.85);
      setDerecho(null);
      setFoto(await encogerFoto(url, 1500, 0.75));
      const v = await leerVale(buena);
      if (v.giro) setFoto(await encogerFoto(url, 1500, 0.75, v.giro));
      if (!v.esVale) {
        setMaterial({ leido: v.material ?? null, foto: await encogerFoto(url, 1700, 0.75, v.giro) });
        return;
      }
      setDerecho(v.derecho);
      setFechas(v.fechas);
      setImportes(v.importes);
      setDudas(v.dudas);
      setRepetido(v.repetido);
      setDatos({
        proveedor: v.proveedor || VACIO.proveedor, cif: v.cif || VACIO.cif, numero: v.numero, fecha: v.fecha, vehiculo: v.vehiculo,
        producto: v.producto || VACIO.producto, litros: "", importe: eur2(v.importe), firmadoPor: "",
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo leer la foto.");
    } finally {
      hoja?.soltar();
      setLeyendo(false);
      if (camara.current) camara.current.value = "";
      if (galeria.current) galeria.current.value = "";
    }
  }

  const cambia = (k: keyof Datos, v: string) => {
    setDatos((d) => (d ? { ...d, [k]: v } : d));
    setDudas((l) => l.filter((x) => x !== k));
    if (k === "numero") setRepetido(null);
  };

  async function guardar() {
    if (!datos || guardando) return;
    const importe = num(datos.importe);
    const litros = num(datos.litros);
    if (importe === null || !Number.isFinite(importe)) return setError("Escribe el importe. Ejemplo: 50,04");
    if (litros !== null && !Number.isFinite(litros)) return setError("Los litros no son un número.");
    setGuardando(true);
    setError("");
    try {
      const p = await guardarPedido({ ...datos, importe, litros, foto, derecho });
      router.push(`/inventario/pedidos/${p.id}?nuevo=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
      setGuardando(false);
    }
  }

  if (material) {
    return (
      <Shell back="/inventario/pedidos" wide>
        <p className="mb-2 hidden lg:block"><TextLink href="/inventario/pedidos">‹ Pedidos</TextLink></p>
        <PageHeader title="Revisa el pedido" subtitle="Comprueba los datos y guarda" />
        <MaterialForm leido={material.leido} foto={material.foto} onEntera={recortada ? () => { setMaterial(null); void leer([recortada], true); } : undefined} />
      </Shell>
    );
  }

  const cls = (k: string) => `${inputCls} ${dudas.includes(k) ? "!border-amber-500 bg-amber-50" : ""}`;
  const mira = (k: string) => (dudas.includes(k) ? "Míralo: no se ha leído seguro." : undefined);
  const chip = "rounded-full border border-slate-300 bg-white px-3 py-1 text-[15px] font-semibold text-[#0f2a44]";

  return (
    <Shell back="/inventario/pedidos" wide>
      <p className="mb-2 hidden lg:block"><TextLink href="/inventario/pedidos">‹ Pedidos</TextLink></p>
      <PageHeader title="Añadir pedido" subtitle="Foto del pedido de material o del vale de la gasolinera" />
      <input ref={camara} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void leer(e.target.files)} />
      <input ref={galeria} type="file" accept="image/*" className="hidden" onChange={(e) => void leer(e.target.files)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Button full size={datos ? "md" : "lg"} kind={datos ? "outline" : "primary"} icon="camera" disabled={leyendo} onClick={() => camara.current?.click()}>{leyendo ? "Leyendo…" : datos ? "Otra foto" : "Hacer foto"}</Button>
        <Button full size={datos ? "md" : "lg"} kind="outline" icon="upload" disabled={leyendo} onClick={() => galeria.current?.click()}>Elegir una imagen</Button>
      </div>
      {escaner.dialogo}
      {recortada && datos && !leyendo && <p className="mt-3 text-center"><TextLink onClick={() => void leer([recortada], true)}>¿Se ha cortado algo? Leer la foto entera</TextLink></p>}
      {!datos && <p className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2"><TextLink onClick={() => setMaterial({ leido: null, foto })}>Escribir un pedido de material</TextLink><TextLink onClick={() => setDatos(VACIO)}>Escribir un vale de gasolina</TextLink></p>}
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
      {repetido && (
        <p role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-[17px] font-bold text-red-700">
          <span className="flex items-center gap-2"><I name="alert" className="h-6 w-6" />Este pedido ya está guardado.</span>
          <Link href={`/inventario/pedidos/${repetido}`} className="underline underline-offset-4">Verlo</Link>
        </p>
      )}

      {datos && (
        <div className="mt-5 grid gap-6 lg:grid-cols-[1.15fr_1fr]">
          {(derecho || foto) && (
            <button type="button" onClick={() => setGrande(true)} className="self-start overflow-hidden rounded-2xl border border-slate-200 lg:sticky lg:top-24" aria-label="Ver la foto en grande">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={derecho ?? foto!} alt="Foto del vale" className="block w-full" />
            </button>
          )}
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nº de pedido" hint={mira("numero")}><input className={cls("numero")} inputMode="numeric" value={datos.numero} onChange={(e) => cambia("numero", e.target.value)} /></Field>
              <Field label="Fecha" hint={mira("fecha")}><input type="date" className={cls("fecha")} value={datos.fecha} onChange={(e) => cambia("fecha", e.target.value)} /></Field>
            </div>
            {fechas.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[15px] text-slate-500">¿O es…? {fechas.filter((f) => f !== datos.fecha).map((f) => <button key={f} type="button" className={chip} onClick={() => cambia("fecha", f)}>{fechaCorta(f)}</button>)}</div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Qué se ha echado" hint={mira("producto")}>
                <select className={cls("producto")} value={datos.producto} onChange={(e) => cambia("producto", e.target.value)}>
                  {[...new Set([...(ayuda.productos.length ? ayuda.productos : ["Diesel NEXA", "Gasolina S/P", "Gasóleo A", "AdBlue", "Otro"]), datos.producto])].map((p) => <option key={p}>{p}</option>)}
                </select>
              </Field>
              <Field label="Importe (€)" hint={mira("importe")}><input className={`${cls("importe")} text-right font-bold`} inputMode="decimal" value={datos.importe} placeholder="50,00" onChange={(e) => cambia("importe", e.target.value)} /></Field>
            </div>
            {importes.length > 0 && dudas.includes("importe") && (
              <div className="flex flex-wrap items-center gap-2 text-[15px] text-slate-500">¿O es…? {importes.map((n) => <button key={n} type="button" className={chip} onClick={() => cambia("importe", eur2(n))}>{euros(n)}</button>)}</div>
            )}
            <Field label="Vehículo" hint={mira("vehiculo")}>
              <input className={cls("vehiculo")} list="vehiculos-vales" value={datos.vehiculo} placeholder="TO7258X" onChange={(e) => cambia("vehiculo", e.target.value.toUpperCase())} />
            </Field>
            <datalist id="vehiculos-vales">{ayuda.vehiculos.map((v) => <option key={v} value={v} />)}</datalist>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Litros (si los pone)"><input className={inputCls} inputMode="decimal" value={datos.litros} onChange={(e) => cambia("litros", e.target.value)} /></Field>
              <Field label="Quién lo firma">
                <input className={inputCls} list="personas-vales" value={datos.firmadoPor} onChange={(e) => cambia("firmadoPor", e.target.value)} />
              </Field>
            </div>
            <datalist id="personas-vales">{ayuda.personas.map((v) => <option key={v} value={v} />)}</datalist>
            <Field label="Gasolinera"><input className={inputCls} value={datos.proveedor} onChange={(e) => cambia("proveedor", e.target.value)} /></Field>
            <Button full size="lg" disabled={guardando || leyendo || !!repetido} onClick={() => void guardar()}>{guardando ? "Guardando…" : "Guardar pedido"}</Button>
          </div>
        </div>
      )}
      {grande && (derecho || foto) && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-auto bg-slate-900/85 p-3" onClick={() => setGrande(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={foto ?? derecho!} alt="Foto del vale en grande" className="max-h-full max-w-full" />
        </div>
      )}
    </Shell>
  );
}
