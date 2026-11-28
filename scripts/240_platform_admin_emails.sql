-- ============================================================================
-- 240_platform_admin_emails.sql
-- El panel /dashboard/admin/cuentas pasa a aceptar más de una cuenta admin
-- (rocasares02@gmail.com + atlasonecontact@gmail.com de respaldo). La lista
-- vive en is_platform_admin(); del lado de la app está en lib/admin.ts.
-- Reemplaza las dos funciones del script 229 con el mismo comportamiento,
-- solo cambia el chequeo de quién es admin.
--
-- Reversion: volver a correr scripts/229_admin_accounts_panel.sql y
--   DROP FUNCTION is_platform_admin();
-- ============================================================================

CREATE OR REPLACE FUNCTION is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = auth.uid()
      AND lower(email) IN ('rocasares02@gmail.com', 'atlasonecontact@gmail.com')
  );
$$;

CREATE OR REPLACE FUNCTION admin_list_accounts()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_res jsonb;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'created_at') DESC), '[]'::jsonb)
    INTO v_res
    FROM (
      SELECT jsonb_build_object(
               'kiosko_id', k.id,
               'kiosko_name', k.name,
               'owner_id', k.owner_id,
               'owner_email', u.email,
               'owner_name', p.full_name,
               'business_name', p.business_name,
               'access_status', COALESCE(p.access_status, 'approved'),
               'created_at', k.created_at
             ) AS x
        FROM kioscos k
        LEFT JOIN profiles p ON p.id = k.owner_id
        LEFT JOIN auth.users u ON u.id = k.owner_id
    ) q;

  RETURN v_res;
END;
$$;

CREATE OR REPLACE FUNCTION admin_set_access_status(p_profile_id uuid, p_status text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  IF p_status NOT IN ('approved', 'suspended') THEN
    RAISE EXCEPTION 'Estado inválido: %', p_status;
  END IF;

  UPDATE profiles SET access_status = p_status, updated_at = now()
  WHERE id = p_profile_id;

  RETURN jsonb_build_object('profile_id', p_profile_id, 'access_status', p_status);
END;
$$;

REVOKE ALL ON FUNCTION is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_platform_admin() TO authenticated;
REVOKE ALL ON FUNCTION admin_list_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_list_accounts() TO authenticated;
REVOKE ALL ON FUNCTION admin_set_access_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_set_access_status(uuid, text) TO authenticated;

INSERT INTO schema_migrations (version, notes)
VALUES ('240_platform_admin_emails', 'Admin del panel de cuentas: rocasares02 + atlasonecontact via is_platform_admin()')
ON CONFLICT (version) DO NOTHING;
