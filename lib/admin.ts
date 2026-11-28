// Cuentas con acceso al panel de administración de la plataforma (/dashboard/admin/*).
// Es la ÚNICA lista del lado de la app: si cambia, actualizar también la función
// is_platform_admin() en Supabase (scripts/240_platform_admin_emails.sql).
// atlasonecontact queda como cuenta de respaldo.
export const ADMIN_EMAILS = ["rocasares02@gmail.com", "atlasonecontact@gmail.com"]

export function isAdminEmail(email: string | null | undefined): boolean {
  return !!email && ADMIN_EMAILS.includes(email.trim().toLowerCase())
}
