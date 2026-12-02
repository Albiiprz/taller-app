-- Une en un solo servicio todos los «Mano de obra de tacógrafos …» del inventario (2026-12-02, pedido por Alba).
-- El detalle de cada trabajo sigue en su orden y en su presupuesto. Es para una sola vez:
-- si se repite más adelante, uniría también los creados a propósito con «No es el mismo».
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE viejos ON COMMIT DROP AS
  SELECT id, price, labor_minutes, created_at FROM products
  WHERE kind = 'servicio' AND translate(lower(name), 'ó', 'o') ~ '^mano\s+de\s+obra\s+de\s+tacografos?\M';
DO $$
DECLARE
  destino TEXT;
  precios INT;
  antes TEXT;
  despues TEXT;
BEGIN
  SELECT id INTO destino FROM viejos ORDER BY created_at, id LIMIT 1;
  IF destino IS NULL THEN RETURN; END IF;
  SELECT COUNT(DISTINCT price) INTO precios FROM viejos WHERE price > 0;
  IF precios > 1 THEN RAISE EXCEPTION 'hay precios distintos: se decide a mano'; END IF;
  IF EXISTS (SELECT 1 FROM viejos WHERE labor_minutes IS NOT NULL AND id <> destino) THEN
    RAISE EXCEPTION 'hay un tiempo puesto a mano: se decide a mano';
  END IF;
  IF EXISTS (SELECT 1 FROM stock_moves WHERE product_id IN (SELECT id FROM viejos)) THEN
    RAISE EXCEPTION 'hay movimientos de stock: se decide a mano';
  END IF;

  -- Los presupuestos solo cambian de enlace: conceptos, horas y precios quedan igual.
  SELECT md5(string_agg(work_order_id || status || x.l::text, '|' ORDER BY work_order_id, x.n)) INTO antes
  FROM work_order_budgets, LATERAL (SELECT e - 'productId' AS l, n FROM jsonb_array_elements(lines_json) WITH ORDINALITY t(e, n)) x;

  UPDATE work_order_budgets b SET lines_json = (
    SELECT jsonb_agg(CASE WHEN e->>'productId' IN (SELECT id FROM viejos) THEN jsonb_set(e, '{productId}', to_jsonb(destino)) ELSE e END ORDER BY n)
    FROM jsonb_array_elements(b.lines_json) WITH ORDINALITY t(e, n))
  WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(b.lines_json) e WHERE e->>'productId' IN (SELECT id FROM viejos WHERE id <> destino));

  SELECT md5(string_agg(work_order_id || status || x.l::text, '|' ORDER BY work_order_id, x.n)) INTO despues
  FROM work_order_budgets, LATERAL (SELECT e - 'productId' AS l, n FROM jsonb_array_elements(lines_json) WITH ORDINALITY t(e, n)) x;
  IF antes IS DISTINCT FROM despues THEN RAISE EXCEPTION 'un presupuesto cambiaría algo más que el enlace'; END IF;

  UPDATE work_order_extra_works SET product_id = destino WHERE product_id IN (SELECT id FROM viejos);
  UPDATE service_labor_times SET product_id = destino WHERE product_id IN (SELECT id FROM viejos);
  UPDATE products SET name = 'Mano de obra de tacógrafos', updated_at = NOW(),
         price = COALESCE(NULLIF(price, 0), (SELECT MAX(price) FROM viejos WHERE price > 0))
  WHERE id = destino;
  DELETE FROM products WHERE id IN (SELECT id FROM viejos WHERE id <> destino);
END $$;
COMMIT;
