-- ====================================================
-- 247 · CONSUMO DE EMPLEADO (archivo renombrado: se corrió como 246_consumo_empleado)
-- ====================================================
-- Un empleado puede comprar algo del local con un descuento fijo. El % lo
-- configura sólo el dueño (kioscos.employee_discount_pct: las políticas RLS de
-- kioscos ya permiten UPDATE únicamente al dueño). La venta queda marcada como
-- 'employee_consumption', con quién consumió y el % aplicado.
--
-- register_sale es la misma del script 233, con estos 3 campos nuevos. Si la
-- pantalla no los manda, la venta es 'regular' como siempre.
-- Es idempotente: se puede correr más de una vez.

BEGIN;

ALTER TABLE public.kioscos
  ADD COLUMN IF NOT EXISTS employee_discount_pct NUMERIC NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kioscos_employee_discount_pct_check') THEN
    ALTER TABLE public.kioscos
      ADD CONSTRAINT kioscos_employee_discount_pct_check
      CHECK (employee_discount_pct >= 0 AND employee_discount_pct <= 100);
  END IF;
END $$;

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS sale_type TEXT NOT NULL DEFAULT 'regular',
  ADD COLUMN IF NOT EXISTS consumer_employee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS discount_pct NUMERIC;

CREATE INDEX IF NOT EXISTS idx_sales_employee_consumption
  ON public.sales (kiosko_id, created_at)
  WHERE sale_type = 'employee_consumption';

CREATE OR REPLACE FUNCTION register_sale(p_sale jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sale_id     uuid;
  v_created     boolean := false;
  v_item        jsonb;
  v_kiosko      uuid        := (p_sale->>'kiosko_id')::uuid;
  v_created_at  timestamptz := COALESCE((p_sale->>'created_at')::timestamptz, now());
  v_offline     boolean     := (p_sale->>'created_at') IS NOT NULL;
  v_reg         uuid        := NULLIF(p_sale->>'cash_register_id', '')::uuid;
  -- 246: consumo de empleado
  v_type        text        := COALESCE(NULLIF(p_sale->>'sale_type', ''), 'regular');
  v_consumer    uuid        := NULLIF(p_sale->>'consumer_employee_id', '')::uuid;
  v_disc        numeric     := NULL;
BEGIN
  IF v_kiosko IS NULL OR (p_sale->>'sale_number') IS NULL THEN
    RAISE EXCEPTION 'register_sale: kiosko_id y sale_number son obligatorios';
  END IF;

  PERFORM _assert_kiosko_member(v_kiosko);

  SELECT id INTO v_sale_id
    FROM sales
   WHERE kiosko_id = v_kiosko AND sale_number = p_sale->>'sale_number';

  IF v_sale_id IS NOT NULL THEN
    RETURN jsonb_build_object('sale_id', v_sale_id, 'created', false);
  END IF;

  IF v_reg IS NOT NULL THEN
    SELECT id INTO v_reg
      FROM cash_registers
     WHERE id = v_reg
       AND kiosko_id = v_kiosko
       AND (
         status = 'open'
         OR (v_offline AND opened_at <= v_created_at AND (closed_at IS NULL OR closed_at >= v_created_at))
       );
  END IF;

  IF v_reg IS NULL AND NOT v_offline THEN
    SELECT id INTO v_reg
      FROM cash_registers
     WHERE kiosko_id = v_kiosko AND status = 'open'
     ORDER BY opened_at DESC
     LIMIT 1;
  END IF;

  IF v_reg IS NULL AND v_offline THEN
    SELECT id INTO v_reg
      FROM cash_registers
     WHERE kiosko_id = v_kiosko
       AND opened_at <= v_created_at
       AND (closed_at IS NULL OR closed_at >= v_created_at)
     ORDER BY opened_at DESC
     LIMIT 1;
  END IF;

  IF v_reg IS NULL THEN
    RAISE EXCEPTION 'No hay una caja abierta: abrí la caja para registrar ventas';
  END IF;

  IF v_type NOT IN ('regular', 'employee_consumption') THEN
    v_type := 'regular';
  END IF;

  IF v_type = 'employee_consumption' THEN
    -- El empleado que consume tiene que ser de este local.
    IF v_consumer IS NULL OR NOT EXISTS (
      SELECT 1 FROM employees WHERE id = v_consumer AND kiosko_id = v_kiosko
    ) THEN
      RAISE EXCEPTION 'Consumo de empleado: elegí un empleado de este local';
    END IF;
    -- El % que queda registrado es el que configuró el dueño, no el que mande la pantalla.
    SELECT COALESCE(employee_discount_pct, 0) INTO v_disc FROM kioscos WHERE id = v_kiosko;
  ELSE
    v_consumer := NULL;
  END IF;

  INSERT INTO sales (
    kiosko_id, employee_id, sale_number, total_amount, payment_method, status, created_at, cash_register_id,
    sale_type, consumer_employee_id, discount_pct
  )
  VALUES (
    v_kiosko,
    NULLIF(p_sale->>'employee_id', '')::uuid,
    p_sale->>'sale_number',
    (p_sale->>'total_amount')::numeric,
    p_sale->>'payment_method',
    'completed',
    v_created_at,
    v_reg,
    v_type,
    v_consumer,
    v_disc
  )
  ON CONFLICT (kiosko_id, sale_number) DO NOTHING
  RETURNING id INTO v_sale_id;

  IF v_sale_id IS NOT NULL THEN
    v_created := true;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_sale->'items')
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM products
         WHERE id = (v_item->>'product_id')::uuid
           AND kiosko_id = v_kiosko
           AND is_active = true
      ) THEN
        RAISE EXCEPTION 'Producto no disponible para la venta: %', v_item->>'product_name';
      END IF;

      INSERT INTO sale_items (
        sale_id, product_id, product_name, quantity, unit_price, cost_price, subtotal
      )
      VALUES (
        v_sale_id,
        (v_item->>'product_id')::uuid,
        v_item->>'product_name',
        (v_item->>'quantity')::int,
        (v_item->>'unit_price')::numeric,
        COALESCE(
          NULLIF(v_item->>'cost_price', '')::numeric,
          (SELECT NULLIF(p.cost, 0) FROM products p
            WHERE p.id = (v_item->>'product_id')::uuid AND p.kiosko_id = v_kiosko)
        ),
        (v_item->>'unit_price')::numeric * (v_item->>'quantity')::int
      );

      UPDATE products
        SET stock_quantity = stock_quantity - (v_item->>'quantity')::int,
            updated_at      = now()
        WHERE id = (v_item->>'product_id')::uuid
          AND kiosko_id = v_kiosko;

      INSERT INTO stock_movements (
        product_id, kiosko_id, movement_type, quantity, reason, reference_id
      )
      VALUES (
        (v_item->>'product_id')::uuid,
        v_kiosko,
        'out',
        (v_item->>'quantity')::int,
        'venta ' || (p_sale->>'sale_number'),
        v_sale_id
      );
    END LOOP;
  ELSE
    SELECT id INTO v_sale_id
      FROM sales
     WHERE kiosko_id = v_kiosko AND sale_number = p_sale->>'sale_number';
  END IF;

  RETURN jsonb_build_object('sale_id', v_sale_id, 'created', v_created);
END;
$$;

-- Historial de ventas: igual que el script 218, con el tipo de venta agregado.
CREATE OR REPLACE FUNCTION sales_history(
  p_kiosko uuid,
  p_from   date DEFAULT NULL,
  p_to     date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tz   text := 'America/Argentina/Buenos_Aires';
  v_from timestamptz;
  v_to   timestamptz;
  v_res  jsonb;
BEGIN
  PERFORM _assert_kiosko_member(p_kiosko);

  v_from := CASE WHEN p_from IS NULL THEN NULL ELSE p_from::timestamp AT TIME ZONE v_tz END;
  v_to   := CASE WHEN p_to   IS NULL THEN NULL ELSE (p_to + 1)::timestamp AT TIME ZONE v_tz END;

  SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'created_at') DESC), '[]'::jsonb)
    INTO v_res
    FROM (
      SELECT jsonb_build_object(
               'id', s.id,
               'sale_number', s.sale_number,
               'total_amount', s.total_amount,
               'payment_method', s.payment_method,
               'status', COALESCE(s.status, 'completed'),
               'created_at', s.created_at,
               'cancel_reason', s.cancel_reason,
               'cash_register_id', s.cash_register_id,
               'employee_id', s.employee_id,
               'items_count', COALESCE((SELECT SUM(si.quantity) FROM sale_items si WHERE si.sale_id = s.id), 0),
               -- 246: consumo de empleado
               'sale_type', COALESCE(s.sale_type, 'regular'),
               'discount_pct', s.discount_pct,
               'consumer_name', (SELECT e.name FROM employees e WHERE e.id = s.consumer_employee_id)
             ) AS x
        FROM sales s
       WHERE s.kiosko_id = p_kiosko
         AND (v_from IS NULL OR s.created_at >= v_from)
         AND (v_to   IS NULL OR s.created_at <  v_to)
       ORDER BY s.created_at DESC
       LIMIT 1000
    ) q;

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION sales_history(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION sales_history(uuid, date, date) TO authenticated, service_role;

REVOKE ALL ON FUNCTION register_sale(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION register_sale(jsonb) TO authenticated, service_role;

INSERT INTO schema_migrations (version, notes)
VALUES ('246_employee_consumption', 'Consumo de empleado con descuento configurable por el dueño')
ON CONFLICT (version) DO NOTHING;

COMMIT;
