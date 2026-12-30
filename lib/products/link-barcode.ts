import { normalizeText } from "@/lib/products/apparel-import"
import type { PosVariant } from "@/lib/products/variants"

/** Todas las palabras tienen que aparecer en algún dato del producto, en cualquier orden. */
export function searchVariants(all: PosVariant[], query: string): PosVariant[] {
  const words = normalizeText(query).split(" ").filter(Boolean)
  if (words.length === 0) return []
  return all.filter((p) => {
    const text = normalizeText([p.baseName ?? p.name, p.brand, p.color, p.size, p.sku, p.parentCode, p.manufacturerCode].filter(Boolean).join(" "))
    return words.every((w) => text.includes(w))
  })
}

/** Guarda el código de barras en un producto. Devuelve un mensaje de error, o null si quedó guardado. */
export async function linkBarcode(supabase: any, kioskoId: string, productId: string, code: string): Promise<string | null> {
  const barcode = code.trim()
  if (!barcode) return "El código está vacío"
  const { data: taken, error: checkError } = await supabase
    .from("products")
    .select("id, name, color, size")
    .eq("kiosko_id", kioskoId)
    .eq("barcode", barcode)
    .neq("id", productId)
    .limit(1)
  if (checkError) return checkError.message
  if (taken?.length) {
    const t = taken[0]
    return `Ese código ya lo tiene "${[t.name, t.color, t.size].filter(Boolean).join(" · ")}"`
  }
  const { data, error } = await supabase
    .from("products")
    .update({ barcode, updated_at: new Date().toISOString() })
    .eq("id", productId)
    .eq("kiosko_id", kioskoId)
    .select("id")
  if (error) return error.message
  // Sin permiso, la base no da error: simplemente no actualiza ninguna fila.
  if (!data?.length) return "No se pudo guardar: tu usuario no tiene permiso para modificar productos"
  return null
}
