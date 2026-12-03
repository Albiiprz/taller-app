'use client';

// Barra de arriba y papel de las hojas para el cliente (orden y presupuesto).
export default function EstiloPantalla() {
  return (
      <style jsx global>{`
        .hoja-screen { min-height: 100vh; background: #f1f5f9; padding: 0 0 24px !important; }
        .hoja-screen > article { max-width: min(210mm, calc(100% - 32px)); }
        .hoja-toolbar { position: sticky; top: 0; z-index: 20; margin: 0 0 18px; padding: env(safe-area-inset-top) 16px 0; background: #fff; border-bottom: 1px solid #e2e8f0; box-shadow: 0 1px 8px rgba(15, 42, 68, .05); font-family: Inter, Arial, sans-serif; color: #0f2a44; }
        .hoja-barra { max-width: 1180px; min-height: 68px; margin: 0 auto; display: flex; align-items: center; gap: 12px; }
        .hoja-volver { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 42px; height: 42px; border-radius: 12px; transition: background .15s; }
        .hoja-volver:hover { background: #f1f5f9; }
        .hoja-titulo { min-width: 0; flex: 1; }
        .hoja-titulo p { margin: 0; font-size: 18px; font-weight: 800; letter-spacing: -.01em; line-height: 1.2; }
        .hoja-titulo span { display: block; font-size: 14px; color: #64748b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .hoja-acciones { flex: none; display: flex; align-items: center; gap: 8px; }
        .hoja-accion { display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 44px; padding: 0 15px; border-radius: 12px; background: #f1f5f9; font-size: 15px; font-weight: 700; white-space: nowrap; transition: background .15s, transform .1s; }
        .hoja-accion:hover { background: #e2e8f0; }
        .hoja-accion:active { transform: scale(.97); }
        .hoja-accion:disabled { opacity: .5; }
        .hoja-accion-wa { background: #e7f8ee; color: #0b6b34; }
        .hoja-accion-wa:hover { background: #d3f2e0; }
        .hoja-accion-ok { background: #003172; color: #fff; margin-left: 6px; }
        .hoja-accion-ok:hover { background: #0a418e; }
        .hoja-hecha { display: inline-flex; width: 18px; height: 18px; border-radius: 50%; background: #16a34a; color: #fff; align-items: center; justify-content: center; font-size: 11px; line-height: 1; }
        .hoja-abierta { width: auto; min-width: 26px; padding: 0 5px; border-radius: 9px; background: #0369a1; letter-spacing: -3px; padding-right: 8px; }
        .hoja-error { position: absolute; right: 16px; top: 100%; margin-top: 8px !important; max-width: min(460px, calc(100vw - 32px)); box-shadow: 0 4px 14px rgba(15, 42, 68, .12); }
        @media (max-width: 900px) {
          .hoja-barra { flex-wrap: wrap; gap: 6px 8px; padding: 8px 0 10px; }
          .hoja-titulo { flex: 1 1 calc(100% - 60px); }
          .hoja-acciones { flex: 1 1 100%; display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
          .hoja-acciones1 { grid-template-columns: 1fr; }
          .hoja-accion { flex-direction: column; gap: 2px; height: 56px; min-width: 0; padding: 0 2px; font-size: 12.5px !important; position: relative; }
          .hoja-accion-ok { margin-left: 0; }
          .hoja-hecha { position: absolute; top: 5px; right: 8px; }
          .hoja-largo { display: none; }
        }
        .hoja { max-width: 210mm; margin: 0 auto; background: #fff; color: #0f172a; padding: 14mm; font-family: Inter, Arial, sans-serif; font-size: 12px; line-height: 1.45; box-shadow: 0 1px 3px rgba(15, 42, 68, .12); }
        .hoja-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; }
        .hoja-brand { font-size: 22px; color: #0f2a44; margin: 0 0 4px; letter-spacing: -0.01em; }
        .hoja-brand b { font-weight: 800; }
        .hoja-ref { text-align: right; font-size: 11px; color: #475569; white-space: nowrap; }
        .hoja-ref p { margin: 0; }
        .hoja-title { font-size: 22px; font-weight: 800; color: #0f2a44; margin: 16px 0 10px; letter-spacing: -0.01em; }
        .hoja-small { font-size: 10px; color: #64748b; margin: 2px 0; }
        .hoja-note { font-size: 10px; color: #64748b; }
        .hoja-k { font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .04em; margin: 0 0 1px; }
        .hoja-strong { font-weight: 800; color: #0f2a44; }
        .hoja-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; break-inside: avoid; }
        .hoja-box h2 { font-size: 13px; font-weight: 800; color: #0f2a44; margin: 0 0 6px; }
        .hoja-box p { margin: 0; }
        .hoja-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 16px; }
        .hoja-full { grid-column: 1 / -1; }
        .hoja-table { width: 100%; border-collapse: collapse; }
        .hoja-table th { font-size: 10px; font-weight: 600; color: #64748b; text-align: left; border-bottom: 1px solid #cbd5e1; padding: 4px 6px; }
        .hoja-table td { border-bottom: 1px solid #e2e8f0; padding: 5px 6px; vertical-align: top; }
        .hoja-table .num { text-align: right; white-space: nowrap; }
        .hoja-totals { margin: 8px 0 0 auto; max-width: 260px; }
        .hoja-totals p { display: flex; justify-content: space-between; padding: 3px 6px; }
        .hoja-total { background: #f0fdf4; border-radius: 6px; font-size: 14px; font-weight: 800; color: #0f2a44; padding: 6px !important; margin-top: 2px !important; }
        .hoja-signs { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; break-inside: avoid; }
        .hoja-sello { display: flex; align-items: center; justify-content: center; padding: 6px 0 4px; }
        .hoja-sign-box { height: 60px; border-bottom: 1px solid #94a3b8; margin: 6px 0; }
        .hoja-sign-img { height: 60px; max-width: 100%; object-fit: contain; margin: 4px 0; }
        .hoja-garantia { display: flex; gap: 10px; align-items: flex-start; margin: 6px 0 10px; break-inside: avoid; }
        .hoja-garantia p { margin: 0; }
        @media (max-width: 640px) {
          .hoja-screen > article { max-width: calc(100% - 24px); }
          .hoja-toolbar { margin-bottom: 14px; padding-left: 12px; padding-right: 12px; }
          .hoja { padding: 16px; }
          .hoja-head { flex-direction: column; }
          .hoja-ref { text-align: left; }
          .hoja-signs { grid-template-columns: 1fr; }
        }
        @media print {
          .hoja-screen { background: #fff; padding: 0 !important; }
          .hoja-screen > article { max-width: none; }
          .hoja-toolbar, nav, [aria-label="Activar avisos"] { display: none !important; }
          .hoja { padding: 0 1.5mm; max-width: none; box-shadow: none; }
          .hoja-total { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          @page { size: A4; margin: 12mm; }
        }
      `}</style>
  );
}
