-- ====================================================
-- 245 · PANEL ADMIN: QUITAR CUENTAS DE LA LISTA
-- ====================================================
-- Permite sacar de /dashboard/admin/cuentas las cuentas de prueba para que no
-- se vean más. NO borra la cuenta ni sus datos (ventas, productos, etc.):
-- sólo deja de mostrarla en el panel, y se puede volver a mostrar.
-- Es idempotente: se puede correr más de una vez.

BEGIN;

CREATE TABLE IF NOT EXISTS admin_hidden_accounts (
  kiosko_id  UUID PRIMARY KEY REFERENCES kioscos(id) ON DELETE CASCADE,
  hidden_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  hidden_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

-- Sólo se toca a través de las funciones de abajo.
ALTER TABLE admin_hidden_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON admin_hidden_accounts FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION admin_set_account_hidden(p_kiosko_id uuid, p_hidden boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  IF p_hidden THEN
    INSERT INTO admin_hidden_accounts (kiosko_id, hidden_by)
    VALUES (p_kiosko_id, auth.uid())
    ON CONFLICT (kiosko_id) DO NOTHING;
  ELSE
    DELETE FROM admin_hidden_accounts WHERE kiosko_id = p_kiosko_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION admin_set_account_hidden(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_set_account_hidden(uuid, boolean) TO authenticated;

-- Misma lista que en el script 241, con el campo "hidden" agregado.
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
               'paid_until', s.paid_until,
               'last_payment_at', s.last_payment_at,
               'created_at', k.created_at,
               'hidden', (h.kiosko_id IS NOT NULL)
             ) AS x
        FROM kioscos k
        LEFT JOIN profiles p ON p.id = k.owner_id
        LEFT JOIN auth.users u ON u.id = k.owner_id
        LEFT JOIN account_subscriptions s ON s.owner_id = k.owner_id
        LEFT JOIN admin_hidden_accounts h ON h.kiosko_id = k.id
    ) q;

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION admin_list_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_list_accounts() TO authenticated;

INSERT INTO schema_migrations (version, notes)
VALUES ('245_admin_hide_accounts', 'Panel admin: quitar cuentas de prueba de la lista (no borra datos)')
ON CONFLICT (version) DO NOTHING;

COMMIT;
