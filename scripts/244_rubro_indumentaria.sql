-- ====================================================
-- 244 · RUBRO DEL NEGOCIO + VARIANTES (talle / color / modelo)
-- ====================================================
-- Agrega el rubro al kiosco/local ("kiosco" por defecto, así los negocios que
-- ya existen siguen exactamente igual) y columnas opcionales en products para
-- tiendas de ropa. Cada combinación talle+color sigue siendo su propio producto
-- (con su stock, precio y código), así ventas, caja y stock no cambian.
-- Es idempotente: se puede correr más de una vez.

BEGIN;

ALTER TABLE public.kioscos
  ADD COLUMN IF NOT EXISTS business_type TEXT NOT NULL DEFAULT 'kiosco';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'kioscos_business_type_check'
  ) THEN
    ALTER TABLE public.kioscos
      ADD CONSTRAINT kioscos_business_type_check
      CHECK (business_type IN ('kiosco', 'indumentaria'));
  END IF;
END $$;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS size TEXT,          -- Talle (S, M, 40, 38.5, Único…)
  ADD COLUMN IF NOT EXISTS color TEXT,         -- Color
  ADD COLUMN IF NOT EXISTS model TEXT,         -- Modelo
  ADD COLUMN IF NOT EXISTS gender TEXT,        -- Mujer / Hombre / Niños / Unisex
  ADD COLUMN IF NOT EXISTS parent_code TEXT;   -- Código de artículo que agrupa sus talles y colores

CREATE INDEX IF NOT EXISTS idx_products_kiosko_parent_code
  ON public.products (kiosko_id, parent_code)
  WHERE parent_code IS NOT NULL;

COMMIT;
