import { normalizeText } from "@/lib/products/apparel-import"

interface Comparable {
  id: string
  name: string
  brand?: string
  parent_code?: string
}

const words = (p: Comparable) => new Set(normalizeText(`${p.brand ?? ""} ${p.name}`).split(" ").filter(Boolean))

/** Ropa: los otros talles y colores del mismo artículo. Sin código de artículo, los de igual nombre y marca. */
export function sameArticle<T extends Comparable>(product: Comparable, all: T[]): T[] {
  const code = product.parent_code?.trim()
  const key = (p: Comparable) => `${normalizeText(p.name)}|${normalizeText(p.brand)}`
  return all.filter((p) => {
    if (p.id === product.id) return false
    const other = p.parent_code?.trim()
    return code || other ? code === other : key(p) === key(product)
  })
}

/** Kiosco: no hay un código que una, por ejemplo, los sabores de un alfajor. Se sugieren por nombre y marca, los más parecidos primero. */
export function similarProducts<T extends Comparable>(product: Comparable, all: T[]): T[] {
  const mine = words(product)
  return all
    .filter((p) => p.id !== product.id)
    .map((p) => {
      const theirs = words(p)
      const shared = [...mine].filter((w) => theirs.has(w)).length
      return { p, shared, score: shared / Math.max(mine.size, theirs.size, 1) }
    })
    .filter((x) => x.shared >= 2 && x.score >= 0.5)
    .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name))
    .map((x) => x.p)
}

export function searchProducts<T extends Comparable & { barcode?: string; sku?: string }>(query: string, all: T[]): T[] {
  const terms = normalizeText(query).split(" ").filter(Boolean)
  if (terms.length === 0) return []
  return all.filter((p) => {
    const text = normalizeText(`${p.name} ${p.brand ?? ""} ${p.barcode ?? ""} ${p.sku ?? ""}`)
    return terms.every((t) => text.includes(t))
  })
}

/** Pone el mismo costo a varios productos del local. Devuelve los ids que realmente cambiaron. */
export async function applyCost(supabase: any, kioskoId: string, ids: string[], cost: number) {
  const updated: string[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase
      .from("products")
      .update({ cost, updated_at: new Date().toISOString() })
      .eq("kiosko_id", kioskoId)
      .in("id", ids.slice(i, i + 100))
      .select("id")
    if (error) return { updated, error: error.message as string }
    for (const r of data ?? []) updated.push(r.id)
  }
  return { updated, error: null }
}
