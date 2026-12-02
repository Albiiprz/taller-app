'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "../components/useSession";
import {
  createInventoryProduct,
  deleteInventoryProduct,
  importInventoryCsv,
  listInventoryMoves,
  listInventoryProducts,
  recountInventoryStock,
  updateInventoryProduct,
  type InventoryImportResult,
  type InventoryMove,
  type InventoryProduct,
} from "../core/ordersApi";
import {
  AlertBar,
  Button,
  Empty,
  Field,
  I,
  PageHeader,
  Row,
  SearchBox,
  Segmented,
  Sheet,
  Shell,
  TextLink,
  Toast,
  inputCls,
  setAlertsDot,
} from "../components/ds";
import { BarcodeSvg, barcodeFromSku, printLabels } from "../components/BarcodeLabels";

type Kind = "pieza" | "servicio";

type ProductForm = {
  isNew: boolean;
  id: string;
  name: string;
  kind: Kind;
  price: string;
  stock: string;
  minStock: string;
  barcode: string;
  hours: string;
};

const EXAMPLE_CSV = [
  "código;nombre;precio;stock;mínimo;tipo;código de barras",
  "TACO-001;Sensor de velocidad;45,00;20;6;pieza;",
  "MANT-110;Filtro de aceite;12,50;40;10;pieza;",
  "FRE-020;Pastillas de freno eje delantero;68,90;4;4;pieza;",
  "SERV-TACO;Revisión tacógrafo;85,00;;;servicio;",
  "SERV-HORA;Hora de mano de obra;48,00;;;servicio;",
].join("\r\n");

const euro = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

function fmtPrice(price: number | null): string {
  return price === null ? "Sin precio" : euro.format(price);
}

/** 90 → «1 h 30 min» */
function fmtLabor(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
}

/** Tiempo de mano de obra de un servicio: el puesto a mano o, si no, la media de las órdenes. */
function laborText(p: InventoryProduct): string {
  const min = p.laborMinutes ?? p.laborAvgMinutes;
  return min ? fmtLabor(min) : "";
}

function fmtWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

/** Minúsculas y sin tildes: «revision» encuentra «Revisión». */
function plain(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function isLow(p: InventoryProduct): boolean {
  return p.kind === "pieza" && p.minStock > 0 && p.stock <= p.minStock;
}

function moveReason(m: InventoryMove): string {
  if (m.reason === "consumo" || m.workOrderId) {
    return `Gastado en OT #${m.workOrderId ?? "?"}${m.workOrderPlate ? ` (${m.workOrderPlate})` : ""}`;
  }
  if (m.reason === "recuento") return "Recuento";
  if (m.reason === "carga") return "Carga de lista";
  if (m.reason === "albaran") return m.label || "Albarán";
  if (m.reason === "albaran-anulado") return `${m.label || "Albarán"} (anulado)`;
  return m.reason;
}

function parseNumber(v: string): number {
  return Number(v.trim().replace(/\s|€/g, "").replace(",", "."));
}

/** Excel en español guarda los CSV en Windows-1252; si no es UTF-8 válido, se lee así. */
function decodeFile(buf: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Sin HTTPS no hay portapapeles moderno: método antiguo.
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  }
}

function emptyForm(barcode = "", kind: Kind = "pieza"): ProductForm {
  return { isNew: true, id: "", name: "", kind, price: "", stock: "0", minStock: "0", barcode, hours: "" };
}

/** «bajo mínimo» / «sin stock» en rojo, o nada. */
function stockStatus(p: InventoryProduct): string {
  if (p.kind !== "pieza") return "";
  if (p.stock <= 0) return "sin stock";
  return isLow(p) ? "bajo mínimo" : "";
}

function InventarioPageContent() {
  const { hasRole } = useSession();
  const searchParams = useSearchParams();
  const canManage = hasRole("Administración") || hasRole("Oficina") || hasRole("Inventario");

  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [moves, setMoves] = useState<InventoryMove[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Kind>("pieza");
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<ProductForm | null>(null);
  const [counting, setCounting] = useState<{ product: InventoryProduct; value: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importResult, setImportResult] = useState<InventoryImportResult | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  /** Piezas que se han añadido a mano a la lista de pedido con «Pedir». */
  const [extraOrder, setExtraOrder] = useState<string[]>([]);
  /** Piezas que se han quitado a mano de la lista de pedido. */
  const [skipOrder, setSkipOrder] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [scanTarget, setScanTarget] = useState<"search" | "form" | null>(null);
  const [scanError, setScanError] = useState("");
  const [typedCode, setTypedCode] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  async function load() {
    setError("");
    try {
      const [p, m] = await Promise.all([listInventoryProducts(), listInventoryMoves(50)]);
      setProducts(p);
      setMoves(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el inventario");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    const onVisibility = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stopScan();
    };
  }, []);

  useEffect(() => {
    const view = searchParams.get("view");
    if (view === "moves") setHistoryOpen(true);
    if (view === "new" && canManage) setForm(emptyForm());
  }, [searchParams, canManage]);

  const lowCount = useMemo(() => products.filter(isLow).length, [products]);

  useEffect(() => {
    if (!loading) setAlertsDot(lowCount > 0);
  }, [loading, lowCount]);

  const orderList = useMemo(
    () =>
      products
        .filter((p) => p.kind === "pieza" && (isLow(p) || extraOrder.includes(p.id)) && !skipOrder.includes(p.id))
        .map((p) => ({ product: p, toOrder: Math.max(p.minStock * 2 - p.stock, 1) }))
        .sort((a, b) => a.product.name.localeCompare(b.product.name, "es")),
    [products, extraOrder, skipOrder],
  );

  const matches = useMemo(() => {
    const q = plain(query.trim());
    const list = q
      ? products.filter((p) => plain(p.name).includes(q) || plain(p.id).includes(q) || (p.barcode ?? "").includes(q))
      : products;
    return [...list].sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [products, query]);

  const shown = matches.filter((p) => p.kind === tab);
  const otherTab: Kind = tab === "pieza" ? "servicio" : "pieza";
  const otherCount = query.trim() ? matches.filter((p) => p.kind === otherTab).length : 0;
  const pieceCount = products.filter((p) => p.kind === "pieza").length;

  function flash(msg: string) {
    setNotice(msg);
    window.setTimeout(() => setNotice(""), 3500);
  }

  async function copyOrderList() {
    const today = new Date().toLocaleDateString("es-ES");
    const text = [
      `Pedido TALLERES MALU (${today}):`,
      ...orderList.map(({ product, toOrder }) => `- ${toOrder} x ${product.name} (${product.id})`),
    ].join("\n");
    const ok = await copyText(text);
    if (ok) setOrderOpen(false);
    flash(ok ? "Lista copiada. Pégala en WhatsApp o en un email." : "No se pudo copiar.");
  }

  function askToOrder(p: InventoryProduct) {
    if (!extraOrder.includes(p.id)) setExtraOrder((ids) => [...ids, p.id]);
    setSkipOrder((ids) => ids.filter((id) => id !== p.id));
    setOrderOpen(true);
  }

  function downloadExample() {
    const blob = new Blob(["﻿" + EXAMPLE_CSV], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ejemplo-lista-taller.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onFileChosen(file: File | undefined) {
    if (!file) return;
    setSaving(true);
    setError("");
    setImportResult(null);
    try {
      const csv = decodeFile(await file.arrayBuffer());
      const res = await importInventoryCsv(csv);
      setImportResult(res);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar la lista");
      setImportOpen(false);
    } finally {
      setSaving(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function openEdit(p: InventoryProduct) {
    setForm({
      isNew: false,
      id: p.id,
      name: p.name,
      kind: p.kind,
      price: p.price === null ? "" : String(p.price).replace(".", ","),
      stock: String(p.stock),
      minStock: String(p.minStock),
      barcode: p.barcode ?? "",
      hours: p.laborMinutes ? String(Math.round((p.laborMinutes / 60) * 100) / 100).replace(".", ",") : "",
    });
  }

  // Las piezas sin código de barras reciben uno fijo y se guarda, para que la etiqueta impresa se pueda escanear.
  async function printWithCodes(list: InventoryProduct[]) {
    const win = window.open("", "_blank"); // se abre ya, si no el navegador la bloquea
    const ready: InventoryProduct[] = [];
    try {
      for (const p of list) {
        if (p.barcode || !canManage) { ready.push(p); continue; }
        ready.push(await updateInventoryProduct({ id: p.id, barcode: barcodeFromSku(p.id) }));
      }
      if (ready.some((p, i) => p.barcode !== list[i].barcode)) void load();
      printLabels(ready, setError, win);
    } catch (e) {
      win?.close();
      setError(e instanceof Error ? e.message : "No se pudieron preparar las etiquetas.");
    }
  }

  async function saveForm() {
    if (!form || saving) return;
    const price = form.price.trim() ? parseNumber(form.price) : null;
    if (price !== null && !Number.isFinite(price)) {
      setError("El precio no es un número. Ejemplo: 12,50");
      return;
    }
    const hours = form.kind === "servicio" && form.hours.trim() ? parseNumber(form.hours) : null;
    if (hours !== null && !(hours > 0 && hours <= 100)) {
      setError("El tiempo no es válido. Ponlo en horas: 1,5 es una hora y media.");
      return;
    }
    const laborMinutes = hours === null ? null : Math.max(1, Math.round(hours * 60));
    const stock = Number(form.stock || 0);
    const minStock = Number(form.minStock || 0);
    setSaving(true);
    setError("");
    try {
      if (form.isNew) {
        await createInventoryProduct({
          id: form.id.trim().toUpperCase(),
          name: form.name.trim(),
          kind: form.kind,
          price,
          laborMinutes,
          stock: form.kind === "pieza" ? stock : 0,
          minStock: form.kind === "pieza" ? minStock : 0,
          barcode: form.barcode.trim() || (form.kind === "pieza" ? barcodeFromSku(form.id.trim().toUpperCase()) : ""),
        });
      } else {
        const before = products.find((p) => p.id === form.id);
        await updateInventoryProduct({
          id: form.id,
          name: form.name.trim(),
          kind: form.kind,
          price,
          laborMinutes,
          minStock: form.kind === "pieza" ? minStock : 0,
          barcode: form.barcode.trim(),
        });
        if (form.kind === "pieza" && before && before.stock !== stock) {
          await recountInventoryStock(form.id, stock);
        }
      }
      setForm(null);
      flash("Guardado.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setSaving(false);
    }
  }

  async function removeProduct() {
    if (!form || form.isNew || saving) return;
    if (!window.confirm(`¿Borrar ${form.name}?`)) return;
    setSaving(true);
    setError("");
    try {
      await deleteInventoryProduct(form.id);
      setForm(null);
      flash("Borrado.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo borrar");
    } finally {
      setSaving(false);
    }
  }

  async function saveCount() {
    if (!counting || saving) return;
    const qty = Number(counting.value);
    if (!Number.isInteger(qty) || qty < 0) {
      setError("Pon cuántas unidades hay (0 o más).");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await recountInventoryStock(counting.product.id, qty);
      setCounting(null);
      flash(
        res.difference === 0
          ? "Cuadra: no ha cambiado nada."
          : `Apuntado: ${res.difference > 0 ? "+" : ""}${res.difference}. Ahora hay ${res.product.stock}.`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el recuento");
    } finally {
      setSaving(false);
    }
  }

  // ── Escáner ──
  function stopScan() {
    if (scanTimerRef.current) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }

  function closeScan() {
    stopScan();
    setScanTarget(null);
  }

  function applyCode(raw: string, target: "search" | "form" | null) {
    const code = raw.replace(/\D+/g, "");
    if (!code) return;
    closeScan();
    if (target === "form") {
      setForm((f) => (f ? { ...f, barcode: code } : f));
      return;
    }
    setQuery(code);
    const found = products.find((p) => p.barcode === code);
    if (found) {
      setTab(found.kind);
    } else if (canManage && window.confirm(`No hay nada con el código ${code}. ¿Darlo de alta?`)) {
      setQuery("");
      setForm(emptyForm(code));
    }
  }

  async function startScan(target: "search" | "form") {
    setScanTarget(target);
    setScanError("");
    setTypedCode("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setScanError("No se pudo abrir la cámara. Escribe el código abajo.");
      return;
    }
    if (!window.BarcodeDetector) {
      setScanError("Este navegador no lee códigos. Usa Chrome en el móvil o escribe el código.");
      return;
    }
    const detector = new window.BarcodeDetector({
      formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e"],
    });
    scanTimerRef.current = window.setInterval(async () => {
      if (!videoRef.current || !scanTimerRef.current) return;
      try {
        const found = await detector.detect(videoRef.current);
        const raw = found.find((x) => x.rawValue)?.rawValue ?? "";
        if (raw) applyCode(raw, target);
      } catch {
        // seguimos mirando
      }
    }, 350);
  }

  const rowAction = (p: InventoryProduct) =>
    canManage && p.kind === "pieza" ? (
      p.stock <= 0 ? (
        <Button kind="outline" size="sm" className="w-[104px] shrink-0" onClick={() => askToOrder(p)}>Pedir</Button>
      ) : (
        <Button kind="outline" size="sm" className="w-[104px] shrink-0" onClick={() => setCounting({ product: p, value: String(p.stock) })}>
          Ajustar
        </Button>
      )
    ) : null;

  const counted = counting ? Number(counting.value || 0) : 0;
  const diff = counting ? counted - counting.product.stock : 0;

  const errorBox = error ? <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600">{error}</p> : null;

  return (
    <Shell wide>
      <PageHeader
        title="Inventario"
        right={canManage ? <Button kind="ghost" size="sm" icon="plus" onClick={() => setForm(emptyForm("", tab))}>Nuevo</Button> : undefined}
      />

      {!form && !counting && errorBox}

      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <SearchBox value={query} onChange={setQuery} placeholder="Buscar pieza o servicio" />
        </div>
        <button
          type="button"
          onClick={() => void startScan("search")}
          aria-label="Escanear código de barras"
          className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-300 px-4 text-[17px] text-[#0f2a44] hover:bg-slate-50"
        >
          <I name="scan" className="h-6 w-6" />
          <span className="hidden lg:inline">Escanear</span>
        </button>
      </div>

      {canManage && (
        <Link href="/inventario/albaranes" className="mt-4 flex items-center gap-3 rounded-xl border border-slate-300 px-4 py-3.5 text-[18px] font-bold text-[#0f2a44] hover:bg-slate-50">
          <I name="camera" className="h-6 w-6" /> <span className="flex-1">Albaranes</span>
          <span className="hidden text-[15px] font-normal text-slate-500 sm:inline">Foto del albarán y las piezas entran solas</span>
          <I name="chevron" className="h-5 w-5 text-slate-400" />
        </Link>
      )}

      <div className="mt-4">
        <Segmented
          options={[{ value: "pieza", label: "Piezas" }, { value: "servicio", label: "Servicios" }]}
          value={tab}
          onChange={setTab}
        />
      </div>

      {tab === "pieza" && !loading && (
        <>
          {/* Móvil: barra roja. Ordenador: resumen con botón de pedir. */}
          {lowCount > 0 && (
            <div className="lg:hidden">
              <AlertBar onClick={() => setOrderOpen(true)}>
                {lowCount} {lowCount === 1 ? "pieza" : "piezas"} bajo mínimo{canManage ? " · Copiar lista" : ""}
              </AlertBar>
            </div>
          )}
          <div className="mt-5 hidden items-center gap-6 rounded-xl bg-slate-50 px-5 py-4 lg:flex">
            <div className="flex items-center gap-3 text-[#0f2a44]">
              <I name="box" className="h-8 w-8" />
              <p><span className="block text-[26px] font-extrabold leading-none">{pieceCount}</span><span className="text-[15px] text-slate-600">Piezas</span></p>
            </div>
            <span className="h-10 w-px bg-slate-300" />
            <div className={`flex items-center gap-3 ${lowCount ? "text-red-600" : "text-slate-500"}`}>
              <I name="alert" className="h-8 w-8" />
              <p><span className="block text-[26px] font-extrabold leading-none">{lowCount}</span><span className="text-[15px] text-slate-600">Bajo mínimo</span></p>
            </div>
            {orderList.length > 0 && (
              <Button kind="success" icon="cart" className="ml-auto" onClick={() => setOrderOpen(true)}>
                {canManage ? "Pedir material" : "Ver lo que falta"}
              </Button>
            )}
          </div>
        </>
      )}

      {/* ── LISTA ── */}
      <div className="mt-3">
        {loading ? (
          <Empty>Cargando…</Empty>
        ) : shown.length === 0 ? (
          <Empty>
            {products.length === 0
              ? canManage
                ? "Todavía no hay nada. Carga vuestra lista de precios con «Cargar Excel»."
                : "Todavía no hay nada en el inventario."
              : query.trim()
                ? "No hay nada con ese nombre o código."
                : tab === "pieza" ? "No hay piezas." : "No hay servicios."}
          </Empty>
        ) : (
          <>
            {/* Móvil: lista */}
            <div className="lg:hidden">
              {shown.map((p) =>
                p.kind === "servicio" ? (
                  <Row key={p.id} title={p.name} sub={["Servicio", fmtPrice(p.price), laborText(p)].filter(Boolean).join(" · ")} onClick={canManage ? () => openEdit(p) : undefined} />
                ) : (
                  <div key={p.id} className="flex items-center gap-4 border-b border-slate-200 py-4">
                    <button type="button" disabled={!canManage} onClick={() => openEdit(p)} className="min-w-0 flex-1 text-left">
                      <p className="truncate text-[20px] font-extrabold tracking-tight text-[#0f2a44]">{p.name}</p>
                      <p className="mt-0.5 truncate text-[16px] text-slate-600">
                        Stock: {p.stock}
                        {stockStatus(p) && <span className="text-red-600"> · {stockStatus(p)}</span>}
                        {p.price !== null && <> · {fmtPrice(p.price)}</>}
                      </p>
                    </button>
                    {rowAction(p)}
                  </div>
                ),
              )}
            </div>

            {/* Ordenador: tabla */}
            <table className="hidden w-full lg:table">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[16px] font-semibold text-slate-500">
                  <th className="py-3 font-semibold">{tab === "pieza" ? "Pieza" : "Servicio"}</th>
                  {tab === "pieza" && <th className="w-28 py-3 text-center font-semibold">Stock</th>}
                  {tab === "pieza" && <th className="w-28 py-3 text-center font-semibold">Mínimo</th>}
                  {tab === "servicio" && <th className="w-40 py-3 text-right font-semibold">Mano de obra</th>}
                  <th className="w-36 py-3 text-right font-semibold">Precio</th>
                  <th className="w-40" />
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => {
                  const low = p.kind === "pieza" && (isLow(p) || p.stock <= 0);
                  return (
                    <tr
                      key={p.id}
                      onClick={canManage ? () => openEdit(p) : undefined}
                      className={`border-b border-slate-200 ${low ? "bg-red-50" : canManage ? "hover:bg-slate-50" : ""} ${canManage ? "cursor-pointer" : ""}`}
                    >
                      <td className="py-3 pl-3">
                        <p className="text-[18px] font-extrabold tracking-tight text-[#0f2a44]">{p.name}</p>
                        <p className="text-[15px] text-slate-500">Ref. {p.id}</p>
                      </td>
                      {tab === "pieza" && (
                        <td className={`py-3 text-center text-[20px] font-extrabold tabular-nums ${low ? "text-red-600" : "text-[#0f2a44]"}`}>{p.stock}</td>
                      )}
                      {tab === "pieza" && <td className="py-3 text-center text-[18px] tabular-nums text-slate-600">{p.minStock}</td>}
                      {tab === "servicio" && <td className="py-3 text-right text-[18px] tabular-nums text-slate-800">{laborText(p) || <span className="text-slate-400">—</span>}</td>}
                      <td className="py-3 text-right text-[18px] tabular-nums text-slate-800">{fmtPrice(p.price)}</td>
                      <td className="py-3 pr-3 text-right" onClick={(e) => e.stopPropagation()}>
                        {rowAction(p)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
        {otherCount > 0 && (
          <p className="mt-4 text-center">
            <TextLink onClick={() => setTab(otherTab)}>
              {otherCount} más en {otherTab === "pieza" ? "Piezas" : "Servicios"}
            </TextLink>
          </p>
        )}
      </div>

      {/* ── ACCIONES SECUNDARIAS ── */}
      <div className="mt-8 flex items-center justify-center border-t border-slate-200 pt-4 text-[17px] text-[#0f2a44]">
        {canManage && (
          <>
            <button type="button" onClick={() => setImportOpen(true)} className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 whitespace-nowrap py-2 text-[15px] hover:underline sm:flex-row sm:gap-2 sm:text-[17px]">
              <I name="upload" className="h-6 w-6" /> Cargar Excel
            </button>
            <span className="h-7 w-px bg-slate-300" />
          </>
        )}
        <button type="button" onClick={() => setHistoryOpen(true)} className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 whitespace-nowrap py-2 text-[15px] hover:underline sm:flex-row sm:gap-2 sm:text-[17px]">
          <I name="list" className="h-6 w-6" /> Movimientos
        </button>
        <span className="h-7 w-px bg-slate-300" />
        <button type="button" onClick={() => void printWithCodes(products.filter((p) => (p.kind ?? "pieza") !== "servicio"))} className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 whitespace-nowrap py-2 text-[15px] hover:underline sm:flex-row sm:gap-2 sm:text-[17px]">
          <I name="doc" className="h-6 w-6" /> Etiquetas
        </button>
      </div>

      <input ref={fileRef} type="file" accept=".csv,.txt,text/csv" className="hidden" onChange={(e) => void onFileChosen(e.target.files?.[0])} />

      {/* ── LISTA DE PEDIDO ── */}
      <Sheet open={orderOpen} title="Lista de pedido" onClose={() => setOrderOpen(false)}>
        {orderList.length === 0 ? (
          <Empty>{skipOrder.length ? "No queda nada en la lista." : "No falta nada."}</Empty>
        ) : (
          <>
            <p className="text-[16px] text-slate-600">Lo que está en el mínimo o por debajo. Cantidad para llegar al doble del mínimo.</p>
            <ul className="mt-2">
              {orderList.map(({ product, toOrder }) => (
                <li key={product.id} className="flex items-center justify-between gap-3 border-b border-slate-200 py-3">
                  <span className="min-w-0">
                    <span className="block truncate text-[17px] font-bold text-[#0f2a44]">{product.name}</span>
                    <span className="text-[15px] text-slate-500">Ref. {product.id} · hay {product.stock}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="text-[17px] font-extrabold text-red-600">Pedir {toOrder}</span>
                    {canManage && (
                      <button type="button" aria-label={`Quitar ${product.name} de la lista`} title="Quitar de la lista" onClick={() => setSkipOrder((ids) => [...ids, product.id])} className="p-2 text-slate-400 hover:text-red-600">
                        <I name="trash" className="h-6 w-6" />
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {canManage && (
              <Button full icon="cart" className="mt-5" onClick={() => void copyOrderList()}>Copiar lista</Button>
            )}
            {canManage && <p className="mt-2 text-center text-[15px] text-slate-500">Pégala en WhatsApp o en un email al proveedor.</p>}
          </>
        )}
      </Sheet>

      {/* ── AJUSTAR STOCK (RECUENTO) ── */}
      <Sheet open={!!counting} title="Ajustar stock" onClose={() => setCounting(null)}>
        {counting && (
          <>
            {errorBox}
            <p className="text-[16px] text-slate-600">Pon cuántas unidades hay de verdad. La diferencia se apunta en Movimientos.</p>
            <div className="mt-4 rounded-xl border border-slate-200 px-4 py-3">
              <p className="text-[19px] font-extrabold text-[#0f2a44]">{counting.product.name}</p>
              <p className="text-[15px] text-slate-500">Ref. {counting.product.id}</p>
              <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 text-[17px]">
                <span className="text-slate-600">Stock registrado</span>
                <span className="text-[20px] font-extrabold tabular-nums text-[#0f2a44]">{counting.product.stock}</span>
              </div>
            </div>
            <p className="mb-1.5 mt-5 text-[16px] font-semibold text-slate-700">Unidades contadas</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Una menos"
                onClick={() => setCounting((c) => c && { ...c, value: String(Math.max(Number(c.value || 0) - 1, 0)) })}
                className="h-14 w-14 shrink-0 rounded-xl border border-slate-400 text-[26px]! text-[#0f2a44]"
              >
                −
              </button>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                aria-label="Unidades contadas"
                value={counting.value}
                onChange={(e) => setCounting((c) => c && { ...c, value: e.target.value })}
                className="h-14 min-w-0 flex-1 rounded-xl border border-slate-300 text-center text-[24px]! font-extrabold text-[#0f2a44] outline-none focus:border-[#0f2a44]"
              />
              <button
                type="button"
                aria-label="Una más"
                onClick={() => setCounting((c) => c && { ...c, value: String(Number(c.value || 0) + 1) })}
                className="h-14 w-14 shrink-0 rounded-xl border border-slate-400 text-[26px]! text-[#0f2a44]"
              >
                +
              </button>
            </div>
            <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-[17px]">
              <span className="text-slate-600">Diferencia</span>
              <span className={`font-extrabold ${diff < 0 ? "text-red-600" : diff > 0 ? "text-green-700" : "text-slate-600"}`}>
                {diff === 0 ? "Cuadra" : `${diff > 0 ? "+" : ""}${diff} ${Math.abs(diff) === 1 ? "unidad" : "unidades"}`}
              </span>
            </div>
            <Button full className="mt-5" disabled={saving} onClick={() => void saveCount()}>Guardar ajuste</Button>
            <button type="button" onClick={() => setCounting(null)} className="mt-2 w-full py-3 text-[17px] text-slate-600">Cancelar</button>
          </>
        )}
      </Sheet>

      {/* ── NUEVO / EDITAR ── */}
      <Sheet open={!!form} title={form?.isNew ? "Nuevo" : "Editar"} onClose={() => setForm(null)}>
        {form && (
          <div className="space-y-4">
            {errorBox}
            <Segmented
              options={[{ value: "pieza", label: "Pieza" }, { value: "servicio", label: "Servicio" }]}
              value={form.kind}
              onChange={(k) => setForm({ ...form, kind: k })}
            />
            <Field label="Nombre">
              <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Código">
                <input
                  className={`${inputCls} ${form.isNew ? "" : "bg-slate-100 text-slate-500"}`}
                  value={form.id}
                  disabled={!form.isNew}
                  placeholder="TACO-001"
                  onChange={(e) => setForm({ ...form, id: e.target.value.toUpperCase() })}
                />
              </Field>
              <Field label="Precio sin IVA">
                <input className={inputCls} inputMode="decimal" value={form.price} placeholder="12,50" onChange={(e) => setForm({ ...form, price: e.target.value })} />
              </Field>
            </div>
            {form.kind === "servicio" && (() => {
              const p = products.find((x) => x.id === form.id);
              const media = p?.laborAvgMinutes ?? null;
              return (
                <div>
                  <Field label="Tiempo de mano de obra (horas)">
                    <input className={inputCls} inputMode="decimal" value={form.hours} placeholder={media ? String(Math.round((media / 60) * 100) / 100).replace(".", ",") : "1,5"} onChange={(e) => setForm({ ...form, hours: e.target.value })} />
                  </Field>
                  <p className="mt-1.5 text-[14px] text-slate-500">
                    {media ? `Media de ${p?.laborOrders === 1 ? "1 orden" : `${p?.laborOrders} órdenes`}: ${fmtLabor(media)}. Si lo dejas vacío se usa esa media.` : "1,5 es una hora y media. Aún no hay tiempos de órdenes importadas."}
                  </p>
                </div>
              );
            })()}
            {form.kind === "pieza" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Hay ahora">
                    <input className={inputCls} type="number" inputMode="numeric" min={0} value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
                  </Field>
                  <Field label="Mínimo">
                    <input className={inputCls} type="number" inputMode="numeric" min={0} value={form.minStock} onChange={(e) => setForm({ ...form, minStock: e.target.value })} />
                  </Field>
                </div>
                <div>
                  <span className="mb-1.5 block text-[16px] font-semibold text-slate-700">Código de barras (opcional)</span>
                  <div className="flex gap-2">
                    <input
                      className={inputCls}
                      inputMode="numeric"
                      aria-label="Código de barras"
                      value={form.barcode}
                      onChange={(e) => setForm({ ...form, barcode: e.target.value.replace(/\D+/g, "") })}
                    />
                    <button
                      type="button"
                      onClick={() => void startScan("form")}
                      aria-label="Escanear código de barras"
                      className="shrink-0 rounded-xl border border-slate-300 px-4 text-[#0f2a44]"
                    >
                      <I name="scan" className="h-6 w-6" />
                    </button>
                  </div>
                </div>
              </>
            )}
            {form.kind === "pieza" && !form.isNew && (
              <div className="rounded-xl border border-slate-200 p-4">
                <p className="mb-2 text-[16px] font-semibold text-slate-700">Etiqueta</p>
                <BarcodeSvg value={form.barcode || barcodeFromSku(form.id)} />
                <Button kind="outline" size="sm" className="mt-3" onClick={() => { const p = products.find((x) => x.id === form.id); if (p) void printWithCodes([{ ...p, barcode: form.barcode || p.barcode }]); }}>
                  Imprimir etiqueta (PDF)
                </Button>
              </div>
            )}
            {form.kind === "pieza" && form.isNew && !form.barcode && (
              <p className="text-[14px] text-slate-500">Si no pones código de barras, la app crea uno al guardar para poder imprimir la etiqueta.</p>
            )}
            <Button full disabled={saving} onClick={() => void saveForm()}>Guardar</Button>
            <div className="flex items-center justify-between">
              <button type="button" onClick={() => setForm(null)} className="py-2 text-[17px] text-slate-600">Cancelar</button>
              {!form.isNew && (
                <button type="button" onClick={() => void removeProduct()} className="py-2 text-[17px] text-red-600 underline underline-offset-4">Borrar</button>
              )}
            </div>
          </div>
        )}
      </Sheet>

      {/* ── CARGAR EXCEL ── */}
      <Sheet open={importOpen} title="Cargar Excel" onClose={() => { setImportOpen(false); setImportResult(null); }}>
        <p className="text-[16px] text-slate-600">
          En Excel: Archivo › Guardar como › CSV. Si el código ya existe se actualiza; si no, se crea.
        </p>
        <Button full icon="upload" className="mt-4" disabled={saving} onClick={() => fileRef.current?.click()}>
          {saving ? "Cargando…" : "Elegir archivo"}
        </Button>
        <p className="mt-3 text-center"><TextLink onClick={downloadExample}>Descargar ejemplo</TextLink></p>
        {importResult && (
          <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3">
            <p className="text-[17px] font-bold text-[#0f2a44]">
              Nuevos: {importResult.created} · Actualizados: {importResult.updated} ·{" "}
              <span className={importResult.failed ? "text-red-600" : ""}>Con error: {importResult.failed}</span>
            </p>
            {importResult.failed > 0 && (
              <ul className="mt-2 space-y-1">
                {importResult.lines
                  .filter((l) => l.status === "error")
                  .map((l) => (
                    <li key={l.line} className="text-[15px] text-red-600">
                      Línea {l.line}
                      {l.code ? ` (${l.code})` : ""}: {l.message}
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}
      </Sheet>

      {/* ── MOVIMIENTOS ── */}
      <Sheet open={historyOpen} title="Movimientos" onClose={() => setHistoryOpen(false)}>
        {moves.length === 0 ? (
          <Empty>Aún no hay movimientos.</Empty>
        ) : (
          <ul>
            {moves.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 border-b border-slate-200 py-3">
                <span className="min-w-0">
                  <span className="block truncate text-[17px] font-bold text-[#0f2a44]">{m.productName}</span>
                  <span className="block text-[15px] text-slate-500">
                    {fmtWhen(m.createdAt)} · {moveReason(m)}
                    {m.actorName ? ` · ${m.actorName}` : ""}
                  </span>
                </span>
                <span className={`shrink-0 text-[18px] font-extrabold tabular-nums ${m.qty < 0 ? "text-red-600" : "text-green-700"}`}>
                  {m.qty > 0 ? `+${m.qty}` : m.qty}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Sheet>

      {/* ── ESCÁNER ── */}
      <Sheet open={!!scanTarget} title="Escanear código" onClose={closeScan}>
        <p className="text-[16px] text-slate-600">Apunta la cámara al código de barras.</p>
        <video ref={videoRef} className="mt-3 h-56 w-full rounded-xl bg-slate-900 object-cover" playsInline muted />
        {scanError && <p className="mt-2 text-[15px] font-semibold text-red-600">{scanError}</p>}
        <div className="mt-3 flex gap-2">
          <input
            className={inputCls}
            placeholder="O escribe el código"
            inputMode="numeric"
            value={typedCode}
            onChange={(e) => setTypedCode(e.target.value.replace(/\D+/g, ""))}
          />
          <Button className="shrink-0" onClick={() => applyCode(typedCode, scanTarget)}>Buscar</Button>
        </div>
      </Sheet>

      <Toast message={notice} />
    </Shell>
  );
}

export default function InventarioPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-white p-6 text-[17px] text-slate-500">Cargando inventario…</main>}>
      <InventarioPageContent />
    </Suspense>
  );
}
