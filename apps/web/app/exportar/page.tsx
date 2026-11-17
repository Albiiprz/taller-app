'use client';

import { Button, Empty, PageHeader, Shell } from "../components/ds";
import { useSession } from "../components/useSession";
import { getAccessToken, handleSessionExpired, refreshAccessToken } from "../core/authApi";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "/api";

const EXPORTS = [
  { key: "clientes", label: "Clientes", desc: "Clientes con matrículas y contacto", file: "clientes.csv" },
  { key: "citas", label: "Citas", desc: "Todas las citas: técnico, estado, hora y notas", file: "citas.csv" },
  { key: "ordenes", label: "Trabajos", desc: "Órdenes con estado, tiempos, km y combustible", file: "ordenes.csv" },
  { key: "auditoria", label: "Historial de cambios", desc: "Todo lo que ha cambiado en cada orden", file: "auditoria.csv" },
];

export default function ExportarPage() {
  const { hasRole } = useSession();
  const canExport = hasRole("Administración") || hasRole("Oficina");

  async function download(key: string, filename: string) {
    const url = `${API_BASE}/export/${key}`;
    const get = () => {
      const token = getAccessToken();
      return fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    };
    try {
      let r = await get();
      if (r.status === 401) {
        if (!(await refreshAccessToken())) handleSessionExpired(true);
        r = await get();
        if (r.status === 401) handleSessionExpired(true);
      }
      const blob = await r.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch {
      alert("No se pudo descargar. Vuelve a entrar y prueba otra vez.");
    }
  }

  return (
    <Shell back="/administracion">
      <PageHeader title="Exportar datos" subtitle="Archivos CSV para abrir en Excel." />

      {!canExport && <Empty>Solo Administración y Oficina pueden exportar datos.</Empty>}

      {canExport && EXPORTS.map(({ key, label, desc, file }) => (
        <div key={key} className="flex items-center gap-4 border-b border-slate-200 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-[19px] font-extrabold tracking-tight text-[#0f2a44]">{label}</p>
            <p className="mt-0.5 text-[16px] text-slate-600">{desc}</p>
          </div>
          <Button kind="outline" size="sm" icon="download" onClick={() => void download(key, file)}>Descargar</Button>
        </div>
      ))}
    </Shell>
  );
}
