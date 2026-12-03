// Lo que ve el cliente al abrir el enlace de WhatsApp: su hoja y el botón para guardarla. Sin sesión.
import type { Metadata } from "next";
import Visto from "./Visto";

export const dynamic = "force-dynamic";
const titulo = (tipo?: string) => (tipo === "PRESUPUESTO" ? "Tu presupuesto" : tipo === "RECEPCION" ? "Tu hoja de recepción" : "Tu orden de reparación");

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const t = titulo((await leer((await params).token))?.tipo);
  return {
  title: `${t} · Talleres MALU`,
  description: "Mírala y guárdala en PDF.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  openGraph: {
    title: t,
    description: "Talleres MALU · Talavera de la Reina",
    images: [`${process.env.PUBLIC_WEB_URL || "https://taller-app.duckdns.org"}/icon-512.png`],
  },
  };
}

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";

async function leer(token: string): Promise<{ caduca: string; imagen: boolean; tipo?: string } | null> {
  if (!/^[A-Za-z0-9_-]{24}$/.test(token)) return null;
  const r = await fetch(`${API}/hoja-publica/${token}/datos`, { cache: "no-store" });
  return r.ok ? ((await r.json()) as { caduca: string; imagen: boolean; tipo?: string }) : null;
}

export default async function HojaClientePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const h = await leer(token);
  return (
    <main className="min-h-screen bg-[#f1f5f9] px-4 py-6 text-[#0f2a44]">
      <div className="mx-auto w-full max-w-2xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/hoja/talleres-malu.png" alt="Talleres MALU" className="h-12 w-auto" />
        {!h ? (
          <div className="mt-6 rounded-2xl bg-white p-6">
            <h1 className="text-[24px] font-extrabold">Este enlace ya no está disponible</h1>
            <p className="mt-2 text-[17px] text-slate-600">Llámanos y te lo volvemos a mandar: <a href="tel:+34925826518" className="font-semibold underline">925 82 65 18</a>.</p>
          </div>
        ) : (
          <>
            <Visto token={token} />
            <h1 className="mt-4 text-[26px] font-extrabold tracking-tight">{titulo(h.tipo)}</h1>
            <a href={`/h/${token}/pdf`} className="mt-4 flex h-14 w-full items-center justify-center rounded-xl bg-[#003172] text-[19px] font-bold text-white">Guardar en PDF</a>
            <a href={`/h/${token}/pdf?ver=1`} className="mt-2 flex h-12 w-full items-center justify-center rounded-xl border border-slate-400 bg-white text-[17px] font-bold">Ver el PDF</a>
            {h.imagen && (
              <a href={`/h/${token}/pdf?ver=1`} className="mt-4 block overflow-hidden rounded-xl bg-white shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/h/${token}/imagen`} alt={titulo(h.tipo)} className="block h-auto w-full" />
              </a>
            )}
            <p className="mt-4 text-center text-[15px] text-slate-500">
              Al abrirlo se guarda la hora, para saber que te ha llegado. Disponible hasta el {new Date(h.caduca).toLocaleDateString("es-ES", { day: "numeric", month: "long", timeZone: "Europe/Madrid" })}. ¿Dudas? <a href="tel:+34925826518" className="font-semibold underline">925 82 65 18</a>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
