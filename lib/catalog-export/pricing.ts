// Servicio de precios de exportacion. Funciones puras: se usan en el navegador
// para la vista previa en vivo y en el servidor para generar el archivo (el
// servidor recalcula todo desde la base; nunca confia en precios del cliente).

import type {
  AppliedRule,
  ExportFilters,
  ExportMode,
  ExportProduct,
  PricedProduct,
  PricingRules,
  RoundingConfig,
} from "./types"

export const MIN_PERCENTAGE = 0
export const MAX_PERCENTAGE = 1000

const norm = (value: string | null | undefined) => (value ?? "").trim().toLocaleLowerCase("es-AR")

/** Clave estable para una subcategoria dentro de su categoria. */
export function subcategoryKey(category: string | null | undefined, subcategory: string | null | undefined) {
  return `${norm(category)}::${norm(subcategory)}`
}

function lookup(map: Record<string, number>, key: string): number | undefined {
  // Las claves de categoria se comparan sin importar mayusculas/espacios.
  if (key in map) return map[key]
  const target = norm(key)
  for (const [k, v] of Object.entries(map)) {
    if (norm(k) === target) return v
  }
  return undefined
}

export function isValidPercentage(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= MIN_PERCENTAGE && value <= MAX_PERCENTAGE
}

export function applyProductMarkup(product: ExportProduct, rules: PricingRules): number | undefined {
  const v = rules.products[product.id]
  return isValidPercentage(v) ? v : undefined
}

export function applySubcategoryMarkup(product: ExportProduct, rules: PricingRules): number | undefined {
  if (!product.subcategory) return undefined
  const v = rules.subcategories[subcategoryKey(product.category, product.subcategory)]
  return isValidPercentage(v) ? v : undefined
}

export function applyCategoryMarkup(product: ExportProduct, rules: PricingRules): number | undefined {
  if (!product.category) return undefined
  const v = lookup(rules.categories, product.category)
  return isValidPercentage(v) ? v : undefined
}

export function applyGlobalMarkup(rules: PricingRules): number | undefined {
  return isValidPercentage(rules.general) ? rules.general : undefined
}

/** Jerarquia: producto > subcategoria > categoria > general > sin regla. */
export function resolveMarkup(product: ExportProduct, rules: PricingRules): { percentage: number; rule: AppliedRule } {
  const byProduct = applyProductMarkup(product, rules)
  if (byProduct !== undefined) return { percentage: byProduct, rule: "product" }
  const bySub = applySubcategoryMarkup(product, rules)
  if (bySub !== undefined) return { percentage: bySub, rule: "subcategory" }
  const byCat = applyCategoryMarkup(product, rules)
  if (byCat !== undefined) return { percentage: byCat, rule: "category" }
  const general = applyGlobalMarkup(rules)
  if (general !== undefined) return { percentage: general, rule: "general" }
  return { percentage: 0, rule: "none" }
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

function ceilToMultiple(value: number, step: number) {
  // round2 + epsilon evita que 1250.0000000002 salte a 1300.
  return Math.ceil(round2(value) / step - 1e-9) * step
}

/** Se aplica DESPUES del aumento porcentual. */
export function applyPriceRounding(value: number, rounding: RoundingConfig): number {
  if (!Number.isFinite(value)) return value
  switch (rounding.method) {
    case "integer":
      return Math.round(value)
    case "ceil10":
      return ceilToMultiple(value, 10)
    case "ceil50":
      return ceilToMultiple(value, 50)
    case "ceil100":
      return ceilToMultiple(value, 100)
    case "custom": {
      const step = Number(rounding.value)
      return Number.isFinite(step) && step > 0 ? ceilToMultiple(value, step) : round2(value)
    }
    case "none":
    default:
      return round2(value)
  }
}

export function calculateExportPrice(
  product: ExportProduct,
  rules: PricingRules,
  rounding: RoundingConfig,
): { percentage: number; rule: AppliedRule; finalPrice: number } {
  const { percentage, rule } = resolveMarkup(product, rules)
  const raw = product.price * (1 + percentage / 100)
  // Sin regla aplicada el precio queda igual al original (no se redondea).
  const finalPrice = rule === "none" ? round2(product.price) : applyPriceRounding(raw, rounding)
  return { percentage, rule, finalPrice }
}

/** Filtros de seleccion (no incluyen las validaciones, ver validation.ts). */
export function getExportableProducts(products: ExportProduct[], filters: ExportFilters): ExportProduct[] {
  const cats = new Set(filters.categories.map(norm))
  const brands = new Set(filters.brands.map(norm))
  const suppliers = new Set(filters.suppliers.map(norm))
  const excluded = new Set(filters.excludedProductIds)
  return products.filter((p) => {
    if (excluded.has(p.id)) return false
    if (!filters.includeInactive && !p.is_active) return false
    if (!filters.includeOutOfStock && (p.stock ?? 0) <= 0) return false
    if (cats.size && !cats.has(norm(p.category))) return false
    if (brands.size && !brands.has(norm(p.brand))) return false
    if (suppliers.size && !suppliers.has(norm(p.supplier))) return false
    return true
  })
}

/** Copia temporal del catalogo con el precio de exportacion calculado. */
export function priceProducts(
  products: ExportProduct[],
  mode: ExportMode,
  rules: PricingRules,
  rounding: RoundingConfig,
): PricedProduct[] {
  return products.map((p) => {
    if (mode === "own") {
      return { ...p, originalPrice: p.price, appliedPercentage: 0, appliedRule: "none", finalPrice: round2(p.price) }
    }
    const { percentage, rule, finalPrice } = calculateExportPrice(p, rules, rounding)
    return { ...p, originalPrice: p.price, appliedPercentage: percentage, appliedRule: rule, finalPrice }
  })
}

export interface PricingSummary {
  selected: number
  modified: number
  unmodified: number
  avgOriginal: number
  avgExported: number
  totalDifference: number
}

export function summarizePricing(rows: PricedProduct[]): PricingSummary {
  const selected = rows.length
  const modified = rows.filter((r) => r.finalPrice !== round2(r.originalPrice)).length
  const sumOriginal = rows.reduce((s, r) => s + r.originalPrice, 0)
  const sumExported = rows.reduce((s, r) => s + r.finalPrice, 0)
  return {
    selected,
    modified,
    unmodified: selected - modified,
    avgOriginal: selected ? round2(sumOriginal / selected) : 0,
    avgExported: selected ? round2(sumExported / selected) : 0,
    totalDifference: round2(sumExported - sumOriginal),
  }
}

export const RULE_LABELS: Record<AppliedRule, string> = {
  product: "Producto",
  subcategory: "Subcategoría",
  category: "Categoría",
  general: "General",
  none: "Sin regla",
}

export const ROUNDING_LABELS: Record<Exclude<RoundingConfig["method"], never>, string> = {
  none: "Sin redondeo",
  integer: "Al entero más cercano",
  ceil10: "Hacia arriba, múltiplo de $10",
  ceil50: "Hacia arriba, múltiplo de $50",
  ceil100: "Hacia arriba, múltiplo de $100",
  custom: "Personalizado",
}
