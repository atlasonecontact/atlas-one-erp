-- ============================================================================
-- 241_account_subscriptions.sql
-- Control manual de pagos de suscripción: el admin marca "pagó" desde
-- /dashboard/admin/cuentas y eso extiende paid_until un mes. Cuando paid_until
-- queda en el pasado, el dueño de la cuenta ve un cartel de "pagá la suscripción".
--
-- Va en una tabla aparte (no en profiles) para no tocar nada de lo existente:
-- RLS activado y SIN policies, así ningún usuario puede leerla ni escribirla
-- directo; solo se accede por las funciones de abajo (SECURITY DEFINER).
-- Cuentas sin fila = "sin registrar": no ven ningún cartel.
--
-- Reversion: DROP FUNCTION my_subscription_status(); DROP FUNCTION
--   admin_set_subscription(uuid, text); DROP TABLE account_subscriptions;
--   y volver a correr scripts/240_platform_admin_emails.sql.
-- ============================================================================

CREATE TABLE IF NOT EXISTS account_subscriptions (
  owner_id        uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  paid_until      timestamptz,
  last_payment_at timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      uuid
);

ALTER TABLE account_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON account_subscriptions FROM PUBLIC, anon, authenticated;

-- p_action = 'paid'   -> +1 mes desde el vencimiento actual (o desde hoy si ya venció o no tenía)
-- p_action = 'unpaid' -> vence ahora (el dueño ve el cartel al recargar)
CREATE OR REPLACE FUNCTION admin_set_subscription(p_owner_id uuid, p_action text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_current timestamptz;
  v_new     timestamptz;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  IF p_action NOT IN ('paid', 'unpaid') THEN
    RAISE EXCEPTION 'Acción inválida: %', p_action;
  END IF;

  SELECT paid_until INTO v_current FROM account_subscriptions WHERE owner_id = p_owner_id;

  IF p_action = 'paid' THEN
    v_new := GREATEST(COALESCE(v_current, now()), now()) + interval '1 month';
    INSERT INTO account_subscriptions (owner_id, paid_until, last_payment_at, updated_at, updated_by)
    VALUES (p_owner_id, v_new, now(), now(), auth.uid())
    ON CONFLICT (owner_id) DO UPDATE
      SET paid_until = EXCLUDED.paid_until,
          last_payment_at = EXCLUDED.last_payment_at,
          updated_at = now(),
          updated_by = auth.uid();
  ELSE
    v_new := now();
    INSERT INTO account_subscriptions (owner_id, paid_until, updated_at, updated_by)
    VALUES (p_owner_id, v_new, now(), auth.uid())
    ON CONFLICT (owner_id) DO UPDATE
      SET paid_until = EXCLUDED.paid_until,
          updated_at = now(),
          updated_by = auth.uid();
  END IF;

  RETURN jsonb_build_object('owner_id', p_owner_id, 'paid_until', v_new);
END;
$$;

-- Lo que lee el cartel: solo la fila del usuario logueado, y solo si es dueño de un kiosko
-- (los empleados no ven el cartel).
CREATE OR REPLACE FUNCTION my_subscription_status()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT jsonb_build_object(
           'paid_until', s.paid_until,
           'last_payment_at', s.last_payment_at
         )
    FROM account_subscriptions s
   WHERE s.owner_id = auth.uid()
     AND EXISTS (SELECT 1 FROM kioscos k WHERE k.owner_id = auth.uid());
$$;

-- El panel ahora también trae el estado de pago.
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
               'created_at', k.created_at
             ) AS x
        FROM kioscos k
        LEFT JOIN profiles p ON p.id = k.owner_id
        LEFT JOIN auth.users u ON u.id = k.owner_id
        LEFT JOIN account_subscriptions s ON s.owner_id = k.owner_id
    ) q;

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION admin_set_subscription(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_set_subscription(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION my_subscription_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_subscription_status() TO authenticated;
REVOKE ALL ON FUNCTION admin_list_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_list_accounts() TO authenticated;

INSERT INTO schema_migrations (version, notes)
VALUES ('241_account_subscriptions', 'Pagos de suscripcion manuales (admin marca pago +1 mes) y cartel de vencida')
ON CONFLICT (version) DO NOTHING;
