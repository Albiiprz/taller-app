'use client';

import { useEffect, useRef, useState } from "react";
import { cleanClientName } from "../core/ordersApi";
import { canalFirma, decirFirma } from "../core/pantallaCliente";
import { Button, Field, inputCls } from "./ds";

// Recuadro para que el cliente firme con el dedo. Devuelve el nombre y la firma (PNG).
/** Solo el trozo firmado, con un poco de margen: en una pantalla grande la firma no queda diminuta. */
function recortada(c: HTMLCanvasElement) {
  const { width: w, height: h } = c;
  const px = c.getContext("2d")!.getImageData(0, 0, w, h).data;
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (px[(y * w + x) * 4] < 200) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  if (x1 < 0) return c.toDataURL("image/png");
  const m = 24;
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w, x1 + m); y1 = Math.min(h, y1 + m);
  const r = document.createElement("canvas");
  r.width = x1 - x0;
  r.height = y1 - y0;
  r.getContext("2d")!.drawImage(c, x0, y0, r.width, r.height, 0, 0, r.width, r.height);
  return r.toDataURL("image/png");
}

/** `grande`: para la pantalla del cliente (otro monitor): no se escribe. Con `orden`, el nombre lo pone la oficina y el cliente lo ve al momento. */
export default function SignaturePad({ text, defaultName, onSave, confirmLabel = "Confirmar firma", grande = false, avisoLegal = false, orden, antes }: {
  text: string; defaultName: string; onSave: (name: string, dataUrl: string) => Promise<void>; confirmLabel?: string; grande?: boolean; avisoLegal?: boolean; orden?: string;
  /** Lo que va encima del texto (en la pantalla del cliente, en la columna de la izquierda). */
  antes?: React.ReactNode;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const nombre = useRef(name);
  useEffect(() => { nombre.current = name; });

  useEffect(() => {
    if (!orden) return;
    const c = canalFirma((m) => {
      if (!("id" in m) || m.id !== orden) return;
      if (grande && m.tipo === "nombre") setName(cleanClientName(m.nombre) ?? "");
      if (!grande && m.tipo === "dame") c.decir({ tipo: "nombre", id: orden, nombre: nombre.current });
    });
    if (grande) c.decir({ tipo: "dame", id: orden });
    return c.cerrar;
  }, [orden, grande]);

  function reset() {
    const c = canvasRef.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#0f172a";
    setHasInk(false);
  }
  useEffect(reset, []);

  // La ventana del otro monitor cambia de tamaño al colocarla: el recuadro se ajusta sin perder lo firmado.
  useEffect(() => {
    const c = canvasRef.current;
    if (!grande || !c) return;
    let [w, h] = [c.offsetWidth, c.offsetHeight];
    const o = new ResizeObserver(() => {
      if (!c.offsetWidth || (c.offsetWidth === w && c.offsetHeight === h)) return;
      const antes = document.createElement("canvas");
      antes.width = c.width;
      antes.height = c.height;
      antes.getContext("2d")!.drawImage(c, 0, 0);
      const [aw, ah] = [w, h];
      [w, h] = [c.offsetWidth, c.offsetHeight];
      const ratio = window.devicePixelRatio || 1;
      c.width = w * ratio;
      c.height = h * ratio;
      const ctx = c.getContext("2d")!;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      const k = Math.min(1, w / aw, h / ah);
      ctx.drawImage(antes, 0, 0, aw * k, ah * k);
      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#0f172a";
    });
    o.observe(c);
    return () => o.disconnect();
  }, [grande]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const aviso = (
    <div className={`rounded-xl bg-amber-50 px-4 py-3 text-amber-900 ${grande ? "text-[18px]" : "text-[15px]"}`}>
      <p className="font-semibold">{text}</p>
      {avisoLegal && <p className="mt-1 text-[13px] text-amber-700">Texto legal pendiente de aprobación por el abogado.</p>}
    </div>
  );
  return (
    // En el otro monitor, en dos columnas: así la firma y su botón se ven sin bajar.
    <div className={grande ? "grid gap-x-10 gap-y-4 lg:grid-cols-[1fr_1.15fr] lg:items-start" : "space-y-4"}>
      {grande ? <div>{antes}{aviso}</div> : <>{antes}{aviso}</>}
      <div className={grande ? "space-y-4" : "contents"}>
        {grande ? (
          <p className="text-[18px] text-slate-600">Firma: <strong className="text-[20px] text-[#0f2a44]">{name.trim() || "dile tu nombre a la oficina"}</strong></p>
        ) : (
          <Field label="Nombre de quien firma"><input className={inputCls} value={name} onChange={(e) => { setName(e.target.value); if (orden) decirFirma({ tipo: "nombre", id: orden, nombre: e.target.value }); }} /></Field>
        )}
        <div>
          <p className="mb-1.5 text-[16px] font-semibold text-slate-700">{grande ? "Firma aquí" : "Firma con el dedo"}</p>
          <canvas
            ref={canvasRef}
            className={`${grande ? "h-64 [@media(max-height:850px)]:h-44" : "h-48 [@media(max-height:700px)]:h-36"} w-full touch-none rounded-xl border border-dashed border-slate-400 bg-white`}
            onPointerDown={(e) => { drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); const ctx = e.currentTarget.getContext("2d")!; const p = point(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); }}
            onPointerMove={(e) => { if (!drawing.current) return; const ctx = e.currentTarget.getContext("2d")!; const p = point(e); ctx.lineTo(p.x, p.y); ctx.stroke(); setHasInk(true); }}
            onPointerUp={() => { drawing.current = false; }}
          />
        </div>
        {/* Siempre a la vista, aunque haya que bajar para leer lo de arriba. */}
        <div className={`sticky z-10 grid grid-cols-[auto_1fr] gap-3 bg-white py-3 ${grande ? "bottom-0" : "-bottom-5"}`}>
          <Button kind="outline" size={grande ? "lg" : "md"} onClick={reset}>Limpiar</Button>
          <Button size={grande ? "lg" : "md"} disabled={!hasInk || !name.trim() || busy} onClick={async () => { setBusy(true); try { await onSave(name.trim(), grande ? recortada(canvasRef.current!) : canvasRef.current!.toDataURL("image/png")); } finally { setBusy(false); } }}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
