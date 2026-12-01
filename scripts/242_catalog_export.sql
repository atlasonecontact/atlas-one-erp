-- ============================================================================
-- 242_catalog_export.sql
-- Exportacion inteligente de catalogo y precios para marketplaces.
--
-- No toca la tabla products: las listas para Rappi/PedidosYa/etc. se calculan
-- al exportar a partir del catalogo y de estas configuraciones.
--
-- catalog_export_profiles: una configuracion de precios por plataforma.
--   Las reglas van en JSONB porque las categorias/subcategorias de Atlas son
--   texto libre en products (no hay tabla con id al que referenciar):
--     category_rules    {"Bebidas": 20, "Snacks": 30}
--     subcategory_rules {"bebidas::gaseosas": 20}
--     product_rules     {"<product uuid>": 15}
-- catalog_export_history: cada exportacion con snapshot de la configuracion
--   (uso interno) y las filas exactas del archivo, para volver a descargarlo
--   identico aunque despues cambien los precios.
--
-- Permisos (employees.permissions):
--   can_export_catalog        ver, exportar, descargar e historial
--   can_manage_export_pricing crear/editar/borrar configuraciones de precios
--   El dueño del kiosko tiene todo.
--
-- Reversion: DROP TABLE catalog_export_history; DROP TABLE catalog_export_profiles;
--   DROP FUNCTION catalog_export_has_access(uuid, boolean);
-- ============================================================================

CREATE OR REPLACE FUNCTION catalog_export_has_access(p_kiosko_id uuid, p_manage boolean)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
      SELECT 1 FROM kioscos k WHERE k.id = p_kiosko_id AND k.owner_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM employees e
      WHERE e.kiosko_id = p_kiosko_id
        AND e.user_id = auth.uid()
        AND e.status = 'active'
        AND COALESCE(
          (e.permissions ->> CASE WHEN p_manage THEN 'can_manage_export_pricing' ELSE 'can_export_catalog' END)::boolean,
          false
        )
    );
$$;

REVOKE ALL ON FUNCTION catalog_export_has_access(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION catalog_export_has_access(uuid, boolean) TO authenticated;

CREATE TABLE IF NOT EXISTS catalog_export_profiles (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kiosko_id                 uuid NOT NULL REFERENCES kioscos(id) ON DELETE CASCADE,
  name                      text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  platform                  text NOT NULL CHECK (platform IN ('rappi','pedidosya','mercadolibre','tienda_online','otra','custom')),
  is_active                 boolean NOT NULL DEFAULT true,
  general_markup_percentage numeric(7,2) CHECK (general_markup_percentage IS NULL OR general_markup_percentage BETWEEN 0 AND 1000),
  category_rules            jsonb NOT NULL DEFAULT '{}'::jsonb,
  subcategory_rules         jsonb NOT NULL DEFAULT '{}'::jsonb,
  product_rules             jsonb NOT NULL DEFAULT '{}'::jsonb,
  rounding_method           text NOT NULL DEFAULT 'none' CHECK (rounding_method IN ('none','integer','ceil10','ceil50','ceil100','custom')),
  rounding_value            numeric(12,2) CHECK (rounding_value IS NULL OR rounding_value > 0),
  file_format               text NOT NULL DEFAULT 'xlsx' CHECK (file_format IN ('xlsx','csv')),
  columns                   jsonb NOT NULL DEFAULT '[]'::jsonb,
  column_headers            jsonb NOT NULL DEFAULT '{}'::jsonb,
  filters                   jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by                uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by                uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kiosko_id, name)
);

CREATE INDEX IF NOT EXISTS idx_catalog_export_profiles_kiosko ON catalog_export_profiles(kiosko_id, platform);

CREATE TABLE IF NOT EXISTS catalog_export_history (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kiosko_id              uuid NOT NULL REFERENCES kioscos(id) ON DELETE CASCADE,
  profile_id             uuid REFERENCES catalog_export_profiles(id) ON DELETE SET NULL,
  mode                   text NOT NULL CHECK (mode IN ('own','platform')),
  platform               text,
  file_name              text NOT NULL,
  file_format            text NOT NULL CHECK (file_format IN ('xlsx','csv')),
  products_count         integer NOT NULL DEFAULT 0,
  excluded_count         integer NOT NULL DEFAULT 0,
  warnings_count         integer NOT NULL DEFAULT 0,
  exported_by            uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  exported_by_name       text,
  configuration_snapshot jsonb NOT NULL,
  headers                jsonb NOT NULL,
  rows                   jsonb NOT NULL,
  status                 text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','failed')),
  created_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_catalog_export_history_kiosko ON catalog_export_history(kiosko_id, created_at DESC);

ALTER TABLE catalog_export_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_export_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cep_select ON catalog_export_profiles;
DROP POLICY IF EXISTS cep_insert ON catalog_export_profiles;
DROP POLICY IF EXISTS cep_update ON catalog_export_profiles;
DROP POLICY IF EXISTS cep_delete ON catalog_export_profiles;
CREATE POLICY cep_select ON catalog_export_profiles FOR SELECT TO authenticated
  USING (catalog_export_has_access(kiosko_id, false));
CREATE POLICY cep_insert ON catalog_export_profiles FOR INSERT TO authenticated
  WITH CHECK (catalog_export_has_access(kiosko_id, true));
CREATE POLICY cep_update ON catalog_export_profiles FOR UPDATE TO authenticated
  USING (catalog_export_has_access(kiosko_id, true))
  WITH CHECK (catalog_export_has_access(kiosko_id, true));
CREATE POLICY cep_delete ON catalog_export_profiles FOR DELETE TO authenticated
  USING (catalog_export_has_access(kiosko_id, true));

DROP POLICY IF EXISTS ceh_select ON catalog_export_history;
DROP POLICY IF EXISTS ceh_insert ON catalog_export_history;
CREATE POLICY ceh_select ON catalog_export_history FOR SELECT TO authenticated
  USING (catalog_export_has_access(kiosko_id, false));
CREATE POLICY ceh_insert ON catalog_export_history FOR INSERT TO authenticated
  WITH CHECK (catalog_export_has_access(kiosko_id, false) AND exported_by = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON catalog_export_profiles TO authenticated;
GRANT SELECT, INSERT ON catalog_export_history TO authenticated;
