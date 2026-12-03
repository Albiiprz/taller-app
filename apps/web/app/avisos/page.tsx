'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { LinkRow, PageHeader, SectionHeader, Shell } from "../components/ds";
import { FilaMaterial } from "../components/MaterialPedido";
import { misPendientes, type Material } from "../core/materialApi";
import { useSession } from "../components/useSession";
import { AvisosEstado } from "../components/AvisosActivar";
import { listAvisos, marcarAvisosLeidos, prefsAvisos, setPrefAviso, type Aviso, type PrefAviso } from "../core/avisosApi";

function hace(iso: string) {
  const d = new Date(iso);
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const hora = d.toLocaleTimeString("es-ES", { hour: "numeric", minute: "2-digit" });
  const dia = (x: Date) => x.toLocaleDateString("en-CA");
  if (dia(d) === dia(new Date())) return `hoy ${hora}`;
  if (dia(d) === dia(new Date(Date.now() - 86_400_000))) return `ayer ${hora}`;
  return `${d.toLocaleDateString("es-ES", { day: "numeric", month: "short" })} ${hora}`;
}

export default function AvisosPage() {
  const { activeUser } = useSession();
  const roles = (activeUser?.roles ?? []) as string[];
  const oficina = roles.includes("Oficina") || roles.includes("Administración");
  const [items, setItems] = useState<Aviso[] | null>(null);
  const [prefs, setPrefs] = useState<PrefAviso[]>([]);
  const [porLlegar, setPorLlegar] = useState<Material[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    listAvisos()
      .then((r) => {
        if (!alive) return;
        setItems(r.items);
        if (r.unread > 0) {
          void marcarAvisosLeidos().then(() => window.dispatchEvent(new CustomEvent("avisos-sin-leer", { detail: 0 }))).catch(() => undefined);
        }
      })
      .catch(() => alive && setError(true));
    // Solo los de Almacén y Administración reciben pedidos aquí
    misPendientes().then((p) => alive && setPorLlegar(p)).catch(() => undefined);
    prefsAvisos().then((p) => alive && setPrefs(p)).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  async function toggle(p: PrefAviso) {
    setPrefs((all) => all.map((x) => (x.tipo === p.tipo ? { ...x, on: !p.on } : x)));
    try { setPrefs(await setPrefAviso(p.tipo, !p.on)); } catch { setPrefs((all) => all.map((x) => (x.tipo === p.tipo ? p : x))); }
  }

  return (
    <Shell>
      <PageHeader title="Avisos" />
      <AvisosEstado />

      {oficina && (
        <div className="mt-4 border-t border-slate-200">
          <LinkRow icon="whatsapp" label="Citas de mañana: recordar al cliente" href="/avisos/manana" />
        </div>
      )}

      {porLlegar.length > 0 && (
        <>
          <SectionHeader title="Pedidos por llegar" right={porLlegar.length} />
          {porLlegar.map((m) => <FilaMaterial key={m.id} m={m} />)}
        </>
      )}

      <SectionHeader title="Últimos avisos" />
      {error && <p className="py-6 text-[17px] text-red-600">No se pudieron cargar los avisos. Prueba otra vez en un momento.</p>}
      {items === null && !error && <p className="py-6 text-[17px] text-slate-500">Cargando…</p>}
      {items?.length === 0 && <p className="py-6 text-[17px] text-slate-500">No hay avisos de hoy.</p>}
      <ul>
        {items?.map((a) => {
          const inner = (
            <>
              <span className="flex items-start gap-3">
                {!a.read && <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-red-600" aria-label="Nuevo" />}
                <span className="min-w-0 flex-1">
                  <span className={`block text-[17px] text-[#0f2a44] ${a.read ? "font-semibold" : "font-extrabold"}`}>{a.title}</span>
                  {a.body && <span className="mt-0.5 block whitespace-pre-line text-[16px] text-slate-600">{a.body}</span>}
                  <span className="mt-1 block text-[14px] text-slate-500">{hace(a.createdAt)}</span>
                </span>
              </span>
            </>
          );
          return (
            <li key={a.id} className="border-b border-slate-200">
              {a.url && a.url !== "/avisos" ? <Link href={a.url} className="block py-4 hover:bg-slate-50">{inner}</Link> : <div className="py-4">{inner}</div>}
            </li>
          );
        })}
      </ul>

      {prefs.length > 0 && (
        <>
          <SectionHeader title="Qué avisos quiero recibir" />
          <p className="mt-2 text-[15px] text-slate-500">De 21:00 a 7:00 no suena nada, salvo lo urgente (trabajos extra). Todo queda guardado aquí.</p>
          <ul>
            {prefs.map((p) => (
              <li key={p.tipo} className="flex items-center gap-4 border-b border-slate-200 py-4">
                <span className="flex-1 text-[17px] text-[#0f2a44]">{p.label}</span>
                <button type="button" role="switch" aria-checked={p.on} aria-label={p.label} onClick={() => void toggle(p)}
                  className={`relative h-8 w-14 shrink-0 rounded-full transition ${p.on ? "bg-green-600" : "bg-slate-300"}`}>
                  <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${p.on ? "left-7" : "left-1"}`} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Shell>
  );
}
