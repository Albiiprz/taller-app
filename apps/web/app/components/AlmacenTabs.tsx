'use client';

import Link from "next/link";
import { usePathname } from "next/navigation";
import { I, type IconName } from "./ds";

const PARTES: Array<{ href: string; label: string; icon: IconName }> = [
  { href: "/inventario", label: "Inventario", icon: "box" },
  { href: "/inventario/pedidos", label: "Pedidos", icon: "clipboard" },
  { href: "/inventario/albaranes", label: "Albaranes", icon: "doc" },
  { href: "/inventario/facturas", label: "Facturas", icon: "folder" },
];

/** Las cuatro partes del Almacén. */
export default function AlmacenTabs() {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label="Almacén" className="mb-5 grid grid-cols-4 gap-2">
      {PARTES.map((p) => {
        const on = p.href === "/inventario" ? pathname === "/inventario" : pathname.startsWith(p.href);
        return (
          <Link key={p.href} href={p.href} aria-current={on ? "page" : undefined}
            className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-2.5 text-center text-[13px] font-bold transition min-[400px]:text-[14px] sm:flex-row sm:justify-center sm:gap-2 sm:py-3 sm:text-[17px] ${on ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-300 bg-white text-[#0f2a44] hover:bg-slate-50"}`}>
            <I name={p.icon} className="h-6 w-6 shrink-0" />{p.label}
          </Link>
        );
      })}
    </nav>
  );
}
