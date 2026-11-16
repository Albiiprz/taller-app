'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import MobileNav from "../components/MobileNav";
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
import { Icon } from "../components/ui/Icon";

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

function fmtWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

/** Minúsculas y sin tildes: «revision» encuentra «Revisión». */
function plain(v: string): string {
  return v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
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

function emptyForm(barcode = ""): ProductForm {
  return { isNew: true, id: "", name: "", kind: "pieza", price: "", stock: "0", minStock: "0", barcode };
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
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<ProductForm | null>(null);
  const [counting, setCounting] = useState<{ product: InventoryProduct; value: string } | null>(null);
  const [importResult, setImportResult] = useState<InventoryImportResult | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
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

  const orderList = useMemo(
    () =>
      products
        .filter(isLow)
        .map((p) => ({ product: p, toOrder: Math.max(p.minStock * 2 - p.stock, 1) }))
        .sort((a, b) => a.product.name.localeCompare(b.product.name, "es")),
    [products],
  );

  const filtered = useMemo(() => {
    const q = plain(query.trim());
    const list = q
      ? products.filter(
          (p) =>
            plain(p.name).includes(q) ||
            plain(p.id).includes(q) ||
            (p.barcode ?? "").includes(q),
        )
      : products;
    return [...list].sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [products, query]);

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
    flash((await copyText(text)) ? "Lista copiada. Pégala en WhatsApp o en un email." : "No se pudo copiar.");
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
    });
  }

  async function saveForm() {
    if (!form || saving) return;
    const price = form.price.trim() ? parseNumber(form.price) : null;
    if (price !== null && !Number.isFinite(price)) {
      setError("El precio no es un número. Ejemplo: 12,50");
      return;
    }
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
          stock: form.kind === "pieza" ? stock : 0,
          minStock: form.kind === "pieza" ? minStock : 0,
          barcode: form.barcode.trim(),
        });
      } else {
        const before = products.find((p) => p.id === form.id);
        await updateInventoryProduct({
          id: form.id,
          name: form.name.trim(),
          kind: form.kind,
          price,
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
    if (!found) {
      if (canManage && window.confirm(`No hay nada con el código ${code}. ¿Darlo de alta?`)) {
        setQuery("");
        setForm(emptyForm(code));
      }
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

  const inputCls = "mt-1 w-full rounded-2xl border-2 border-slate-200 bg-white p-4 text-base font-semibold text-slate-900";

  return (
    <main className="min-h-screen app-bg module-inventory mobile-nav-safe">
      <div className="bg-slate-900 px-4 pb-5 pt-5">
        <div className="mx-auto w-full max-w-3xl">
          <h1 className="text-2xl font-black text-white">Inventario</h1>
          <p className="mt-1 text-sm font-semibold text-white/70">
            Piezas y servicios con su precio. Busca, cuenta y pide lo que falta.
          </p>
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl space-y-4 px-4 pb-8 pt-4">
        {error && (
          <p className="rounded-2xl border-2 border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">{error}</p>
        )}
        {notice && (
          <p className="rounded-2xl border-2 border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-800">{notice}</p>
        )}

        {/* ── LISTA DE PEDIDO ── */}
        {canManage && orderList.length > 0 && (
          <section className="rounded-3xl border-2 border-red-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-black text-slate-900">Hay que pedir ({orderList.length})</h2>
              <button type="button" onClick={() => void copyOrderList()} className="cta-primary px-5 py-3 text-base">
                Copiar lista
              </button>
            </div>
            <p className="mt-1 text-xs font-semibold text-slate-500">Lo que está en el mínimo o por debajo. Cantidad para llegar al doble del mínimo.</p>
            <ul className="mt-3 divide-y divide-slate-100">
              {orderList.map(({ product, toOrder }) => (
                <li key={product.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 text-sm font-bold text-slate-900">
                    {product.name} <span className="font-semibold text-slate-500">({product.id})</span>
                  </span>
                  <span className="shrink-0 text-sm font-black text-red-700">
                    Pedir {toOrder} <span className="font-semibold text-slate-500">· hay {product.stock}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* ── ACCIONES DE OFICINA ── */}
        {canManage && (
          <section className="rounded-3xl border-2 border-slate-200 bg-white p-4">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setForm(emptyForm())} className="cta-secondary px-5 py-3 text-base">
                <Icon name="new" className="h-4 w-4" />
                Nuevo
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => fileRef.current?.click()}
                className="cta-primary px-5 py-3 text-base"
              >
                {saving ? "Cargando…" : "Cargar lista (Excel/CSV)"}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.txt,text/csv"
                className="hidden"
                onChange={(e) => void onFileChosen(e.target.files?.[0])}
              />
            </div>
            <p className="mt-2 text-sm font-semibold text-slate-600">
              En Excel: Archivo › Guardar como › CSV. Si el código ya existe se actualiza; si no, se crea.{" "}
              <button type="button" onClick={downloadExample} className="font-extrabold text-blue-700 underline">
                Descargar ejemplo
              </button>
            </p>

            {importResult && (
              <div className="mt-3 rounded-2xl border-2 border-slate-200 bg-slate-50 p-3">
                <p className="text-sm font-black text-slate-900">
                  Nuevos: {importResult.created} · Actualizados: {importResult.updated} ·{" "}
                  <span className={importResult.failed ? "text-red-700" : ""}>Con error: {importResult.failed}</span>
                </p>
                {importResult.failed > 0 && (
                  <ul className="mt-2 space-y-1">
                    {importResult.lines
                      .filter((l) => l.status === "error")
                      .map((l) => (
                        <li key={l.line} className="text-sm font-semibold text-red-700">
                          Línea {l.line}
                          {l.code ? ` (${l.code})` : ""}: {l.message}
                        </li>
                      ))}
                  </ul>
                )}
                <button
                  type="button"
                  onClick={() => setImportResult(null)}
                  className="mt-2 text-xs font-extrabold text-slate-500 underline"
                >
                  Cerrar
                </button>
              </div>
            )}
          </section>
        )}

        {/* ── BUSCAR + LISTA ── */}
        <section className="rounded-3xl border-2 border-slate-200 bg-white p-4">
          <div className="flex gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar pieza o servicio"
              className="min-w-0 flex-1 rounded-2xl border-2 border-slate-200 p-4 text-base font-semibold"
            />
            <button
              type="button"
              onClick={() => void startScan("search")}
              className="cta-secondary shrink-0 px-4 py-3 text-base"
              aria-label="Escanear código"
            >
              <Icon name="scan" className="h-5 w-5" />
              <span className="hidden sm:inline">Escanear</span>
            </button>
          </div>

          {loading ? (
            <p className="mt-4 text-sm font-semibold text-slate-500">Cargando…</p>
          ) : filtered.length === 0 ? (
            <p className="mt-4 text-sm font-semibold text-slate-500">
              {products.length === 0
                ? canManage
                  ? "Todavía no hay nada. Carga vuestra lista de precios con «Cargar lista»."
                  : "Todavía no hay nada en el inventario."
                : "No hay nada con ese nombre o código."}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {filtered.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-3">
                  <button
                    type="button"
                    disabled={!canManage}
                    onClick={() => openEdit(p)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="line-clamp-2 block text-base font-extrabold text-slate-900">{p.name}</span>
                    <span className="block text-xs font-semibold text-slate-500">
                      {p.id} · {fmtPrice(p.price)}
                      {p.price !== null ? " sin IVA" : ""}
                    </span>
                  </button>
                  {p.kind === "servicio" ? (
                    <span className="shrink-0 rounded-full bg-blue-50 px-3 py-1 text-xs font-extrabold text-blue-800">Servicio</span>
                  ) : (
                    <span className="flex shrink-0 items-center gap-1.5 text-base font-black text-slate-900">
                      {isLow(p) && <span className="h-3 w-3 rounded-full bg-red-600" title="Hay que pedir" />}
                      {p.stock}
                    </span>
                  )}
                  {canManage && p.kind === "pieza" && (
                    <button
                      type="button"
                      onClick={() => setCounting({ product: p, value: String(p.stock) })}
                      className="cta-secondary shrink-0 px-4 py-2 text-sm"
                    >
                      Ajustar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ── HISTORIAL ── */}
        <section className="rounded-3xl border-2 border-slate-200 bg-white p-4">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className="flex w-full items-center justify-between text-left text-base font-extrabold text-slate-900"
          >
            Movimientos
            <span className="text-sm font-bold text-slate-500">{historyOpen ? "Ocultar" : "Ver"}</span>
          </button>
          {historyOpen && (
            moves.length === 0 ? (
              <p className="mt-3 text-sm font-semibold text-slate-500">Aún no hay movimientos.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {moves.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-slate-900">{m.productName}</span>
                      <span className="block text-xs font-semibold text-slate-500">
                        {fmtWhen(m.createdAt)} · {moveReason(m)}
                        {m.actorName ? ` · ${m.actorName}` : ""}
                      </span>
                    </span>
                    <span className={`shrink-0 text-base font-black ${m.qty < 0 ? "text-red-700" : "text-emerald-700"}`}>
                      {m.qty > 0 ? `+${m.qty}` : m.qty}
                    </span>
                  </li>
                ))}
              </ul>
            )
          )}
        </section>
      </div>

      {/* ── AJUSTAR (RECUENTO) ── */}
      {counting && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/60 p-3 sm:items-center">
          <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl">
            <h3 className="text-lg font-black text-slate-900">{counting.product.name}</h3>
            <p className="mt-1 text-sm font-semibold text-slate-600">
              ¿Cuántas hay ahora? (el sistema dice {counting.product.stock})
            </p>
            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCounting((c) => c && { ...c, value: String(Math.max(Number(c.value || 0) - 1, 0)) })}
                className="cta-secondary h-14 w-14 shrink-0 text-2xl"
              >
                −
              </button>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={counting.value}
                onChange={(e) => setCounting((c) => c && { ...c, value: e.target.value })}
                className="h-14 min-w-0 flex-1 rounded-2xl border-2 border-slate-200 text-center text-2xl font-black"
              />
              <button
                type="button"
                onClick={() => setCounting((c) => c && { ...c, value: String(Number(c.value || 0) + 1) })}
                className="cta-secondary h-14 w-14 shrink-0 text-2xl"
              >
                +
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setCounting(null)} className="cta-secondary py-3 text-base">
                Cancelar
              </button>
              <button type="button" disabled={saving} onClick={() => void saveCount()} className="cta-primary py-3 text-base">
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── NUEVO / EDITAR ── */}
      {form && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center overflow-y-auto bg-slate-900/60 p-3 sm:items-center">
          <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl">
            <h3 className="text-lg font-black text-slate-900">{form.isNew ? "Nuevo" : form.name}</h3>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {(["pieza", "servicio"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setForm({ ...form, kind: k })}
                  className={`rounded-2xl border-2 py-3 text-base font-extrabold ${
                    form.kind === k ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700"
                  }`}
                >
                  {k === "pieza" ? "Pieza" : "Servicio"}
                </button>
              ))}
            </div>

            <label className="mt-3 block text-sm font-extrabold text-slate-700">
              Nombre
              <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <label className="block text-sm font-extrabold text-slate-700">
                Código
                <input
                  className={`${inputCls} ${form.isNew ? "" : "bg-slate-100 text-slate-500"}`}
                  value={form.id}
                  disabled={!form.isNew}
                  placeholder="TACO-001"
                  onChange={(e) => setForm({ ...form, id: e.target.value.toUpperCase() })}
                />
              </label>
              <label className="block text-sm font-extrabold text-slate-700">
                Precio sin IVA
                <input
                  className={inputCls}
                  inputMode="decimal"
                  value={form.price}
                  placeholder="12,50"
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                />
              </label>
            </div>

            {form.kind === "pieza" && (
              <>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="block text-sm font-extrabold text-slate-700">
                    Hay ahora
                    <input
                      className={inputCls}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={form.stock}
                      onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    />
                  </label>
                  <label className="block text-sm font-extrabold text-slate-700">
                    Mínimo
                    <input
                      className={inputCls}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={form.minStock}
                      onChange={(e) => setForm({ ...form, minStock: e.target.value })}
                    />
                  </label>
                </div>
                <label className="mt-3 block text-sm font-extrabold text-slate-700">
                  Código de barras (opcional)
                  <div className="flex gap-2">
                    <input
                      className={inputCls}
                      inputMode="numeric"
                      value={form.barcode}
                      onChange={(e) => setForm({ ...form, barcode: e.target.value.replace(/\D+/g, "") })}
                    />
                    <button
                      type="button"
                      onClick={() => void startScan("form")}
                      className="cta-secondary mt-1 shrink-0 px-4"
                      aria-label="Escanear código de barras"
                    >
                      <Icon name="scan" className="h-5 w-5" />
                    </button>
                  </div>
                </label>
              </>
            )}

            <div className="mt-5 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setForm(null)} className="cta-secondary py-3 text-base">
                Cancelar
              </button>
              <button type="button" disabled={saving} onClick={() => void saveForm()} className="cta-primary py-3 text-base">
                Guardar
              </button>
            </div>
            {!form.isNew && (
              <button
                type="button"
                onClick={() => void removeProduct()}
                className="mt-3 w-full text-center text-sm font-bold text-red-700 underline"
              >
                Borrar
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── ESCÁNER ── */}
      {scanTarget && (
        <div className="fixed inset-0 z-[80] bg-slate-900/85 p-4">
          <div className="mx-auto w-full max-w-md rounded-3xl bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">Apunta al código de barras</h3>
              <button type="button" onClick={closeScan} className="cta-secondary px-4 py-2 text-sm">
                Cerrar
              </button>
            </div>
            <video ref={videoRef} className="mt-3 h-56 w-full rounded-2xl bg-slate-900 object-cover" playsInline muted />
            {scanError && <p className="mt-2 text-sm font-semibold text-red-700">{scanError}</p>}
            <div className="mt-3 flex gap-2">
              <input
                className="min-w-0 flex-1 rounded-2xl border-2 border-slate-200 p-3 text-base font-semibold"
                placeholder="O escribe el código"
                inputMode="numeric"
                value={typedCode}
                onChange={(e) => setTypedCode(e.target.value.replace(/\D+/g, ""))}
              />
              <button type="button" onClick={() => applyCode(typedCode, scanTarget)} className="cta-primary px-4 text-base">
                Buscar
              </button>
            </div>
          </div>
        </div>
      )}

      <MobileNav />
    </main>
  );
}

export default function InventarioPage() {
  return (
    <Suspense fallback={<main className="min-h-screen app-bg p-6 text-sm font-semibold text-slate-500">Cargando inventario...</main>}>
      <InventarioPageContent />
    </Suspense>
  );
}
