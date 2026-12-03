// Pedidos de material a proveedores: sus tablas y cuáles están por llegar.
// Lo recibido sale de los albaranes unidos: si un albarán se anula, el pedido vuelve a estar pendiente.

import type { PedidoPendiente } from './parse-pedido';

export type Db = {
  query: (
    t: string,
    v?: unknown[],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ) => Promise<{ rows: any[]; rowCount?: number | null }>;
};

export const TABLAS_PEDIDOS = `
  CREATE TABLE IF NOT EXISTS supplier_orders (
    id BIGSERIAL PRIMARY KEY,
    supplier_name TEXT NOT NULL,
    supplier_cif TEXT NOT NULL DEFAULT '',
    supplier_key TEXT NOT NULL,
    number TEXT NOT NULL,
    number_key TEXT NOT NULL,
    other_numbers TEXT[] NOT NULL DEFAULT '{}',
    our_ref TEXT NOT NULL DEFAULT '',
    order_date DATE,
    due_date DATE,
    base NUMERIC(12,2),
    tax NUMERIC(12,2),
    total NUMERIC(12,2),
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_by TEXT,
    closed_at TIMESTAMPTZ,
    voided_by TEXT,
    voided_at TIMESTAMPTZ
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_supplier_orders_unique
    ON supplier_orders(supplier_key, number_key) WHERE voided_at IS NULL;
  CREATE TABLE IF NOT EXISTS supplier_order_lines (
    order_id BIGINT NOT NULL REFERENCES supplier_orders(id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL,
    ref TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    qty INTEGER NOT NULL,
    price NUMERIC(12,4),
    amount NUMERIC(12,2),
    PRIMARY KEY (order_id, line_no)
  );
  CREATE TABLE IF NOT EXISTS supplier_order_photos (
    order_id BIGINT NOT NULL REFERENCES supplier_orders(id) ON DELETE CASCADE,
    n INTEGER NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (order_id, n)
  );
  -- Qué unidades de cada línea del pedido llegaron y con qué albarán.
  CREATE TABLE IF NOT EXISTS supplier_order_receipts (
    order_id BIGINT NOT NULL,
    line_no INTEGER NOT NULL,
    note_id BIGINT NOT NULL REFERENCES delivery_notes(id) ON DELETE CASCADE,
    note_line_no INTEGER NOT NULL,
    qty INTEGER NOT NULL,
    PRIMARY KEY (order_id, line_no, note_id, note_line_no),
    FOREIGN KEY (order_id, line_no) REFERENCES supplier_order_lines(order_id, line_no) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_supplier_order_receipts_note ON supplier_order_receipts(note_id);
  -- Para quién es: un cliente (de la ficha o solo su nombre) o el taller. Si no se ha dicho, todo vacío.
  ALTER TABLE supplier_orders ADD COLUMN IF NOT EXISTS for_client_id BIGINT REFERENCES clients(id) ON DELETE SET NULL;
  ALTER TABLE supplier_orders ADD COLUMN IF NOT EXISTS for_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE supplier_orders ADD COLUMN IF NOT EXISTS for_stock BOOLEAN NOT NULL DEFAULT FALSE;
`;

/** Unidades ya recibidas de una línea del pedido (alias l). */
export const RECIBIDAS = `COALESCE((SELECT SUM(r.qty) FROM supplier_order_receipts r JOIN delivery_notes d ON d.id = r.note_id AND d.voided_at IS NULL
  WHERE r.order_id = l.order_id AND r.line_no = l.line_no), 0)::int`;

/** Los que tienen algo por llegar. */
export async function pedidosPendientes(
  db: Db,
  id?: number,
): Promise<PedidoPendiente[]> {
  const res = await db.query(
    `SELECT o.id, o.supplier_name, o.supplier_cif, o.number, o.other_numbers, o.our_ref,
            json_agg(json_build_object('n', l.line_no, 'referencia', l.ref, 'descripcion', l.description, 'cantidad', l.qty,
              'precio', l.price, 'recibidas', ${RECIBIDAS}) ORDER BY l.line_no) AS lineas
     FROM supplier_orders o JOIN supplier_order_lines l ON l.order_id = o.id
     WHERE o.voided_at IS NULL AND o.closed_at IS NULL ${id ? 'AND o.id = $1' : ''}
     GROUP BY o.id HAVING bool_or(${RECIBIDAS} < l.qty) ORDER BY o.id`,
    id ? [id] : [],
  );
  return (
    res.rows as Array<{
      id: string;
      supplier_name: string;
      supplier_cif: string;
      number: string;
      other_numbers: string[];
      our_ref: string;
      lineas: PedidoPendiente['lineas'];
    }>
  ).map((r) => ({
    id: String(r.id),
    proveedor: r.supplier_name,
    cif: r.supplier_cif,
    numero: r.number,
    otros: r.other_numbers,
    nuestra: r.our_ref,
    lineas: r.lineas,
  }));
}
