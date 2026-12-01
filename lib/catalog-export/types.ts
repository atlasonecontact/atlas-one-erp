// Tipos del modulo "Exportacion inteligente de catalogo".
//
// Regla de oro: nada de esto modifica la tabla products. El catalogo de Atlas
// es la fuente de verdad; las listas para marketplaces se calculan sobre una
// copia en memoria y solo terminan en el archivo exportado.

export type ExportMode = "own" | "platform"

export type PlatformId = "rappi" | "pedidosya" | "mercadolibre" | "tienda_online" | "otra" | "custom"

export type FileFormat = "xlsx" | "csv"

export type RoundingMethod = "none" | "integer" | "ceil10" | "ceil50" | "ceil100" | "custom"

export interface RoundingConfig {
  method: RoundingMethod
  /** Solo para "custom": redondea hacia arriba al siguiente multiplo de este valor. */
  value?: number | null
}

export interface PricingRules {
  /** Aumento general en %, null = sin aumento general. */
  general: number | null
  /** categoria -> % */
  categories: Record<string, number>
  /** clave subcategoryKey(categoria, subcategoria) -> % */
  subcategories: Record<string, number>
  /** product id -> % */
  products: Record<string, number>
}

export type AppliedRule = "product" | "subcategory" | "category" | "general" | "none"

/** Producto tal como lo lee el exportador desde la tabla products (solo lectura). */
export interface ExportProduct {
  id: string
  name: string
  sku: string | null
  barcode: string | null
  description: string | null
  brand: string | null
  category: string | null
  subcategory: string | null
  line: string | null
  supplier: string | null
  price: number
  stock: number
  unit: string | null
  image_url: string | null
  is_active: boolean
}

export interface ExportFilters {
  includeInactive: boolean
  includeOutOfStock: boolean
  /** vacio = todas */
  categories: string[]
  brands: string[]
  suppliers: string[]
  /** productos sacados a mano desde la vista previa */
  excludedProductIds: string[]
}

export type ColumnKey =
  | "sku"
  | "barcode"
  | "name"
  | "description"
  | "brand"
  | "category"
  | "subcategory"
  | "line"
  | "supplier"
  | "price"
  | "stock"
  | "unit"
  | "image_url"
  | "status"

export interface PricedProduct extends ExportProduct {
  originalPrice: number
  appliedPercentage: number
  appliedRule: AppliedRule
  finalPrice: number
}

export type ExportCellValue = string | number | null

/** Fila final del archivo: solo columnas comerciales, nunca porcentajes. */
export type ExportRow = Record<string, ExportCellValue>

export const DEFAULT_FILTERS: ExportFilters = {
  includeInactive: false,
  includeOutOfStock: true,
  categories: [],
  brands: [],
  suppliers: [],
  excludedProductIds: [],
}

export const EMPTY_RULES: PricingRules = {
  general: null,
  categories: {},
  subcategories: {},
  products: {},
}
