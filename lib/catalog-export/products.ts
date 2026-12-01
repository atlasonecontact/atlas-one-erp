// Lectura del catalogo (solo lectura) y armado de la exportacion completa.
// Lo usa el servidor para generar el archivo y el navegador para la vista previa.

import type { SupabaseClient } from "@supabase/supabase-js"
import { getExportableProducts, priceProducts } from "./pricing"
import { getTemplate, resolveColumns } from "./templates"
import type { ExportFilters, ExportMode, ExportProduct, PlatformId, PricingRules, RoundingConfig, ColumnKey } from "./types"
import { validateExportTemplate } from "./validation"

const PRODUCT_COLUMNS =
  "id, name, sku, barcode, description, brand, category, subcategory, variant, supplier, price, stock_quantity, unit, image_url, is_active"

export function mapProductRow(p: Record<string, any>): ExportProduct {
  const blank = (v: unknown) => (v === null || v === undefined || String(v).trim() === "" ? null : String(v).trim())
  return {
    id: p.id,
    name: String(p.name ?? "").trim(),
    sku: blank(p.sku),
    barcode: blank(p.barcode),
    description: blank(p.description),
    brand: blank(p.brand),
    category: blank(p.category),
    subcategory: blank(p.subcategory),
    line: blank(p.variant),
    supplier: blank(p.supplier),
    price: p.price === null || p.price === undefined || p.price === "" ? Number.NaN : Number(p.price),
    stock: Number(p.stock_quantity ?? 0) || 0,
    unit: blank(p.unit),
    image_url: blank(p.image_url),
    is_active: p.is_active ?? true,
  }
}

/** Todo el catalogo del kiosko, paginado (Supabase corta en 1000 filas). */
export async function loadCatalog(supabase: SupabaseClient, kioskoId: string): Promise<ExportProduct[]> {
  const pageSize = 1000
  const out: ExportProduct[] = []
  for (let from = 0; ; from += pageSize) {
    let { data, error } = await supabase
      .from("products")
      .select(PRODUCT_COLUMNS)
      .eq("kiosko_id", kioskoId)
      .order("name")
      .range(from, from + pageSize - 1)
    if (error && /column .* does not exist/i.test(error.message)) {
      // Base vieja sin alguna columna opcional: caemos a select("*").
      ;({ data, error } = await supabase
        .from("products")
        .select("*")
        .eq("kiosko_id", kioskoId)
        .order("name")
        .range(from, from + pageSize - 1))
    }
    if (error) throw new Error(error.message)
    const rows = data ?? []
    out.push(...rows.map(mapProductRow))
    if (rows.length < pageSize) break
  }
  return out
}

export interface BuildExportInput {
  mode: ExportMode
  platform: PlatformId | null
  rules: PricingRules
  rounding: RoundingConfig
  filters: ExportFilters
  columns: ColumnKey[]
  columnHeaders: Partial<Record<ColumnKey, string>>
}

export function buildExport(catalog: ExportProduct[], input: BuildExportInput) {
  const template = getTemplate(input.mode, input.platform)
  const columns = resolveColumns(template, input.mode, input.columns, input.columnHeaders)
  const selected = getExportableProducts(catalog, input.filters)
  const priced = priceProducts(selected, input.mode, input.rules, input.rounding)
  const validation = validateExportTemplate(priced, template, columns)
  return { template, columns, priced, validation }
}
