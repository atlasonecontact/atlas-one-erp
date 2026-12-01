// Permisos del modulo, resueltos del lado del servidor con la sesion del usuario.
// Misma logica que catalog_export_has_access() en scripts/242 y que
// useEmployeePermissions: el dueño manda primero.

import type { SupabaseClient } from "@supabase/supabase-js"

export interface ExportAccess {
  userId: string
  userName: string | null
  kioskoId: string
  isOwner: boolean
  canExport: boolean
  canManagePricing: boolean
}

export async function resolveExportAccess(supabase: SupabaseClient): Promise<ExportAccess | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const { data: kioscos } = await supabase.from("kioscos").select("id").eq("owner_id", user.id).limit(1)
  const fallbackName = (user.user_metadata?.full_name as string | undefined) ?? user.email ?? null
  if (kioscos && kioscos.length > 0) {
    return {
      userId: user.id,
      userName: fallbackName,
      kioskoId: kioscos[0].id,
      isOwner: true,
      canExport: true,
      canManagePricing: true,
    }
  }

  const { data: emp } = await supabase
    .from("employees")
    .select("kiosko_id, name, permissions")
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle()
  if (!emp) return null

  const perms = (emp.permissions ?? {}) as Record<string, unknown>
  return {
    userId: user.id,
    userName: emp.name ?? fallbackName,
    kioskoId: emp.kiosko_id,
    isOwner: false,
    canExport: perms.can_export_catalog === true,
    canManagePricing: perms.can_manage_export_pricing === true,
  }
}
