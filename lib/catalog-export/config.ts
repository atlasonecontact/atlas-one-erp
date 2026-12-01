// Configuracion de una exportacion: validacion (zod) y mapeo con la tabla
// catalog_export_profiles.

import { z } from "zod"
import { MAX_PERCENTAGE, MIN_PERCENTAGE } from "./pricing"
import { DEFAULT_FILTERS, EMPTY_RULES, type ColumnKey, type ExportFilters, type PlatformId, type PricingRules, type RoundingConfig } from "./types"

const pct = z.number().finite().min(MIN_PERCENTAGE).max(MAX_PERCENTAGE)
const ruleMap = z.record(z.string().max(200), pct).refine((m) => Object.keys(m).length <= 5000, "Demasiadas reglas")

export const columnKeySchema = z.enum([
  "sku",
  "barcode",
  "name",
  "description",
  "brand",
  "category",
  "subcategory",
  "line",
  "supplier",
  "price",
  "stock",
  "unit",
  "image_url",
  "status",
])

export const platformSchema = z.enum(["rappi", "pedidosya", "mercadolibre", "tienda_online", "otra", "custom"])

export const rulesSchema = z.object({
  general: pct.nullable(),
  categories: ruleMap,
  subcategories: ruleMap,
  products: ruleMap,
})

export const roundingSchema = z.object({
  method: z.enum(["none", "integer", "ceil10", "ceil50", "ceil100", "custom"]),
  value: z.number().finite().positive().max(1_000_000).nullable().optional(),
})

export const filtersSchema = z.object({
  includeInactive: z.boolean(),
  includeOutOfStock: z.boolean(),
  categories: z.array(z.string().max(200)).max(500),
  brands: z.array(z.string().max(200)).max(2000),
  suppliers: z.array(z.string().max(200)).max(2000),
  excludedProductIds: z.array(z.string().uuid()).max(20000),
})

export const exportRequestSchema = z.object({
  mode: z.enum(["own", "platform"]),
  platform: platformSchema.nullable(),
  profileId: z.string().uuid().nullable(),
  rules: rulesSchema,
  rounding: roundingSchema,
  filters: filtersSchema,
  format: z.enum(["xlsx", "csv"]),
  columns: z.array(columnKeySchema).max(20),
  columnHeaders: z.record(columnKeySchema, z.string().max(60)).default({}),
  fileName: z.string().max(80).optional(),
})

export type ExportRequest = z.infer<typeof exportRequestSchema>

export interface ExportProfileRow {
  id: string
  kiosko_id: string
  name: string
  platform: PlatformId
  is_active: boolean
  general_markup_percentage: number | string | null
  category_rules: Record<string, number> | null
  subcategory_rules: Record<string, number> | null
  product_rules: Record<string, number> | null
  rounding_method: RoundingConfig["method"]
  rounding_value: number | string | null
  file_format: "xlsx" | "csv"
  columns: ColumnKey[] | null
  column_headers: Partial<Record<ColumnKey, string>> | null
  filters: Partial<ExportFilters> | null
  created_at: string
  updated_at: string
}

const toNum = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v))

export function profileToConfig(p: ExportProfileRow) {
  const rules: PricingRules = {
    ...EMPTY_RULES,
    general: toNum(p.general_markup_percentage),
    categories: p.category_rules ?? {},
    subcategories: p.subcategory_rules ?? {},
    products: p.product_rules ?? {},
  }
  const rounding: RoundingConfig = { method: p.rounding_method ?? "none", value: toNum(p.rounding_value) }
  const filters: ExportFilters = { ...DEFAULT_FILTERS, ...(p.filters ?? {}) }
  return {
    rules,
    rounding,
    filters,
    format: p.file_format ?? "xlsx",
    columns: p.columns ?? [],
    columnHeaders: p.column_headers ?? {},
  }
}

export function configToProfileFields(cfg: {
  rules: PricingRules
  rounding: RoundingConfig
  filters: ExportFilters
  format: "xlsx" | "csv"
  columns: ColumnKey[]
  columnHeaders: Partial<Record<ColumnKey, string>>
}) {
  return {
    general_markup_percentage: cfg.rules.general,
    category_rules: cfg.rules.categories,
    subcategory_rules: cfg.rules.subcategories,
    product_rules: cfg.rules.products,
    rounding_method: cfg.rounding.method,
    rounding_value: cfg.rounding.method === "custom" ? (cfg.rounding.value ?? null) : null,
    file_format: cfg.format,
    columns: cfg.columns,
    column_headers: cfg.columnHeaders,
    // Los productos excluidos a mano son de una exportacion puntual, no de la configuracion.
    filters: { ...cfg.filters, excludedProductIds: [] },
  }
}
