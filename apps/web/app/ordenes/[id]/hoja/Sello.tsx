'use client';

// Sello del taller, con la fecha de la firma del cliente.
export default function Sello({ fecha }: { fecha: string }) {
  const d = new Date(fecha);
  const dia = d.toLocaleDateString("es-ES", { day: "2-digit", month: "short", year: "numeric", timeZone: "Europe/Madrid" }).replace(/\./g, "").toUpperCase();
  return (
    <div className="sello" role="img" aria-label={`Sello de Talleres MALU, ${dia}`}>
      <div className="sello-marco">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/hoja/talleres-malu.png" alt="" />
        <p>TALLERES MALU, S.L.U. · CIF B-45329067</p>
        <p className="sello-fecha">{dia}</p>
        <p>C/ Marconi, 393 · Pol. Ind. Torrehierro · Talavera de la Reina</p>
      </div>
      <style jsx global>{`
        .sello { display: flex; justify-content: center; align-items: center; }
        .sello-marco { border: 2px solid #1d3f8f; outline: 1px solid #1d3f8f; outline-offset: 2px; border-radius: 6px; padding: 3px 9px 4px; text-align: center; color: #1d3f8f; transform: rotate(-3deg); opacity: .92; }
        .sello-marco img { height: 22px; width: auto; margin: 0 auto; display: block; }
        .sello-marco p { margin: 0 !important; font-size: 6.6px !important; line-height: 1.35; font-weight: 700; color: #1d3f8f !important; letter-spacing: .03em; white-space: nowrap; }
        .sello-marco .sello-fecha { font-size: 12px !important; font-weight: 900; letter-spacing: .08em; border-top: 1px solid #1d3f8f; border-bottom: 1px solid #1d3f8f; margin: 1.5px 0 !important; }
        @media print { .sello-marco { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
      `}</style>
    </div>
  );
}
