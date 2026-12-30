import { sortSizes, variantLabel } from "@/lib/business-type"
import { normalizeBarcode } from "@/lib/products/barcode-match"

/**
 * Nombre con color y talle ("Remera X · Negro · T. M"). En ropa cada talle es un
 * producto con el mismo nombre: sin esto, en las listas no se distinguen.
 * Los productos de kiosco quedan igual.
 */
export function displayName(p: { name?: string | null; color?: string | null; size?: string | null } | null | undefined): string {
  if (!p) return ""
  const label = variantLabel(p)
  return label ? `${p.name ?? ""} · ${label}` : (p.name ?? "")
}

export function withDisplayName<T extends { name: string; color?: string | null; size?: string | null }>(p: T): T {
  return { ...p, name: displayName(p) }
}

/** Umbral de "stock bajo" fijo de las listas: 10 en kiosco, última unidad en ropa. */
export function lowStockLimit(p: { size?: string | null; color?: string | null; parentCode?: string | null; parent_code?: string | null }): number {
  return p.size || p.color || p.parentCode || p.parent_code ? 1 : 10
}

export interface PosVariant {
  id: string
  name: string
  baseName?: string
  category: string
  price: number
  stock: number
  status: string
  parentCode?: string
  color?: string
  size?: string
  imageUrl?: string
  manufacturerCode?: string
  [key: string]: any
}

export interface VariantGroup {
  key: string
  name: string
  category: string
  minPrice: number
  maxPrice: number
  stock: number
  imageUrl?: string
  variants: PosVariant[]
}

const groupKey = (p: PosVariant) => (p.parentCode ? `${p.parentCode}|${p.baseName ?? p.name}` : null)

export function buildGroup(variants: PosVariant[]): VariantGroup {
  const first = variants[0]
  const prices = variants.map((v) => v.price)
  return {
    key: groupKey(first) ?? first.id,
    name: first.baseName ?? first.name,
    category: first.category,
    minPrice: Math.min(...prices),
    maxPrice: Math.max(...prices),
    // Los negativos son errores de conteo: no le restan a los talles que sí hay.
    stock: variants.reduce((a, v) => a + Math.max(0, v.stock), 0),
    imageUrl: variants.find((v) => v.imageUrl)?.imageUrl,
    variants,
  }
}

/** Una entrada por artículo. Los productos sin código de artículo (kioscos) pasan tal cual. */
export function groupForGrid(products: PosVariant[]): (PosVariant | VariantGroup)[] {
  const groups = new Map<string, PosVariant[]>()
  const order: (PosVariant | string)[] = []
  for (const p of products) {
    const key = groupKey(p)
    if (!key) {
      order.push(p)
    } else if (groups.has(key)) {
      groups.get(key)!.push(p)
    } else {
      groups.set(key, [p])
      order.push(key)
    }
  }
  return order.map((o) => {
    if (typeof o !== "string") return o
    const variants = groups.get(o)!
    return variants.length === 1 ? variants[0] : buildGroup(variants)
  })
}

export const isGroup = (e: PosVariant | VariantGroup): e is VariantGroup => Array.isArray((e as VariantGroup).variants)

/** Todas las variantes del artículo al que pertenece `p` (aunque el buscador muestre sólo algunas). */
export function siblingsOf(group: VariantGroup, all: PosVariant[]): VariantGroup {
  const variants = all.filter((p) => groupKey(p) === group.key)
  return variants.length > 0 ? buildGroup(variants) : group
}

/** Código de artículo o de fabricante escaneado/tipeado -> sus variantes. */
export function findByArticleCode(all: PosVariant[], code: string): PosVariant[] {
  const wanted = normalizeBarcode(code)
  if (!wanted) return []
  const byParent = all.filter((p) => p.parentCode && normalizeBarcode(p.parentCode) === wanted)
  if (byParent.length > 0) return byParent
  return all.filter((p) => p.manufacturerCode && normalizeBarcode(p.manufacturerCode) === wanted)
}

export function byColor(variants: PosVariant[]): { color: string; variants: PosVariant[] }[] {
  const map = new Map<string, PosVariant[]>()
  for (const v of variants) map.set(v.color || "Sin color", [...(map.get(v.color || "Sin color") ?? []), v])
  return [...map].map(([color, list]) => {
    const order = sortSizes(list.map((v) => v.size || ""))
    return { color, variants: [...list].sort((a, b) => order.indexOf(a.size || "") - order.indexOf(b.size || "")) }
  })
}

/** Precio contado cuando cambia el de lista: mantiene la misma proporción. */
export function scaleCashPrice(cash: number | null | undefined, oldPrice: number, newPrice: number): number | null {
  if (!cash || cash <= 0 || oldPrice <= 0) return null
  return Math.round((cash * newPrice) / oldPrice)
}
