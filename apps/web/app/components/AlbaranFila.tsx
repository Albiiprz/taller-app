import { Row } from "./ds";
import { euros, fechaCorta, type AlbaranResumen } from "../core/albaranesApi";

/** Minúsculas y sin tildes, para buscar. */
export const plano = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** ¿Encaja con lo buscado? Por proveedor, número, fecha o pieza (varias palabras en cualquier orden). */
export function encaja(a: AlbaranResumen, q: string): boolean {
  const t = plano(`${a.proveedor} ${a.numero} ${a.numero.replace(/\s/g, "")} ${fechaCorta(a.fecha)} ${a.texto}`);
  return plano(q).split(/\s+/).filter(Boolean).every((p) => t.includes(p));
}

export function AlbaranFila({ a, conProveedor }: { a: AlbaranResumen; conProveedor: boolean }) {
  const titulo = conProveedor ? a.proveedor : `Nº ${a.numero}`;
  return (
    <Row
      href={`/inventario/albaranes/${a.id}`}
      title={<span className={a.anulado ? "text-slate-400 line-through" : ""}>{titulo}</span>}
      sub={[fechaCorta(a.fecha), conProveedor && `nº ${a.numero}`, `${a.lineas} ${a.lineas === 1 ? "línea" : "líneas"}`, a.guardadoPor && `lo guardó ${a.guardadoPor}`].filter(Boolean).join(" · ")}
      right={a.anulado
        ? <span className="shrink-0 rounded-lg bg-slate-100 px-3 py-1 text-[15px] font-semibold text-slate-600">Anulado</span>
        : <span className="shrink-0 text-[18px] font-bold tabular-nums text-[#0f2a44]">{euros(a.total ?? a.base)}</span>}
    />
  );
}
