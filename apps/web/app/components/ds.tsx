'use client';

// Sistema de diseño claro y sencillo (referencias de diseño de noviembre 2026):
// fondo blanco, texto azul marino, listas con líneas finas, un solo botón principal por pantalla.
// Úsalo en todas las pantallas nuevas: <Shell>, <PageHeader>, <Row>, <Button>…

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSession } from "./useSession";
import { ChatHeaderButton } from "./ChatWidget";
import { avisosSinLeer } from "../core/avisosApi";
import { getAccessToken } from "../core/authApi";

let unreadCache = 0;

export const C = {
  navy: "#0f2a44",
  text: "#0f172a",
  muted: "#64748b",
  line: "#e2e8f0",
  green: "#16a34a",
  amber: "#d97706",
  red: "#dc2626",
};

// ── Iconos (trazo fino, 24×24) ─────────────────────────────

const PATHS: Record<string, string> = {
  bell: "M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0",
  home: "M3 11l9-8 9 8M5 9.5V21h5v-6h4v6h5V9.5",
  search: "M21 21l-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z",
  calendar: "M8 2v4M16 2v4M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z",
  clipboard: "M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1zM8 6H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-2M8 11h8M8 15h5",
  box: "M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8",
  user: "M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z",
  wrench: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4 2.5-2.5z",
  back: "M15 18l-6-6 6-6",
  chevron: "M9 6l6 6-6 6",
  check: "M5 12l5 5L20 7",
  alert: "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  note: "M4 4h16v16H4zM8 9h8M8 13h8M8 17h5",
  plus: "M12 5v14M5 12h14",
  phone: "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z",
  pencil: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  whatsapp: "M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2-5.4A8.4 8.4 0 1 1 21 11.5z",
  sign: "M3 17c3-3 5-9 7-9s-1 9 1 9 3-4 5-4 1 3 3 3M3 21h18",
  doc: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8",
  history: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 3",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  scan: "M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  car: "M5 17h14M3 13l2-6h14l2 6v4h-2M3 13v4h2M3 13h18M7 17a2 2 0 1 0 0 .01M17 17a2 2 0 1 0 0 .01",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  close: "M6 6l12 12M18 6L6 18",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  medical: "M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z",
  umbrella: "M3 12a9 9 0 0 1 18 0zM12 12v7a2 2 0 0 1-4 0M12 3v0",
  cap: "M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5M22 9v6",
  layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5",
  cart: "M6 6h15l-1.5 9h-12zM6 6L5 3H2M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM18 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  play: "M7 4.5v15l12.5-7.5z",
  cup: "M17 9h1.5a3.5 3.5 0 0 1 0 7H17M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM8 3v3M12 3v3",
  pin: "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  login: "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3",
  checkCircle: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM8 12.5l2.8 2.8L16.5 9.5",
  chat: "M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM8 9h8M8 13h5",
};

export type IconName = keyof typeof PATHS;

export function I({ name, className = "h-5 w-5", strokeWidth = 1.8 }: { name: IconName; className?: string; strokeWidth?: number }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Wordmark({ className = "text-[22px]", corto = false }: { className?: string; corto?: boolean }) {
  return (
    <span className={`${className} tracking-tight text-[#0f2a44]`}>
      <span className={corto ? "hidden min-[360px]:inline" : undefined}>Talleres </span><b className="font-extrabold">MALU</b>
    </span>
  );
}

// ── Navegación ──────────────────────────────────────────────

type NavItem = { href: string; label: string; icon: IconName };
/** Grupo del menú de ordenador: al pulsarlo se abren sus páginas. */
type NavGroup = { label: string; items: NavItem[] };

const OFFICE_ROLES = ["Administración", "Oficina", "Contabilidad", "Jefe de Taller"];

function navFor(roles: string[]): { home: string; mobile: NavItem[]; desktop: Array<NavItem | NavGroup> } {
  const isOffice = roles.some((r) => OFFICE_ROLES.includes(r));
  const isAdmin = roles.includes("Administración");
  const canExport = isAdmin || roles.includes("Oficina");
  const isWorkshop = roles.some((r) => r === "Técnico" || r === "Jefe de Taller");
  const hoy: NavItem = { href: "/inicio", label: "Hoy", icon: "home" };
  const calendario: NavItem = { href: "/calendario", label: "Calendario", icon: "calendar" };
  const mis: NavItem = { href: "/tecnico/simple", label: "Mis trabajos", icon: "wrench" };
  const historial: NavItem = { href: "/ordenes", label: "Historial", icon: "clipboard" };
  const inventario: NavItem = { href: "/inventario", label: "Almacén", icon: "box" };
  const perfil: NavItem = { href: "/perfil", label: "Perfil", icon: "user" };
  const clientes: NavItem = { href: "/clientes", label: "Clientes", icon: "user" };
  const exportar: NavItem = { href: "/exportar", label: "Exportar", icon: "download" };
  const fichaje: NavItem = { href: "/fichaje", label: "Fichaje", icon: "clock" };
  const usuarios: NavItem = { href: "/ajustes/usuarios", label: "Usuarios", icon: "settings" };
  if (!isOffice) {
    // Fichaje siempre el primero del menú; la página de inicio sigue siendo «Mis trabajos».
    const m = isWorkshop ? [fichaje, mis, inventario, perfil] : [fichaje, inventario, perfil];
    return { home: isWorkshop ? mis.href : fichaje.href, mobile: m, desktop: m.filter((x) => x !== perfil) };
  }
  return {
    home: hoy.href,
    mobile: [fichaje, hoy, calendario, inventario, perfil],
    desktop: [
      hoy, calendario, fichaje,
      { label: "Taller", items: [...(isWorkshop ? [mis] : []), historial, inventario] },
      clientes,
      // Con una sola página no hace falta desplegar nada.
      ...(isAdmin ? [{ label: "Ajustes", items: [usuarios, exportar] }] : canExport ? [exportar] : []),
    ],
  };
}

function isActive(pathname: string, href: string) {
  if (href === "/inicio") return pathname === "/inicio";
  if (href === "/ordenes") return pathname.startsWith("/ordenes");
  if (href === "/ajustes/usuarios") return pathname.startsWith("/ajustes") || pathname.startsWith("/administracion");
  return pathname.startsWith(href);
}

function MenuGrupo({ grupo, pathname }: { grupo: NavGroup; pathname: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const on = grupo.items.some((n) => isActive(pathname, n.href));

  useEffect(() => {
    if (!open) return;
    const fuera = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", fuera);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative flex">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className={`relative flex items-center gap-1 px-3 text-[16px] ${on ? "font-bold text-[#0f2a44]" : "text-slate-600 hover:text-[#0f2a44]"}`}>
        {grupo.label}
        <I name="chevron" className={`h-4 w-4 transition-transform ${open ? "-rotate-90" : "rotate-90"}`} strokeWidth={2.2} />
        {on && <span className="absolute inset-x-3 bottom-0 h-[3px] rounded-full bg-[#0f2a44]" />}
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-1 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg">
          {grupo.items.map((n) => {
            const activa = isActive(pathname, n.href);
            return (
              <Link key={n.href} href={n.href} onClick={() => setOpen(false)}
                className={`flex items-center gap-3 rounded-xl px-3 py-3 text-[16px] ${activa ? "bg-slate-100 font-bold text-[#0f2a44]" : "text-slate-700 hover:bg-slate-50 hover:text-[#0f2a44]"}`}>
                <I name={n.icon} className="h-5 w-5 shrink-0" />{n.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Marco de todas las pantallas: barra de arriba (marca, título opcional, campana o acción),
 * menú de abajo en el móvil y menú arriba en el ordenador.
 * - back: muestra «‹» en el móvil para volver.
 * - title: texto junto a la marca («| Mis trabajos»).
 * - right: lo que va a la derecha (por defecto la campana de avisos).
 * - wide: ancho de escritorio (para pantallas con dos columnas o tablas).
 */
export function Shell({ children, back, title, right, wide = false, full = false, hideNav = false }: {
  children: React.ReactNode; back?: string; title?: string; right?: React.ReactNode; wide?: boolean; full?: boolean; hideNav?: boolean;
}) {
  const pathname = usePathname();
  const { activeUser } = useSession();
  const roles = (activeUser?.roles ?? []) as string[];
  const nav = navFor(roles);
  const [alerts, setAlerts] = useState(false);

  useEffect(() => {
    try { setAlerts(sessionStorage.getItem("ds_alerts") === "1"); } catch { /* ignore */ }
    const on = (e: Event) => setAlerts((e as CustomEvent<boolean>).detail);
    window.addEventListener("ds-alerts", on);
    return () => window.removeEventListener("ds-alerts", on);
  }, []);

  // La pantalla de antes, para las flechas de volver (la hoja y la firma no cuentan: no llevan este marco).
  useEffect(() => {
    try {
      const ahora = window.location.pathname + window.location.search;
      const antes = sessionStorage.getItem("ds-ruta");
      if (antes === ahora) return;
      if (antes) sessionStorage.setItem("ds-ruta-antes", antes);
      sessionStorage.setItem("ds-ruta", ahora);
    } catch { /* ignore */ }
  }, [pathname]);

  // Avisos sin leer (bandeja de /avisos): al abrir, cada minuto y cuando llega uno nuevo al móvil.
  const [unread, setUnread] = useState(unreadCache);
  useEffect(() => {
    const load = () => {
      if (!getAccessToken() || document.visibilityState === "hidden") return;
      void avisosSinLeer().then((r) => { unreadCache = r.unread; setUnread(r.unread); }).catch(() => undefined);
    };
    const set = (e: Event) => { unreadCache = Number((e as CustomEvent<number>).detail) || 0; setUnread(unreadCache); };
    const fromSw = (e: MessageEvent) => { if (e.data?.type === "aviso-nuevo") load(); };
    load();
    const t = window.setInterval(load, 60_000);
    window.addEventListener("avisos-sin-leer", set);
    document.addEventListener("visibilitychange", load);
    navigator.serviceWorker?.addEventListener("message", fromSw);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("avisos-sin-leer", set);
      document.removeEventListener("visibilitychange", load);
      navigator.serviceWorker?.removeEventListener("message", fromSw);
    };
  }, []);

  const bell = (
    <Link href="/avisos" aria-label={unread ? `Avisos: ${unread} sin leer` : "Avisos"} className="inline-flex p-1 text-[#0f2a44]">
      <span className="relative inline-flex">
        <I name="bell" className="h-7 w-7" />
        {unread > 0 ? (
          <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-red-600 px-1 text-[11px] font-bold leading-none text-white">{unread > 9 ? "9+" : unread}</span>
        ) : alerts && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white bg-red-600" />}
      </span>
    </Link>
  );

  return (
    <div className="ds min-h-screen bg-white text-slate-900">
      <header className="sticky top-0 z-30 has-[nav_[aria-expanded=true]]:z-[80] border-b border-slate-200 bg-white/95 backdrop-blur" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className={`mx-auto flex h-16 items-center gap-3 px-4 lg:h-[72px] ${full ? "lg:max-w-none lg:px-6" : "max-w-6xl"}`}>
          {back && (
            <Link href={back} aria-label="Volver" className="-ml-1 p-1 text-[#0f2a44] lg:hidden">
              <I name="back" className="h-7 w-7" />
            </Link>
          )}
          {/* Con la flecha de volver, en móviles muy estrechos solo «MALU». */}
          <Link href={nav.home} aria-label="Talleres MALU, inicio" className="shrink-0"><Wordmark corto={!!back && !title} className={title ? "text-[18px] min-[400px]:text-[19px] sm:text-[22px]" : undefined} /></Link>
          {title && (
            // En una sola línea: si el móvil es muy estrecho se corta con «…» en vez de partirse.
            <span className="flex min-w-0 items-center gap-2 whitespace-nowrap text-[17px] min-[400px]:text-[18px] font-extrabold tracking-tight text-[#0f2a44] sm:gap-3 sm:text-[22px] lg:hidden">
              <span className="h-6 w-px shrink-0 bg-slate-300 sm:h-7" /><span className="truncate">{title}</span>
            </span>
          )}
          <nav className="ml-auto hidden h-full items-stretch gap-1 lg:flex">
            {nav.desktop.map((n) => {
              if ("items" in n) return <MenuGrupo key={n.label} grupo={n} pathname={pathname} />;
              const on = isActive(pathname, n.href);
              return (
                <Link key={n.href} href={n.href} className={`relative flex items-center px-3 text-[16px] ${on ? "font-bold text-[#0f2a44]" : "text-slate-600 hover:text-[#0f2a44]"}`}>
                  {n.label}
                  {on && <span className="absolute inset-x-3 bottom-0 h-[3px] rounded-full bg-[#0f2a44]" />}
                </Link>
              );
            })}
            <Link href="/perfil" aria-label="Perfil" className="ml-2 flex items-center px-2 text-[#0f2a44]"><I name="user" className="h-6 w-6" /></Link>
          </nav>
          <div className="ml-auto flex items-center gap-1 lg:ml-2">
            <ChatHeaderButton />{right ?? bell}
            {roles.some((r) => r === "Oficina" || r === "Administración") && (
              // Tolday (registro de jornada) de TALLERES MALU, en una pestaña nueva.
              <a href="https://tolday.tolaistudio.com/app/dashboard" target="_blank" rel="noopener" aria-label="Abrir Tolday" title="Abrir Tolday"
                className="ml-1 inline-flex rounded-lg p-1 transition hover:opacity-80 active:scale-95">
                <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden="true">
                  <rect width="32" height="32" rx="7" fill="#080808" />
                  <text x="8" y="23" fontFamily="Inter, Arial, Helvetica, sans-serif" fontSize="18" fontWeight="800" fill="#FFFFFF">T</text>
                  <circle cx="24.5" cy="23.5" r="2.4" fill="#E8FF47" />
                </svg>
              </a>
            )}
          </div>
        </div>
      </header>

      <main className={`ds-page mx-auto w-full min-w-0 px-4 pb-32 pt-5 lg:pb-12 lg:pt-8 ${full ? "max-w-6xl lg:max-w-none lg:px-6" : wide ? "max-w-6xl" : "max-w-3xl"}`}>{children}</main>

      {!hideNav && (
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white lg:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          <div className="mx-auto flex max-w-xl">
            {nav.mobile.map((n) => {
              const on = isActive(pathname, n.href);
              return (
                <Link key={n.href} href={n.href} className={`relative flex flex-1 flex-col items-center gap-1 pb-3 pt-2.5 text-[12px] ${on ? "font-bold text-[#0f2a44]" : "text-slate-500"}`}>
                  <I name={n.icon} className="h-7 w-7" strokeWidth={on ? 2 : 1.6} />
                  {n.label}
                  {on && <span className="absolute bottom-1 h-[3px] w-10 rounded-full bg-[#0f2a44]" />}
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}

/** Avisa a la campana de la cabecera si hay avisos (piezas por pedir, revisiones…). */
export function setAlertsDot(on: boolean) {
  try { sessionStorage.setItem("ds_alerts", on ? "1" : "0"); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent("ds-alerts", { detail: on }));
}

// ── Piezas de pantalla ─────────────────────────────────────

export function PageHeader({ title, subtitle, right }: { title: string; subtitle?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[34px] font-extrabold leading-tight tracking-tight text-[#0f2a44] lg:text-[40px]">{title}</h1>
        {subtitle && <p className="mt-0.5 text-[17px] text-slate-500">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="flex items-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3.5 focus-within:border-[#0f2a44]">
      <I name="search" className="h-6 w-6 shrink-0 text-slate-500" />
      <input className="w-full bg-transparent text-[17px] font-normal text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-500" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function SectionHeader({ title, right, id }: { title: string; right?: React.ReactNode; id?: string }) {
  return (
    <div id={id} className="mt-7 flex scroll-mt-24 items-end justify-between border-b border-slate-300 pb-3">
      <h2 className="text-[24px] font-extrabold tracking-tight text-[#0f2a44]">{title}</h2>
      {right && <span className="text-[16px] text-slate-600">{right}</span>}
    </div>
  );
}

/** Título pequeño en mayúsculas («EN CURSO», «PENDIENTES»). */
export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="mb-3 mt-7 text-[17px] font-extrabold uppercase tracking-wide text-[#0f2a44]">{children}</p>;
}

type Tone = "slate" | "amber" | "green" | "red" | "navy";
const TONE: Record<Tone, { bg: string; text: string }> = {
  slate: { bg: "bg-slate-100", text: "text-[#0f2a44]" },
  amber: { bg: "bg-amber-50", text: "text-amber-600" },
  green: { bg: "bg-green-50", text: "text-green-700" },
  red: { bg: "bg-red-50", text: "text-red-600" },
  navy: { bg: "bg-[#0f2a44]", text: "text-white" },
};

export function Kpis({ items }: { items: Array<{ value: number; label: string; tone: Tone; href?: string }> }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      {items.map((k) => {
        const t = TONE[k.tone];
        const body = (
          <>
            <p className="text-[36px] font-extrabold leading-none">{k.value}</p>
            <p className="mt-1.5 text-[17px] font-semibold">{k.label}</p>
          </>
        );
        const cls = `block rounded-xl px-4 py-3.5 ${t.bg} ${t.text}`;
        return k.href ? <a key={k.label} href={k.href} className={cls}>{body}</a> : <div key={k.label} className={cls}>{body}</div>;
      })}
    </div>
  );
}

export function AlertBar({ children, href, onClick }: { children: React.ReactNode; href?: string; onClick?: () => void }) {
  const cls = "mt-4 flex w-full items-center gap-3 rounded-xl bg-red-50 px-4 py-3 text-left text-[17px] font-semibold text-red-600";
  const inner = <><I name="alert" className="h-6 w-6 shrink-0" />{children}</>;
  if (href) return <Link href={href} className={cls}>{inner}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={cls}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
}

/** Fila de lista: [hora |] matrícula/título en negrita, segunda línea gris, y algo a la derecha. */
export function Row({ lead, title, sub, right, href, onClick, highlight }: {
  lead?: React.ReactNode; title: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; href?: string; onClick?: () => void; highlight?: "red";
}) {
  const content = (
    <div className={`flex items-center gap-4 border-b border-slate-200 py-4 ${highlight === "red" ? "-mx-3 rounded-lg border-transparent bg-red-50 px-3" : ""}`}>
      {lead !== undefined && (
        <div className="flex shrink-0 items-center gap-4">
          <span className="w-[62px] text-[20px] font-extrabold tabular-nums text-[#0f2a44]">{lead}</span>
          <span className="h-7 w-px bg-slate-300" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[20px] font-extrabold tracking-tight text-[#0f2a44]">{title}</p>
        {sub && <p className="mt-0.5 truncate text-[16px] text-slate-600">{sub}</p>}
      </div>
      {right}
    </div>
  );
  if (href) return <Link href={href} className="block">{content}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className="block w-full text-left">{content}</button>;
  return content;
}

/** Fila con icono y flecha («Fotos y notas (opcional) ›»). */
export function LinkRow({ icon, label, href, onClick, open }: { icon: IconName; label: React.ReactNode; href?: string; onClick?: () => void; open?: boolean }) {
  const inner = (
    <span className="flex w-full items-center gap-4 border-b border-slate-200 py-5 text-[18px] text-[#0f2a44]">
      <I name={icon} className="h-7 w-7 shrink-0" />
      <span className="flex-1 text-left">{label}</span>
      <I name="chevron" className={`h-6 w-6 shrink-0 text-slate-600 transition-transform ${open ? "rotate-90" : ""}`} />
    </span>
  );
  if (href) return <Link href={href} className="block">{inner}</Link>;
  return <button type="button" onClick={onClick} className="block w-full">{inner}</button>;
}

type BtnKind = "primary" | "success" | "outline" | "danger" | "ghost";
const BTN: Record<BtnKind, string> = {
  primary: "bg-[#0f2a44] text-white hover:bg-[#163a5c]",
  success: "bg-green-600 text-white hover:bg-green-700",
  outline: "border border-slate-400 bg-white text-[#0f2a44] hover:bg-slate-50",
  danger: "border border-red-300 bg-white text-red-600 hover:bg-red-50",
  ghost: "text-[#0f2a44] hover:bg-slate-100",
};

export function Button({ kind = "primary", size = "md", full, className = "", icon, children, ...rest }: {
  kind?: BtnKind; size?: "sm" | "md" | "lg"; full?: boolean; icon?: IconName; className?: string; children: React.ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const sz = size === "lg" ? "px-5 py-[18px] text-[22px] rounded-xl" : size === "sm" ? "px-4 py-2 text-[16px] rounded-lg" : "px-5 py-3 text-[18px] rounded-xl";
  return (
    <button {...rest} className={`inline-flex items-center justify-center gap-2 font-bold transition active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100 ${sz} ${BTN[kind]} ${full ? "w-full" : ""} ${className}`}>
      {icon && <I name={icon} className={size === "lg" ? "h-7 w-7" : "h-5 w-5"} strokeWidth={2.2} />}
      {children}
    </button>
  );
}

export function TextLink({ children, onClick, href }: { children: React.ReactNode; onClick?: () => void; href?: string }) {
  const cls = "text-[17px] text-slate-600 underline underline-offset-4 hover:text-[#0f2a44]";
  if (href) return <Link href={href} className={cls}>{children}</Link>;
  return <button type="button" onClick={onClick} className={cls}>{children}</button>;
}

const STEP_PILL: Record<string, string> = {
  citado: "bg-amber-50 text-amber-700",
  en_taller: "bg-amber-50 text-amber-700",
  listo: "bg-green-50 text-green-700",
  entregado: "bg-slate-100 text-slate-700",
};
const STEP_TEXT: Record<string, string> = { citado: "Citado", en_taller: "En taller", listo: "Listo", entregado: "Entregado" };

export function StepPill({ step }: { step: "citado" | "en_taller" | "listo" | "entregado" }) {
  const cls = step === "citado" ? "bg-slate-100 text-slate-700" : STEP_PILL[step];
  return <span className={`inline-flex shrink-0 rounded-lg px-3 py-1 text-[16px] font-semibold ${cls}`}>{STEP_TEXT[step]}</span>;
}

/** Los 4 pasos de la orden con círculos unidos por una línea. */
export function Stepper({ step }: { step: "citado" | "en_taller" | "listo" | "entregado" }) {
  const steps = ["citado", "en_taller", "listo", "entregado"] as const;
  const at = steps.indexOf(step);
  return (
    <div className="flex items-start">
      {steps.map((s, i) => (
        <div key={s} className="flex flex-1 flex-col items-center">
          <div className="flex w-full items-center">
            <span className={`h-px flex-1 ${i === 0 ? "bg-transparent" : i <= at ? "bg-[#0f2a44]" : "bg-slate-300"}`} />
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 ${i <= at ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-400 bg-white"}`}>
              {i <= at && <I name="check" className="h-5 w-5" strokeWidth={3} />}
            </span>
            <span className={`h-px flex-1 ${i === steps.length - 1 ? "bg-transparent" : i < at ? "bg-[#0f2a44]" : "bg-slate-300"}`} />
          </div>
          <span className={`mt-2 text-[15px] ${i === at ? "font-extrabold text-[#0f2a44]" : "text-slate-600"}`}>{STEP_TEXT[s]}</span>
        </div>
      ))}
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: Array<{ value: T; label: string }>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-xl border border-slate-300 bg-white p-1">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={`flex-1 rounded-lg py-3 text-[18px] ${value === o.value ? "bg-slate-100 font-extrabold text-[#0f2a44]" : "text-slate-600"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Fila de importe («Revisión tacógrafo ...... 180,00 €»). */
export function MoneyRow({ label, value, strong, right }: { label: React.ReactNode; value: string; strong?: boolean; right?: React.ReactNode }) {
  return (
    <div className={`flex items-center gap-3 border-b border-slate-200 py-3.5 ${strong ? "border-b-0" : ""}`}>
      <span className={`flex-1 ${strong ? "text-[20px] font-extrabold text-[#0f2a44]" : "text-[18px] text-slate-700"}`}>{label}</span>
      <span className={`tabular-nums ${strong ? "text-[24px] font-extrabold text-[#0f2a44]" : "text-[18px] text-slate-800"}`}>{value}</span>
      {right}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[16px] font-semibold text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[14px] text-slate-500">{hint}</span>}
    </label>
  );
}

export const inputCls = "w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-[17px] font-normal text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#0f2a44]";

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-6 text-center text-[17px] text-slate-500">{children}</p>;
}

export function Toast({ message }: { message: string }) {
  if (!message) return null;
  return <div className="ds-toast fixed inset-x-4 bottom-28 z-50 mx-auto max-w-md rounded-xl bg-[#0f2a44] px-4 py-3 text-center text-[16px] font-semibold text-white shadow-xl lg:bottom-8">{message}</div>;
}

/** Ventana sencilla (para firmar, ajustar…). */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <div className="ds-fade fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center" onClick={onClose}>
      <div className="ds-sheet max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-[22px] font-extrabold text-[#0f2a44]">{title}</h3>
          <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-[16px] text-slate-500">Cerrar</button>
        </div>
        {children}
      </div>
    </div>
  );
}
