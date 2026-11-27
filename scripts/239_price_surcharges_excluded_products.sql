-- ============================================================================
-- 239_price_surcharges_excluded_products.sql
-- Permite excluir productos puntuales del recargo por horario (ej: el +10%
-- nocturno no se aplica a cigarrillos). Se guarda como una lista de ids de
-- producto dentro de la misma config del kiosko. Por defecto vacía, así que
-- el comportamiento actual no cambia para nadie hasta que excluyan algo.
--
-- Reversion: ALTER TABLE price_surcharges DROP COLUMN excluded_product_ids;
-- ============================================================================

ALTER TABLE price_surcharges
  ADD COLUMN IF NOT EXISTS excluded_product_ids UUID[] NOT NULL DEFAULT '{}';

INSERT INTO schema_migrations (version, notes)
VALUES ('239_price_surcharges_excluded_products', 'Agrega price_surcharges.excluded_product_ids para excluir productos del recargo por horario')
ON CONFLICT (version) DO NOTHING;
