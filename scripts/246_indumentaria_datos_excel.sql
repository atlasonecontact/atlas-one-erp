-- ====================================================
-- 246 · INDUMENTARIA: DATOS DEL EXCEL DEL LOCAL
-- ====================================================
-- Completa el script 244 con el resto de las columnas que trae el listado de una
-- tienda de ropa/calzado. Sólo AGREGA columnas opcionales (NULL): los kioscos y
-- los productos ya cargados no cambian. Es idempotente.
--
-- Sin este script la importación igual funciona, pero avisa que estas columnas
-- no se guardaron.
--
-- Reversión: ALTER TABLE products DROP COLUMN cash_price, DROP COLUMN ... (una por una).

BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS cash_price NUMERIC,        -- Precio contado (price es el de lista)
  ADD COLUMN IF NOT EXISTS size_type TEXT,            -- Letra / Numérico / Único
  ADD COLUMN IF NOT EXISTS manufacturer_code TEXT,    -- Código del fabricante
  ADD COLUMN IF NOT EXISTS catalog_code TEXT,         -- Código en el catálogo del local
  ADD COLUMN IF NOT EXISTS season TEXT,               -- Temporada
  ADD COLUMN IF NOT EXISTS source_status TEXT,        -- "Estado origen" del listado importado
  ADD COLUMN IF NOT EXISTS import_notes TEXT;         -- "Observaciones": qué revisar

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_cash_price_check') THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_cash_price_check CHECK (cash_price IS NULL OR cash_price >= 0);
  END IF;
END $$;

COMMIT;

-- Para que la API vea las columnas nuevas enseguida.
NOTIFY pgrst, 'reload schema';
