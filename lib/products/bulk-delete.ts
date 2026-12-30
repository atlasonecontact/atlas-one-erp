import { fetchAllRows } from "@/lib/supabase/fetch-all"

// Tablas donde un producto deja historial que no se puede perder. Según la versión
// del esquema, borrar el producto borra en cascada estas filas en vez de dar error,
// así que se revisa ANTES de borrar y no se confía en que la base lo bloquee.
const HISTORY = [
  { table: "sale_items", column: "product_id" },
  { table: "purchase_items", column: "product_id" },
  { table: "merchandise_receipt_items", column: "product_id" },
  { table: "pedidos_internos_items", column: "producto_id" },
] as const

export interface BulkDeleteResult {
  deleted: string[]
  /** Con ventas, compras o pedidos: quedan desactivados. */
  deactivated: string[]
  failed: string[]
  error: string | null
}

/** Borra los productos sin historial y desactiva los que tienen. Si no puede revisar el historial, no toca ese lote. */
export async function deleteOrDeactivate(
  supabase: any,
  kioskoId: string,
  ids: string[],
  onProgress?: (done: number) => void,
): Promise<BulkDeleteResult> {
  const out: BulkDeleteResult = { deleted: [], deactivated: [], failed: [], error: null }
  const size = 50 // los ids viajan en la URL: con más, la consulta se rechaza por larga

  for (let i = 0; i < ids.length; i += size) {
    const batch = ids.slice(i, i + size)
    const checks = await Promise.all(
      HISTORY.map(({ table, column }) =>
        fetchAllRows((from, to) => supabase.from(table).select(column).in(column, batch).order("id").range(from, to)),
      ),
    )
    const checkError = checks.find((c) => c.error)?.error
    if (checkError) {
      out.failed.push(...batch)
      out.error ??= checkError.message
      onProgress?.(i + batch.length)
      continue
    }

    const used = new Set(checks.flatMap((c, n) => (c.data ?? []).map((r: any) => r[HISTORY[n].column] as string)))
    const free = batch.filter((id) => !used.has(id))
    const keep = batch.filter((id) => used.has(id))

    if (free.length > 0) {
      const { data, error } = await supabase.from("products").delete().eq("kiosko_id", kioskoId).in("id", free).select("id")
      if (error?.code === "23503") {
        // Algún otro registro los usa: la base no borró ninguno del lote.
        keep.push(...free)
      } else if (error) {
        out.failed.push(...free)
        out.error ??= error.message
      } else {
        const gone = new Set((data ?? []).map((r: any) => r.id))
        out.deleted.push(...free.filter((id) => gone.has(id)))
        out.failed.push(...free.filter((id) => !gone.has(id)))
      }
    }

    if (keep.length > 0) {
      const { data, error } = await supabase
        .from("products")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("kiosko_id", kioskoId)
        .in("id", keep)
        .select("id")
      if (error) out.error ??= error.message
      const done = new Set((data ?? []).map((r: any) => r.id))
      out.deactivated.push(...keep.filter((id) => done.has(id)))
      out.failed.push(...keep.filter((id) => !done.has(id)))
    }
    onProgress?.(i + batch.length)
  }
  return out
}
