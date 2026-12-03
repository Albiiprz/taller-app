'use client';

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Empty, Field, I, inputCls, PageHeader, Sheet, Shell, TextLink } from "../../../components/ds";
import { useEscaner } from "../../../components/EscanerFoto";
import { casarLineas, encogerFoto, euros, fechaCorta, guardarAlbaran, leerAlbaran, proveedoresAlbaran, proveedorPorCif, repetidosAlbaran, type AvisosRepetido, type Parecido, type PiezaParecida, type PedidoDelAlbaran, type ProveedorAlbaran } from "../../../core/albaranesApi";
import { ParaChip } from "../../../components/ParaQuien";
import { fotoMaterial, getMaterial, mismaLinea, porLlegar, type Para } from "../../../core/materialApi";
import { listInventoryProducts, type InventoryProduct } from "../../../core/ordersApi";

type Linea = {
  key: number; referencia: string; descripcion: string; cantidad: string; precio: string; dto: string; importe: string;
  productId: string | null; fuera: boolean;
  /** Se ha dicho a mano qué es: ya no se cambia sola. */
  elegida: boolean; parecidas: PiezaParecida[]; nombreNuevo: string;
};
type Datos = { proveedor: string; cif: string; numero: string; fecha: string; base: string; iva: string; total: string };

const num = (v: string) => (v.trim() === "" ? null : Number(v.trim().replace(/\s|€|%/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")));
const txt = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));
/** Dinero: siempre con sus céntimos. */
const eur2 = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toFixed(2).replace(".", ","));
const plano = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const red = (n: number) => Math.round(n * 100) / 100;
let siguiente = 1;
const lineaVacia = (): Linea => ({ key: siguiente++, referencia: "", descripcion: "", cantidad: "1", precio: "", dto: "", importe: "", productId: null, fuera: false, elegida: false, parecidas: [], nombreNuevo: "" });

/** ¿Sale la cuenta de la línea? null = faltan números para saberlo. */
function cuadra(l: Linea): boolean | null {
  const [q, p, d, i] = [num(l.cantidad), num(l.precio), num(l.dto) ?? 0, num(l.importe)];
  if (q === null || p === null || i === null) return null;
  return Math.abs(q * p * (1 - d / 100) - i) <= Math.max(0.011, Math.abs(q) * 0.0051);
}

function AvisoRepetido({ titulo, lista, rojo = false }: { titulo: string; lista: Parecido[]; rojo?: boolean }) {
  return (
    <div role="alert" className={`rounded-2xl border px-4 py-3 ${rojo ? "border-red-300 bg-red-50 text-red-700" : "border-amber-400 bg-amber-50 text-amber-900"}`}>
      <p className="flex items-center gap-2 text-[17px] font-extrabold"><I name="alert" className="h-6 w-6 shrink-0" />{titulo}</p>
      {lista.map((p) => (
        <div key={p.id} className="mt-2 flex items-center justify-between gap-3 text-[16px]">
          <span>
            <b>{p.proveedor}</b> · nº {p.numero} · {fechaCorta(p.fecha)}{p.total !== null ? ` · ${euros(p.total)}` : ""}
            <span className="block text-[15px]">{p.motivo}{p.guardadoPor ? `. Lo guardó ${p.guardadoPor}` : ""}.</span>
          </span>
          <a href={`/inventario/albaranes/${p.id}`} target="_blank" rel="noopener" className="shrink-0 font-bold underline underline-offset-4">Verlo</a>
        </div>
      ))}
    </div>
  );
}

/** La comprobación de las dos hojas: número, proveedor y unidades de cada pieza. */
function Comprobacion({ pedido, lineas, manual, onQuitar }: { pedido: PedidoDelAlbaran; lineas: Linea[]; manual: boolean; onQuitar: () => void }) {
  const filas = pedido.lineas.map((o) => {
    const llegan = lineas.filter((l) => mismaLinea(l, o)).reduce((s, l) => s + (num(l.cantidad) || 0), 0);
    const faltaban = Math.max(0, o.cantidad - o.recibidas);
    return { o, llegan, faltaban, bien: llegan === faltaban };
  }).filter((f) => f.faltaban > 0 || f.llegan > 0);
  const extra = lineas.filter((l) => !l.fuera && !pedido.lineas.some((o) => mismaLinea(l, o)));
  const bien = !!pedido.coincideNumero && pedido.coincideProveedor && filas.every((f) => f.bien) && extra.length === 0;
  const dato = (ok: boolean, t: React.ReactNode) => (
    <li className="flex items-start gap-2 py-1 text-[16px]"><I name={ok ? "check" : "alert"} className={`mt-0.5 h-5 w-5 shrink-0 ${ok ? "text-green-700" : "text-amber-700"}`} strokeWidth={2.6} /><span className="text-slate-800">{t}</span></li>
  );
  return (
    <div role="status" className={`rounded-2xl border px-4 py-3 ${bien ? "border-green-600 bg-green-50" : "border-amber-400 bg-amber-50"}`}>
      <p className={`text-[18px] font-extrabold ${bien ? "text-green-800" : "text-amber-900"}`}>{bien ? `Coincide con el pedido ${pedido.numero}` : `Pedido ${pedido.numero}: hay algo que mirar`}</p>
      <ul className="mt-1">
        {!manual && dato(!!pedido.coincideNumero, pedido.coincideNumero ? <>El número <b>{pedido.coincideNumero}</b> sale en las dos hojas</> : "El número del pedido no se ve en el albarán")}
        {!manual && dato(pedido.coincideProveedor, pedido.coincideProveedor ? <>Mismo proveedor: <b>{pedido.proveedor}</b></> : <>El proveedor <b>{pedido.proveedor}</b> no se ve en el albarán</>)}
        {filas.map(({ o, llegan, faltaban, bien: ok }) => <span key={o.n}>{dato(ok, <><b>{o.descripcion || o.referencia}</b>: {llegan === 0 ? `no viene (faltan ${faltaban})` : ok ? `llegan las ${llegan}` : llegan < faltaban ? `llegan ${llegan} de ${faltaban}, faltan ${faltaban - llegan}` : `llegan ${llegan} y faltaban ${faltaban}, sobran ${llegan - faltaban}`}</>)}</span>)}
        {extra.map((l) => <span key={l.key}>{dato(false, <><b>{l.descripcion || l.referencia}</b> no estaba en el pedido</>)}</span>)}
      </ul>
      {!bien && filas.some((f) => f.llegan < f.faltaban) && <p className="mt-1 text-[15px] text-amber-900">Lo que falta seguirá pendiente de llegar.</p>}
      <p className="mt-2"><TextLink onClick={onQuitar}>No es de este pedido</TextLink></p>
    </div>
  );
}

export default function NuevoAlbaranPage() {
  const router = useRouter();
  const [piezas, setPiezas] = useState<InventoryProduct[]>([]);
  const [fotos, setFotos] = useState<string[]>([]);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [avisos, setAvisos] = useState<AvisosRepetido>({ repetido: null, parecidos: [] });
  const [marcas, setMarcas] = useState<string[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorAlbaran[]>([]);
  /** Pedido que se está recibiendo: el que se abrió con «Recibido» o el que se reconoce en la foto. */
  const [pedido, setPedido] = useState<PedidoDelAlbaran | null>(null);
  const [recibir, setRecibir] = useState<{ id: string; numero: string; proveedor: string; cif: string; lineas: PedidoDelAlbaran["lineas"] } | null>(null);
  const [para, setPara] = useState<Para | null>(null);
  const [fotosPedido, setFotosPedido] = useState<string[]>([]);
  /** Se escribe a mano: las fotos, si se ponen, solo se guardan. */
  const [manual, setManual] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [verFoto, setVerFoto] = useState<string | null>(null);
  const [eligiendo, setEligiendo] = useState<number | null>(null);
  const [busca, setBusca] = useState("");
  /** La última foto, si se ha recortado: por si se ha cortado algo y hay que leerla entera. */
  const [recortada, setRecortada] = useState<File | null>(null);
  const camara = useRef<HTMLInputElement>(null);
  const galeria = useRef<HTMLInputElement>(null);

  const escaner = useEscaner(() => camara.current?.click());

  useEffect(() => {
    listInventoryProducts().then((p) => setPiezas(p.filter((x) => x.kind === "pieza"))).catch(() => undefined);
    proveedoresAlbaran().then(setProveedores).catch(() => undefined);
    const id = new URLSearchParams(window.location.search).get("pedido");
    if (id) getMaterial(id).then((m) => {
      setPara(m.para);
      if (porLlegar(m)) setRecibir({ id: m.id, numero: m.numero, proveedor: m.proveedor, cif: m.cif, lineas: m.lineas });
      else setError(`El pedido ${m.numero} ya no está por llegar.`);
    }).catch(() => setError("No se pudo abrir el pedido."));
  }, []);

  // La hoja del pedido, al lado del albarán para compararlas
  const pedidoId = pedido?.id;
  useEffect(() => {
    if (!pedidoId) return;
    let vivo = true;
    getMaterial(pedidoId).then(async (m) => {
      if (vivo) setPara(m.para);
      const f: string[] = [];
      for (let n = 1; n <= m.fotos; n++) f.push(await fotoMaterial(pedidoId, n));
      if (vivo) setFotosPedido(f);
    }).catch(() => undefined);
    return () => { vivo = false; };
  }, [pedidoId]);

  // Mientras se rellena, se mira si puede estar ya guardado
  useEffect(() => {
    if (!datos || leyendo || guardando) return;
    let vivo = true;
    const t = setTimeout(() => {
      repetidosAlbaran({
        proveedor: { nombre: datos.proveedor, cif: datos.cif }, numero: datos.numero, fecha: datos.fecha,
        base: num(datos.base) || null, total: num(datos.total) || null,
        lineas: lineas.map((l) => ({ referencia: l.referencia, descripcion: l.descripcion, cantidad: num(l.cantidad) || null })),
      }).then((r) => vivo && setAvisos(r)).catch(() => undefined);
    }, 500);
    return () => { vivo = false; clearTimeout(t); };
  }, [datos, lineas, leyendo, guardando]);

  async function leer(files: FileList | File[] | null, entera = false) {
    const lista = [...(files ?? [])];
    if (!lista.length) return;
    setLeyendo(true);
    setError("");
    try {
      for (const f of lista) {
        const hoja = await escaner.preparar(f, entera);
        if (!hoja) continue;
        const url = hoja.url;
        try {
          setRecortada(hoja.recortada ? f : null);
          if (manual) {
            const sola = await encogerFoto(url, 1700, 0.75);
            setFotos((v) => [...v, sola]);
            // Solo para ponerla derecha y reconocer al proveedor otra vez: lo escrito no se toca
            const l = await leerAlbaran(await encogerFoto(url, 2400, 0.85)).catch(() => null);
            if (l?.giro) {
              const derecha = await encogerFoto(url, 1700, 0.75, l.giro);
              setFotos((v) => v.map((x) => (x === sola ? derecha : x)));
            }
            if (l) setMarcas((m) => [...new Set([...m, ...l.marcas])]);
            continue;
          }
          const grande = await encogerFoto(url, 2400, 0.85);
          const chica = await encogerFoto(url, 1700, 0.75);
          setFotos((v) => [...v, chica]);
          // Aunque no se pueda leer, la foto se queda y se rellena a mano
          setDatos((d) => d ?? { proveedor: "", cif: "", numero: "", fecha: "", base: "", iva: "", total: "" });
          const a = await leerAlbaran(grande, recibir?.id ?? pedido?.id);
          if (a.pedido) setPedido((x) => (x && x.id === a.pedido!.id ? { ...a.pedido!, coincideNumero: x.coincideNumero ?? a.pedido!.coincideNumero, coincideProveedor: x.coincideProveedor || a.pedido!.coincideProveedor } : a.pedido));
          if (a.giro) {
            const derecha = await encogerFoto(url, 1700, 0.75, a.giro);
            setFotos((v) => v.map((x) => (x === chica ? derecha : x)));
          }
          setDatos((d) => ({
            proveedor: d?.proveedor || a.proveedor.nombre,
            cif: d?.cif || a.proveedor.cif,
            numero: d?.numero || a.numero,
            fecha: d?.fecha || a.fecha,
            base: eur2(a.base) || d?.base || "",
            iva: eur2(a.iva) || d?.iva || "",
            total: eur2(a.total) || d?.total || "",
          }));
          setMarcas((m) => [...new Set([...m, ...a.marcas])]);
          const nuevas = a.lineas.map((l): Linea => ({
            key: siguiente++, referencia: l.referencia, descripcion: l.descripcion, cantidad: txt(l.cantidad), precio: txt(l.precio),
            dto: l.dto ? txt(l.dto) : "", importe: eur2(l.importe), productId: l.productId, fuera: l.fuera,
            elegida: false, parecidas: l.parecidas ?? [], nombreNuevo: l.nombreNuevo ?? "",
          }));
          setLineas((v) => [...v, ...nuevas]);
          if (!nuevas.length) setError("No he encontrado piezas en la foto. Prueba con otra más cerca y con luz, o añádelas a mano.");
        } finally {
          hoja.soltar();
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo leer la foto.");
    } finally {
      setLeyendo(false);
      if (camara.current) camara.current.value = "";
      if (galeria.current) galeria.current.value = "";
    }
  }

  /** Sin foto: la hoja en blanco, o con lo que falta por llegar si se está recibiendo un pedido. */
  function aMano() {
    const faltan = (recibir?.lineas ?? []).filter((l) => l.cantidad > l.recibidas);
    setError("");
    setManual(true);
    setDatos({ proveedor: recibir?.proveedor ?? "", cif: recibir?.cif ?? "", numero: "", fecha: new Date().toLocaleDateString("en-CA"), base: "", iva: "", total: "" });
    setLineas(faltan.length
      ? faltan.map((l) => ({ ...lineaVacia(), referencia: l.referencia, descripcion: l.descripcion, cantidad: txt(l.cantidad - l.recibidas), precio: txt(l.precio), importe: l.precio === null ? "" : eur2(red((l.cantidad - l.recibidas) * l.precio)) }))
      : [lineaVacia()]);
    if (recibir) setPedido({ id: recibir.id, proveedor: recibir.proveedor, numero: recibir.numero, coincideNumero: recibir.numero, coincideProveedor: true, lineas: recibir.lineas });
  }

  // Cada línea busca sola su pieza del inventario (también si se corrige o se escribe a mano), salvo que ya se haya dicho cuál es
  const porCasar = datos ? JSON.stringify([datos.proveedor, datos.cif, lineas.filter((l) => !l.elegida && !l.fuera).map((l) => [l.key, l.referencia.trim(), l.descripcion.trim()])]) : "";
  useEffect(() => {
    if (!porCasar || leyendo) return;
    const [nombre, cif, ls] = JSON.parse(porCasar) as [string, string, Array<[number, string, string]>];
    const llenas = ls.filter(([, r, d]) => r || d);
    if (!llenas.length) return;
    let vivo = true;
    const t = setTimeout(() => {
      casarLineas({ nombre, cif }, llenas.map(([, referencia, descripcion]) => ({ referencia, descripcion }))).then((res) => {
        if (!vivo) return;
        const de = new Map(llenas.map(([k], i) => [k, res[i]]));
        setLineas((v) => v.map((l) => { const c = de.get(l.key); return c && !l.elegida && !l.fuera ? { ...l, productId: c.productId, parecidas: c.parecidas, nombreNuevo: c.nombreNuevo } : l; }));
      }).catch(() => undefined);
    }, 500);
    return () => { vivo = false; clearTimeout(t); };
  }, [porCasar, leyendo]);

  const cambia = (key: number, c: Partial<Linea>) => setLineas((v) => v.map((l) => (l.key === key ? { ...l, ...c } : l)));
  /** Al cambiar cantidad, precio o descuento, el importe se calcula solo. */
  const cambiaNumero = (l: Linea, c: Partial<Linea>) => {
    const n = { ...l, ...c };
    const [q, p, d] = [num(n.cantidad), num(n.precio), num(n.dto) ?? 0];
    cambia(l.key, q !== null && p !== null && Number.isFinite(q * p * (1 - d / 100)) ? { ...c, importe: eur2(red(q * p * (1 - d / 100))) } : c);
  };

  const suma = red(lineas.reduce((s, l) => s + (num(l.importe) || 0), 0));
  const base = datos ? num(datos.base) : null;
  const descuadre = base !== null && Number.isFinite(base) && suma > 0 && Math.abs(base - suma) > 0.05;
  const dudosas = lineas.filter((l) => cuadra(l) === false || !Number.isInteger(num(l.cantidad)) || num(l.cantidad) === 0).length;
  const faltan = datos ? [!datos.proveedor.trim() && "proveedor", !datos.numero.trim() && "número", !datos.fecha && "fecha"].filter(Boolean).join(", ") : "";

  async function guardar() {
    if (!datos) return;
    setError("");
    const mala = lineas.findIndex((l) => { const q = num(l.cantidad); return q === null || !Number.isInteger(q) || q === 0; });
    if (faltan) return setError(`Falta: ${faltan}.`);
    if (!lineas.length) return setError("Añade al menos una pieza.");
    if (mala >= 0) return setError(`Línea ${mala + 1}: la cantidad tiene que ser un número entero.`);
    const invalido = lineas.findIndex((l) => [l.precio, l.dto, l.importe].some((v) => Number.isNaN(num(v))));
    if (invalido >= 0) return setError(`Línea ${invalido + 1}: hay un número mal escrito.`);
    const duda = lineas.findIndex((l) => !l.fuera && !l.elegida && !l.productId && l.parecidas.length > 0);
    if (duda >= 0) return setError(`Línea ${duda + 1}: di si «${lineas[duda].descripcion || lineas[duda].referencia}» es una de las piezas que ya tienes o es nueva.`);
    if (!fotos.length && !window.confirm("No has añadido la foto del albarán. ¿Guardarlo sin foto?")) return;
    setGuardando(true);
    try {
      const a = await guardarAlbaran({
        proveedor: { nombre: datos.proveedor.trim(), cif: datos.cif.trim() }, numero: datos.numero.trim(), fecha: datos.fecha,
        base: num(datos.base), iva: num(datos.iva), total: num(datos.total), fotos, marcas, pedidoId: pedido?.id ?? null, aunqueParezcaRepetido: avisos.parecidos.length > 0,
        lineas: lineas.map((l) => ({
          referencia: l.referencia.trim(), descripcion: l.descripcion.trim(), cantidad: num(l.cantidad)!, precio: num(l.precio),
          dto: num(l.dto), importe: num(l.importe), productId: l.productId, nueva: l.elegida && !l.productId, fuera: l.fuera,
        })),
      });
      router.replace(`/inventario/albaranes/${a.id}?nuevo=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
      setGuardando(false);
    }
  }

  const candidatas = useMemo(() => {
    const p = plano(busca).split(/\s+/).filter(Boolean);
    return piezas.filter((x) => p.every((w) => plano(`${x.name} ${x.id} ${x.description ?? ""} ${x.barcode ?? ""}`).includes(w))).slice(0, 40);
  }, [busca, piezas]);
  const lineaEligiendo = lineas.find((l) => l.key === eligiendo);

  const fotosInputs = (
    <>
      <input ref={camara} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void leer(e.target.files)} />
      <input ref={galeria} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void leer(e.target.files)} />
    </>
  );

  if (!datos) {
    return (
      <Shell back="/inventario/albaranes">
        {escaner.dialogo}
        {recibir
          ? <PageHeader title={`Recibir el pedido ${recibir.numero}`} subtitle={`${recibir.proveedor} · haz una foto del albarán que ha llegado`} />
          : <PageHeader title="Añadir albarán" subtitle="Haz una foto y se rellena solo" />}
        {recibir && para && <p className="mb-5 text-center"><ParaChip para={para} grande /></p>}
        {fotosInputs}
        <div className="mx-auto max-w-md space-y-3">
          {leyendo ? <Empty>Leyendo la foto…</Empty> : (
            <>
              <Button full size="lg" icon="camera" className="lg:hidden" onClick={() => camara.current?.click()}>Hacer foto</Button>
              <Button full size="lg" kind="outline" icon="upload" onClick={() => galeria.current?.click()}>Elegir foto</Button>
              <p className="pt-2 text-center text-[15px] text-slate-500">Que salga la hoja entera, con luz y sin dobleces. Da igual que esté girada.</p>
              <p className="pt-2 text-center"><TextLink onClick={aMano}>Escribirlo a mano</TextLink></p>
            </>
          )}
          {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
        </div>
      </Shell>
    );
  }

  const campo = (k: keyof Datos, c: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className={inputCls} value={datos[k]} onChange={(e) => {
      // Al elegir un proveedor que ya tenemos, su CIF se pone solo
      const p = k === "proveedor" ? proveedores.find((x) => x.nombre.toLowerCase() === e.target.value.trim().toLowerCase()) : undefined;
      // Y al escribir su CIF, se pone su nombre
      const c = k === "cif" ? proveedorPorCif(proveedores, e.target.value) : undefined;
      setDatos({ ...datos, [k]: e.target.value, ...(p?.cif ? { cif: p.cif } : {}), ...(c ? { proveedor: c.nombre } : {}) });
    }} {...c} />
  );

  return (
    <Shell back="/inventario/albaranes" wide>
      {escaner.dialogo}
      <PageHeader title={manual ? "Albarán a mano" : "Revisa el albarán"} subtitle={manual ? "Añade la foto, rellena los datos y guarda" : "Comprueba los datos y guarda"} />
      {fotosInputs}
      <div className="lg:grid lg:grid-cols-[1fr_300px] lg:items-start lg:gap-8">
        <div className="space-y-5">
          <datalist id="proveedores-albaran">{proveedores.map((p) => <option key={p.carpeta} value={p.nombre} />)}</datalist>
          {avisos.repetido ? <AvisoRepetido titulo="Este albarán ya está guardado" lista={[avisos.repetido]} rojo />
            : avisos.parecidos.length > 0 && <AvisoRepetido titulo="Posible duplicado: puede que ya esté guardado" lista={avisos.parecidos} />}
          {pedido && para && <p><ParaChip para={para} grande /></p>}
          {manual && (
            <div className={`rounded-2xl border p-4 ${fotos.length ? "border-slate-200" : "border-amber-400 bg-amber-50/50"}`}>
              <p className="mb-3 text-[17px] font-bold text-[#0f2a44]">{fotos.length ? `Foto añadida${fotos.length > 1 ? ` (${fotos.length})` : ""}` : "Añade la foto del albarán"}</p>
              <div className="grid grid-cols-2 gap-2">
                <Button full size="sm" kind={fotos.length ? "outline" : "primary"} icon="camera" disabled={leyendo} onClick={() => camara.current?.click()}>{leyendo ? "Preparando…" : "Hacer foto"}</Button>
                <Button full size="sm" kind="outline" icon="upload" disabled={leyendo} onClick={() => galeria.current?.click()}>Elegir foto</Button>
              </div>
            </div>
          )}
          {pedido && <Comprobacion pedido={pedido} lineas={lineas} manual={manual} onQuitar={() => { setPedido(null); setRecibir(null); }} />}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Proveedor">{campo("proveedor", { placeholder: "Nombre del proveedor", list: "proveedores-albaran" })}</Field>
            <Field label="CIF">{campo("cif")}</Field>
            <Field label="Nº de albarán">{campo("numero")}</Field>
            <Field label="Fecha">{campo("fecha", { type: "date" })}</Field>
          </div>

          <div>
            <p className="text-[20px] font-extrabold text-[#0f2a44]">Piezas ({lineas.length})</p>
            {dudosas > 0 && <p className="mt-1 text-[15px] font-semibold text-amber-700">Revisa {dudosas === 1 ? "la línea marcada" : `las ${dudosas} líneas marcadas`} en amarillo.</p>}
            <div className="mt-3 space-y-3">
              {lineas.map((l) => {
                const q = num(l.cantidad);
                const duda = cuadra(l) === false || q === null || !Number.isInteger(q) || q === 0;
                const p = piezas.find((x) => x.id === l.productId);
                return (
                  <div key={l.key} className={`rounded-2xl border p-4 ${duda ? "border-amber-400 bg-amber-50/50" : "border-slate-200"}`}>
                    <div className="flex items-end gap-3">
                      <div className="w-[38%] shrink-0"><Field label="Referencia"><input className={inputCls} value={l.referencia} onChange={(e) => cambia(l.key, { referencia: e.target.value })} /></Field></div>
                      <div className="min-w-0 flex-1"><Field label="Pieza"><input className={inputCls} value={l.descripcion} onChange={(e) => cambia(l.key, { descripcion: e.target.value })} /></Field></div>
                      <button type="button" aria-label="Quitar línea" onClick={() => setLineas((v) => v.filter((x) => x.key !== l.key))} className="mb-2.5 p-1 text-slate-400 hover:text-red-600"><I name="trash" className="h-6 w-6" /></button>
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-2 sm:gap-3">
                      <Field label="Uds."><input className={`${inputCls} !px-2.5`} inputMode="numeric" value={l.cantidad} onChange={(e) => cambiaNumero(l, { cantidad: e.target.value })} /></Field>
                      <Field label="Precio"><input className={`${inputCls} !px-2.5`} inputMode="decimal" value={l.precio} onChange={(e) => cambiaNumero(l, { precio: e.target.value })} /></Field>
                      <Field label="Dto. %"><input className={`${inputCls} !px-2.5`} inputMode="decimal" value={l.dto} placeholder="0" onChange={(e) => cambiaNumero(l, { dto: e.target.value })} /></Field>
                      <Field label="Importe"><input className={`${inputCls} !px-2.5`} inputMode="decimal" value={l.importe} onChange={(e) => cambia(l.key, { importe: e.target.value })} /></Field>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      {l.fuera ? <span className="text-[16px] text-slate-500">No va al inventario</span>
                        : p ? <span className="text-[16px] text-slate-700">Se suma a <b className="text-[#0f2a44]">{p.name}</b> <span className="text-slate-500">({p.stock} → {p.stock + (q !== null && Number.isInteger(q) ? q : 0)})</span></span>
                          : l.parecidas.length > 0 && !l.elegida ? null
                            : <span className="text-[16px] font-semibold text-green-700">Pieza nueva{l.nombreNuevo && l.nombreNuevo !== l.descripcion ? <>: <b>{l.nombreNuevo}</b></> : " en el inventario"}</span>}
                      {!(l.parecidas.length > 0 && !l.elegida && !p && !l.fuera) && <TextLink onClick={() => { setBusca(""); setEligiendo(l.key); }}>Cambiar</TextLink>}
                    </div>
                    {l.parecidas.length > 0 && !l.elegida && !p && !l.fuera && (
                      <div className="rounded-xl border border-amber-400 bg-amber-50 p-3">
                        <p className="text-[16px] font-bold text-amber-900">¿Es alguna de estas, que ya tienes?</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {l.parecidas.map((x) => <button key={x.id} type="button" onClick={() => cambia(l.key, { productId: x.id, elegida: true })} className="rounded-lg border border-amber-500 bg-white px-3 py-2 text-left text-[16px] font-bold text-[#0f2a44]">{x.name}</button>)}
                          <button type="button" onClick={() => cambia(l.key, { productId: null, elegida: true })} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-[16px] font-semibold text-slate-700">No, es nueva</button>
                          <button type="button" onClick={() => { setBusca(""); setEligiendo(l.key); }} className="px-2 py-2 text-[16px] font-semibold text-slate-700 underline underline-offset-4">Buscar otra</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <Button kind="outline" size="sm" icon="plus" className="mt-3" onClick={() => setLineas((v) => [...v, lineaVacia()])}>Añadir línea</Button>
          </div>

          <div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Base">{campo("base", { inputMode: "decimal" })}</Field>
              <Field label="IVA">{campo("iva", { inputMode: "decimal" })}</Field>
              <Field label="Total">{campo("total", { inputMode: "decimal" })}</Field>
            </div>
            <p className={`mt-2 text-[15px] font-semibold ${descuadre ? "text-amber-700" : "text-slate-500"}`}>
              {descuadre ? `Las líneas suman ${euros(suma)} y la base pone ${euros(base)}. Mira si falta alguna pieza.` : `Las líneas suman ${euros(suma)}${base !== null && suma > 0 ? " y cuadra con la base" : ""}.`}
            </p>
          </div>

          {(avisos.repetido || avisos.parecidos.length > 0) && (
            <p className={`text-[16px] font-semibold ${avisos.repetido ? "text-red-600" : "text-amber-800"}`}>
              {avisos.repetido ? "No se puede guardar: ya está guardado." : "Posible duplicado: mira el aviso de arriba antes de guardar."}
            </p>
          )}
          {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p>}
          <Button full size="lg" disabled={guardando || leyendo || !!avisos.repetido} onClick={() => void guardar()}>
            {guardando ? "Guardando…" : avisos.repetido ? "Ya está guardado" : avisos.parecidos.length ? "Es otro: guardar de todas formas" : pedido ? "Recibido: guardar y sumar al inventario" : "Guardar y sumar al inventario"}
          </Button>
        </div>

        <aside className="mt-6 lg:sticky lg:top-24 lg:mt-0">
          <p className="mb-2 text-[16px] font-semibold text-slate-700">Foto del albarán</p>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
            {fotos.map((f, i) => (
              <button key={i} type="button" onClick={() => setVerFoto(f)} className="overflow-hidden rounded-xl border border-slate-200">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f} alt={`Hoja ${i + 1}`} className="max-h-72 w-full object-contain" />
              </button>
            ))}
          </div>
          {recortada && !manual && fotos.length === 1 && !leyendo && (
            <p className="mt-2 text-center"><TextLink onClick={() => {
              setFotos([]); setLineas([]); setMarcas([]); setDatos(null); setPedido(null); setAvisos({ repetido: null, parecidos: [] });
              void leer([recortada], true);
            }}>¿Se ha cortado algo? Leer la foto entera</TextLink></p>
          )}
          <Button kind="outline" size="sm" full icon="plus" className="mt-3" disabled={leyendo} onClick={() => galeria.current?.click()}>{leyendo ? (manual ? "Preparando…" : "Leyendo…") : fotos.length ? "Añadir otra hoja" : "Añadir foto"}</Button>
          {pedido && fotosPedido.length > 0 && (
            <>
              <p className="mb-2 mt-5 text-[16px] font-semibold text-slate-700">Foto del pedido {pedido.numero}</p>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
                {fotosPedido.map((f, i) => (
                  <button key={i} type="button" onClick={() => setVerFoto(f)} className="overflow-hidden rounded-xl border border-slate-200">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={f} alt={`Pedido ${pedido.numero}, hoja ${i + 1}`} className="max-h-72 w-full object-contain" />
                  </button>
                ))}
              </div>
            </>
          )}
        </aside>
      </div>

      <Sheet open={!!lineaEligiendo} title="¿Qué pieza es?" onClose={() => setEligiendo(null)}>
        {lineaEligiendo && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Button kind="outline" size="sm" onClick={() => { cambia(lineaEligiendo.key, { productId: null, fuera: false, elegida: true }); setEligiendo(null); }}>Pieza nueva</Button>
              <Button kind="outline" size="sm" onClick={() => { cambia(lineaEligiendo.key, { productId: null, fuera: true, elegida: true }); setEligiendo(null); }}>No va al inventario</Button>
            </div>
            <input className={`${inputCls} mt-3`} placeholder="Buscar en el inventario" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <div className="mt-2 max-h-[45vh] overflow-y-auto">
              {candidatas.map((p) => (
                <button key={p.id} type="button" onClick={() => { cambia(lineaEligiendo.key, { productId: p.id, fuera: false, elegida: true }); setEligiendo(null); }} className="flex w-full items-center justify-between gap-3 border-b border-slate-200 py-3 text-left">
                  <span className="min-w-0"><span className="block truncate text-[17px] font-bold text-[#0f2a44]">{p.name}</span><span className="block truncate text-[14px] text-slate-500">{p.id}</span></span>
                  <span className="shrink-0 text-[15px] text-slate-600">Stock {p.stock}</span>
                </button>
              ))}
              {candidatas.length === 0 && <Empty>No hay ninguna con ese nombre.</Empty>}
            </div>
          </>
        )}
      </Sheet>

      {verFoto && (
        <button type="button" aria-label="Cerrar la foto" onClick={() => setVerFoto(null)} className="fixed inset-0 z-[90] flex items-center justify-center bg-black/85 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={verFoto} alt="Albarán" className="max-h-full max-w-full object-contain" />
        </button>
      )}
    </Shell>
  );
}
