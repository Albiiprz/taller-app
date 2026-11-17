'use client';

import { useEffect, useRef, useState } from "react";
import { Button, Field, inputCls } from "./ds";

// Recuadro para que el cliente firme con el dedo. Devuelve el nombre y la firma (PNG).
export default function SignaturePad({ text, defaultName, onSave, confirmLabel = "Confirmar firma" }: {
  text: string; defaultName: string; onSave: (name: string, dataUrl: string) => Promise<void>; confirmLabel?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);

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

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-amber-900">
        <p className="font-semibold">{text}</p>
        <p className="mt-1 text-[13px] text-amber-700">Texto legal pendiente de aprobación por el abogado.</p>
      </div>
      <Field label="Nombre de quien firma"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div>
        <p className="mb-1.5 text-[16px] font-semibold text-slate-700">Firma con el dedo</p>
        <canvas
          ref={canvasRef}
          className="h-48 w-full touch-none rounded-xl border border-dashed border-slate-400 bg-white"
          onPointerDown={(e) => { drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); const ctx = e.currentTarget.getContext("2d")!; const p = point(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); }}
          onPointerMove={(e) => { if (!drawing.current) return; const ctx = e.currentTarget.getContext("2d")!; const p = point(e); ctx.lineTo(p.x, p.y); ctx.stroke(); setHasInk(true); }}
          onPointerUp={() => { drawing.current = false; }}
        />
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-3">
        <Button kind="outline" onClick={reset}>Limpiar</Button>
        <Button disabled={!hasInk || !name.trim() || busy} onClick={async () => { setBusy(true); try { await onSave(name.trim(), canvasRef.current!.toDataURL("image/png")); } finally { setBusy(false); } }}>
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}
