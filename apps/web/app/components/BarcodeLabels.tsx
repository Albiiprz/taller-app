'use client';

// Códigos de barras EAN-13 y etiquetas imprimibles (A4, 3 por fila) para el inventario.
// Recuperado de la versión anterior: genera el código si la pieza no tiene y abre la hoja
// para imprimir o «Guardar como PDF».

export type LabelProduct = { id: string; name: string; description?: string | null; location?: string | null; barcode?: string | null };

function onlyDigits(v: string): string {
  return (v || "").replace(/\D+/g, "");
}

function calcEan13CheckDigit(base12: string): string {
  const sum = base12.split("").map(Number).reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 1 : 3), 0);
  return String((10 - (sum % 10)) % 10);
}

export function toEan13(code: string): string {
  const d = onlyDigits(code);
  if (d.length >= 13) return d.slice(0, 13);
  const base = d.padStart(12, "0").slice(-12);
  return base + calcEan13CheckDigit(base);
}

/**
 * Código para una pieza que no tiene: siempre el mismo para el mismo código interno.
 * Empieza por «2» (rango EAN de uso interno de la tienda, no choca con productos del mercado).
 */
export function barcodeFromSku(sku: string): string {
  const raw = onlyDigits(sku);
  if (raw.length >= 12) return toEan13(raw);
  let h = 0;
  for (const ch of sku.toUpperCase()) h = (h * 31 + ch.charCodeAt(0)) % 10_000_000_000;
  return toEan13(`20${String(h).padStart(10, "0")}`);
}

function eanToBits(ean13: string): string {
  const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
  const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
  const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  const ds = ean13.split("").map(Number);
  const parity = PARITY[ds[0]];
  let bits = "101";
  for (let i = 1; i <= 6; i += 1) bits += parity[i - 1] === "L" ? L[ds[i]] : G[ds[i]];
  bits += "01010";
  for (let i = 7; i <= 12; i += 1) bits += R[ds[i]];
  return bits + "101";
}

function svgMarkup(value: string): string {
  const ean = toEan13(value);
  const bits = eanToBits(ean);
  const width = bits.length * 2 + 16;
  const bars = bits.split("").map((b, i) => (b === "1" ? `<rect x="${8 + i * 2}" y="6" width="2" height="56" fill="#0f172a" />` : "")).join("");
  return `<svg viewBox="0 0 ${width} 76" xmlns="http://www.w3.org/2000/svg"><rect width="${width}" height="76" fill="white" />${bars}<text x="${width / 2}" y="72" text-anchor="middle" font-size="10" fill="#0f172a" font-weight="700">${ean}</text></svg>`;
}

export function BarcodeSvg({ value }: { value: string }) {
  return <div className="w-full max-w-[280px] [&_svg]:h-20 [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svgMarkup(value) }} />;
}

function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Abre las etiquetas en una ventana nueva y lanza la impresión (ahí se elige «Guardar como PDF»). */
export function printLabels(products: LabelProduct[], onError: (message: string) => void, opened?: Window | null) {
  if (products.length === 0) { opened?.close(); onError("No hay piezas para imprimir."); return; }
  const popup = opened ?? window.open("", "_blank");
  if (!popup) { onError("El navegador ha bloqueado la ventana de impresión. Permite las ventanas emergentes."); return; }
  const labels = [...products]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => `
      <article class="label">
        <div class="sku">${esc(p.id)}</div>
        <div class="name">${esc(p.name)}</div>
        ${p.description ? `<div class="desc">${esc(p.description)}</div>` : ""}
        <div class="barcode">${svgMarkup(p.barcode ? p.barcode : barcodeFromSku(p.id))}</div>
        ${p.location ? `<div class="meta">Ubicación: ${esc(p.location)}</div>` : ""}
      </article>`)
    .join("");
  popup.document.open();
  popup.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8" /><title>Etiquetas inventario · Talleres MALU</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { font-family: Arial, sans-serif; color: #0f172a; margin: 0; }
  .wrap { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; }
  .label { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; break-inside: avoid; }
  .sku { font-size: 11px; font-weight: 700; color: #475569; }
  .name { font-size: 13px; font-weight: 800; margin-top: 2px; }
  .desc { font-size: 10px; margin-top: 2px; color: #475569; }
  .barcode svg { width: 100%; height: 58px; display: block; margin-top: 4px; }
  .meta { margin-top: 2px; font-size: 9px; color: #475569; }
</style></head><body><section class="wrap">${labels}</section>
<script>setTimeout(function () { window.print(); }, 300);</script></body></html>`);
  popup.document.close();
}
