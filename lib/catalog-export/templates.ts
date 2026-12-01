// Plantillas de exportacion por destino.
//
// IMPORTANTE: Rappi, PedidosYa y Mercado Libre no publican un formato abierto
// de importacion de catalogo: Rappi y PedidosYa entregan su planilla desde el
// portal de partners y Mercado Libre usa una planilla distinta por categoria.
// Por eso ninguna plantilla se presenta como "oficial": son puntos de partida
// con los campos habituales, y el dueño puede ajustar columnas y encabezados
// para que coincidan con la planilla que le da su plataforma.

import type { ColumnKey, ExportMode, PlatformId } from "./types"

export interface TemplateColumn {
  key: ColumnKey
  header: string
  required?: boolean
}

export interface ExportTemplate {
  id: PlatformId | "own"
  name: string
  description: string
  official: false
  /** Columnas en orden, con el encabezado sugerido. */
  columns: TemplateColumn[]
  /** Columnas tildadas por defecto (el resto se puede activar). */
  defaultColumns: ColumnKey[]
  requiresBarcode: boolean
  note: string
}

export const COLUMN_LABELS: Record<ColumnKey, string> = {
  sku: "SKU",
  barcode: "Código de barras",
  name: "Nombre del producto",
  description: "Descripción",
  brand: "Marca",
  category: "Categoría",
  subcategory: "Subcategoría",
  line: "Línea",
  supplier: "Proveedor",
  price: "Precio",
  stock: "Stock",
  unit: "Unidad de medida",
  image_url: "URL de imagen",
  status: "Estado",
}

/** Columnas que nunca van a un archivo para una plataforma (dato interno). */
export const INTERNAL_ONLY_COLUMNS: ColumnKey[] = ["supplier"]

const ALL_COMMERCIAL: ColumnKey[] = [
  "sku",
  "barcode",
  "name",
  "description",
  "brand",
  "category",
  "subcategory",
  "line",
  "price",
  "stock",
  "unit",
  "image_url",
  "status",
]

const cols = (headers: Partial<Record<ColumnKey, string>>, required: ColumnKey[], keys: ColumnKey[] = ALL_COMMERCIAL) =>
  keys.map((key) => ({ key, header: headers[key] ?? COLUMN_LABELS[key], required: required.includes(key) }))

export const TEMPLATES: Record<ExportTemplate["id"], ExportTemplate> = {
  own: {
    id: "own",
    name: "Uso propio",
    description: "Catálogo con los precios originales de Atlas One.",
    official: false,
    columns: cols({}, ["name", "price"], [...ALL_COMMERCIAL.slice(0, 8), "supplier", ...ALL_COMMERCIAL.slice(8)]),
    defaultColumns: ["sku", "barcode", "name", "brand", "category", "subcategory", "supplier", "price", "stock", "status"],
    requiresBarcode: false,
    note: "Incluye los precios tal cual están cargados en Atlas One.",
  },
  rappi: {
    id: "rappi",
    name: "Rappi",
    description: "Lista para cargar en el portal de partners de Rappi.",
    official: false,
    columns: cols({ barcode: "EAN", name: "Nombre", image_url: "Imagen" }, ["barcode", "name", "price"]),
    defaultColumns: ["sku", "barcode", "name", "description", "brand", "category", "price", "stock", "image_url"],
    requiresBarcode: true,
    note: "Plantilla orientativa, no es el formato oficial de Rappi. Compará los encabezados con la planilla que te da tu portal de partners.",
  },
  pedidosya: {
    id: "pedidosya",
    name: "PedidosYa",
    description: "Lista para cargar en el portal de partners de PedidosYa.",
    official: false,
    columns: cols({ barcode: "Código de barras (EAN)", name: "Nombre" }, ["barcode", "name", "price"]),
    defaultColumns: ["sku", "barcode", "name", "description", "brand", "category", "subcategory", "price", "stock"],
    requiresBarcode: true,
    note: "Plantilla orientativa, no es el formato oficial de PedidosYa. Compará los encabezados con la planilla que te da tu portal de partners.",
  },
  mercadolibre: {
    id: "mercadolibre",
    name: "Mercado Libre",
    description: "Base para publicar o actualizar precios en Mercado Libre.",
    official: false,
    columns: cols(
      { name: "Título", stock: "Stock disponible", barcode: "Código universal de producto" },
      ["name", "price", "stock"],
    ),
    defaultColumns: ["sku", "barcode", "name", "description", "brand", "price", "stock", "image_url"],
    requiresBarcode: false,
    note: "Mercado Libre usa una planilla distinta por categoría. Usá este archivo como base y copiá las columnas a la planilla que descargás desde tu cuenta.",
  },
  tienda_online: {
    id: "tienda_online",
    name: "Tienda online",
    description: "Para Tiendanube, Shopify, WooCommerce u otra tienda propia.",
    official: false,
    columns: cols({}, ["name", "price"]),
    defaultColumns: ["sku", "barcode", "name", "description", "brand", "category", "price", "stock", "image_url", "status"],
    requiresBarcode: false,
    note: "Plantilla genérica. Ajustá los encabezados al importador de tu tienda.",
  },
  otra: {
    id: "otra",
    name: "Otra plataforma",
    description: "Formato genérico con los campos más comunes.",
    official: false,
    columns: cols({}, ["name", "price"]),
    defaultColumns: ["sku", "barcode", "name", "brand", "category", "price", "stock"],
    requiresBarcode: false,
    note: "Plantilla genérica configurable.",
  },
  custom: {
    id: "custom",
    name: "Formato personalizado",
    description: "Elegís vos las columnas y cómo se llaman.",
    official: false,
    columns: cols({}, ["name", "price"]),
    defaultColumns: ["name", "price"],
    requiresBarcode: false,
    note: "Definí columnas y encabezados a mano.",
  },
}

export const PLATFORM_IDS: PlatformId[] = ["rappi", "pedidosya", "mercadolibre", "tienda_online", "otra", "custom"]

export function getTemplate(mode: ExportMode, platform: PlatformId | null | undefined): ExportTemplate {
  if (mode === "own") return TEMPLATES.own
  return TEMPLATES[platform ?? "otra"] ?? TEMPLATES.otra
}

export interface ColumnSelection {
  key: ColumnKey
  header: string
}

/**
 * Columnas finales del archivo: respeta el orden de la plantilla, fuerza las
 * obligatorias y descarta columnas internas cuando el destino es una plataforma.
 * Encabezados vacios o que delaten el ajuste de precio vuelven al sugerido.
 */
export function resolveColumns(
  template: ExportTemplate,
  mode: ExportMode,
  selected: ColumnKey[] | null | undefined,
  headerOverrides: Partial<Record<ColumnKey, string>> | null | undefined,
): ColumnSelection[] {
  const chosen = new Set(selected && selected.length ? selected : template.defaultColumns)
  return template.columns
    .filter((c) => c.required || chosen.has(c.key))
    .filter((c) => mode === "own" || !INTERNAL_ONLY_COLUMNS.includes(c.key))
    .map((c) => {
      const custom = headerOverrides?.[c.key]?.trim()
      const header = custom && !revealsPricing(custom) ? custom.slice(0, 60) : c.header
      return { key: c.key, header }
    })
}

const FORBIDDEN_HEADER_WORDS = ["aumento", "recargo", "comision", "comisión", "porcentaje", "markup", "margen", "%"]

/** Encabezados que delatarian la configuracion interna de precios. */
export function revealsPricing(header: string): boolean {
  const h = header.toLocaleLowerCase("es-AR")
  return FORBIDDEN_HEADER_WORDS.some((w) => h.includes(w))
}
