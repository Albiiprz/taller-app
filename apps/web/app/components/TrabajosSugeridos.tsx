'use client';

// Sugerencias para el campo «Trabajo»: los servicios del inventario (incluidos los que llegan al importar órdenes).
import { useEffect, useState } from "react";
import { listInventoryProducts } from "../core/ordersApi";

export const TRABAJOS_ID = "trabajos-del-inventario";

export function TrabajosSugeridos() {
  const [nombres, setNombres] = useState<string[]>([]);
  useEffect(() => {
    listInventoryProducts()
      .then((ps) => setNombres([...new Set(ps.filter((p) => p.kind === "servicio").map((p) => p.name))].sort((a, b) => a.localeCompare(b, "es"))))
      .catch(() => setNombres([]));
  }, []);
  return (
    <datalist id={TRABAJOS_ID}>
      {nombres.map((n) => <option key={n} value={n} />)}
    </datalist>
  );
}
