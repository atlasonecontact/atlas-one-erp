// Lee el listado de una tienda de ropa/calzado (Excel o CSV): una fila por
// variante (artículo + color + talle). No toca la pantalla ni la base, así se
// puede probar sólo. La importación de kioscos (csv-import-modal) es aparte.

export type ApparelField =
  | "parent_code"
  | "sku"
  | "name"
  | "subcategory"
  | "category"
  | "brand"
  | "model"
  | "gender"
  | "color"
  | "size"
  | "size_type"
  | "stock"
  | "price"
  | "cash_price"
  | "cost"
  | "manufacturer_code"
  | "catalog_code"
  | "season"
  | "source_status"
  | "import_notes"
  | "barcode"
  | "supplier"
  | "image"

export const FIELD_LABELS: Record<ApparelField, string> = {
  parent_code: "Código de artículo (agrupa talles)",
  sku: "SKU (identifica cada variante)",
  name: "Nombre",
  subcategory: "Subcategoría",
  category: "Categoría",
  brand: "Marca",
  model: "Modelo",
  gender: "Género",
  color: "Color",
  size: "Talle",
  size_type: "Tipo de talle",
  stock: "Stock",
  price: "Precio de lista",
  cash_price: "Precio contado",
  cost: "Costo",
  manufacturer_code: "Código de fabricante",
  catalog_code: "Código de catálogo",
  season: "Temporada",
  source_status: "Estado de origen",
  import_notes: "Observaciones",
  barcode: "Código de barras",
  supplier: "Proveedor",
  image: "Imagen",
}

// Columnas que agrega el script 246.
export const EXTRA_FIELDS = [
  "cash_price",
  "size_type",
  "manufacturer_code",
  "catalog_code",
  "season",
  "source_status",
  "import_notes",
] as const satisfies readonly ApparelField[]

// Encabezados aceptados, ya normalizados. Coincidencia EXACTA a propósito: con
// "contiene la palabra código", "Código fabricante" terminaba pisando al SKU.
const HEADERS: Record<ApparelField, string[]> = {
  parent_code: ["codigo producto", "codigo de producto", "codigo articulo", "codigo de articulo", "cod articulo", "codigo", "articulo codigo"],
  sku: ["sku", "sku variante", "codigo variante", "codigo de variante"],
  name: ["nombre articulo", "nombre", "nombre producto", "nombre del producto", "nombre del articulo", "articulo", "producto", "descripcion"],
  subcategory: ["tipo", "tipo de producto", "tipo de prenda", "subcategoria", "subrubro"],
  category: ["categoria", "rubro", "familia"],
  brand: ["marca"],
  model: ["modelo"],
  gender: ["genero", "sexo"],
  color: ["color"],
  size: ["talle", "talla", "numero", "size"],
  size_type: ["tipo de talle", "tipo talle"],
  stock: ["stock", "cantidad", "existencia", "existencias", "stock actual"],
  price: ["precio lista", "precio de lista", "precio", "precio venta", "precio de venta", "pvp"],
  cash_price: ["precio contado", "precio de contado", "contado", "precio efectivo", "precio en efectivo"],
  cost: [
    "costo", "costos", "costo unitario", "costos unitarios", "costo unit", "costo por unidad", "precio costo", "precio de costo", "costo con iva",
    "costo mercaderia", "costo de mercaderia", "costo de la mercaderia", "costo producto", "costo del producto", "costo compra", "costo de compra",
    "precio compra", "precio de compra",
  ],
  manufacturer_code: ["codigo fabricante", "codigo de fabricante", "codigo fabrica", "cod fabricante"],
  catalog_code: ["codigo catalogo", "codigo de catalogo", "cod catalogo"],
  season: ["temporada"],
  source_status: ["estado origen", "estado de origen"],
  import_notes: ["observaciones", "observacion", "notas"],
  barcode: ["codigo de barras", "codigo barras", "cod barras", "ean", "ean13", "ean 13", "barcode"],
  supplier: ["proveedor"],
  image: ["imagen", "foto", "imagen url", "url imagen", "url de imagen", "link imagen", "foto url", "image", "image url"],
}

export function normalizeText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

const HEADER_LOOKUP = new Map<string, ApparelField>(
  (Object.entries(HEADERS) as [ApparelField, string[]][]).flatMap(([field, names]) =>
    names.map((n) => [n, field] as [string, ApparelField]),
  ),
)

export interface ColumnMatch {
  index: number
  header: string
  field: ApparelField | null
}

export interface ApparelRow {
  rowNumber: number
  sku: string
  name: string
  parent_code: string | null
  category: string
  subcategory: string | null
  brand: string | null
  model: string | null
  gender: string | null
  color: string | null
  size: string | null
  size_type: string | null
  stock: number
  /** null = el archivo no trae precio: se carga desactivado, nunca con un precio inventado. */
  price: number | null
  cash_price: number | null
  cost: number | null
  manufacturer_code: string | null
  catalog_code: string | null
  season: string | null
  source_status: string | null
  import_notes: string | null
  barcode: string | null
  supplier: string | null
  /** Sólo links https. */
  image_url: string | null
  /** Nombre de archivo de la foto, si la columna no trae un link. */
  image_file: string | null
}

export interface ParseResult {
  columns: ColumnMatch[]
  rows: ApparelRow[]
  errors: string[]
  summary: {
    articles: number
    variants: number
    units: number
    withoutPrice: number
    negativeStock: number
    withoutSize: number
    withNotes: number
    withImage: number
  }
}

const text = (v: unknown): string | null => {
  const s = String(v ?? "").trim()
  return s === "" ? null : s
}

/** Acepta números de Excel y textos argentinos: "$ 69.000", "61.410,50". null si está vacío o no es un número. */
export function parseAmount(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  let s = String(v ?? "").replace(/[$\s]/g, "")
  if (!s) return null
  if (s.includes(",") && s.includes(".")) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "")
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "")
  } else if (/^-?\d{1,3}(,\d{3})+$/.test(s)) {
    s = s.replace(/,/g, "")
  } else {
    s = s.replace(",", ".")
  }
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null
}

export function matchColumns(headerRow: unknown[]): ColumnMatch[] {
  const used = new Set<ApparelField>()
  return headerRow
    .map((h, index) => {
      const header = String(h ?? "").trim()
      const found = HEADER_LOOKUP.get(normalizeText(header)) ?? null
      // Si dos columnas dicen lo mismo gana la primera; la otra se informa como no usada.
      const field = found && !used.has(found) ? found : null
      if (field) used.add(field)
      return { index, header, field }
    })
    .filter((c) => c.header !== "")
}

/** Fila de encabezados: la que más columnas reconoce entre las primeras 15. -1 si no hay ninguna útil. */
export function findHeaderRow(rows: unknown[][]): number {
  let best = -1
  let bestScore = 2
  rows.slice(0, 15).forEach((row, i) => {
    const fields = matchColumns(row || []).filter((c) => c.field)
    const hasKey = fields.some((c) => c.field === "name" || c.field === "sku")
    if (hasKey && fields.length > bestScore) {
      best = i
      bestScore = fields.length
    }
  })
  return best
}

/** Hoja a importar: con encabezados reconocibles y la de más filas (así "REVISAR" o "LEEME" no se eligen). */
export function pickSheet(sheets: { name: string; rows: unknown[][] }[]): string | null {
  const usable = sheets.filter((s) => findHeaderRow(s.rows) >= 0)
  usable.sort((a, b) => b.rows.length - a.rows.length)
  return usable[0]?.name ?? null
}

const slug = (v: string | null) => normalizeText(v).replace(/ /g, "").toUpperCase()

export function parseApparelRows(sheet: unknown[][]): ParseResult {
  const headerIndex = findHeaderRow(sheet)
  const empty = {
    articles: 0,
    variants: 0,
    units: 0,
    withoutPrice: 0,
    negativeStock: 0,
    withoutSize: 0,
    withNotes: 0,
    withImage: 0,
  }
  if (headerIndex < 0) {
    return {
      columns: [],
      rows: [],
      errors: ['No encontré los encabezados. Tiene que haber una columna "Nombre artículo" o "SKU variante".'],
      summary: empty,
    }
  }

  const columns = matchColumns(sheet[headerIndex])
  const at = new Map(columns.filter((c) => c.field).map((c) => [c.field as ApparelField, c.index]))
  const errors: string[] = []
  const rows: ApparelRow[] = []
  const seen = new Map<string, number>()

  sheet.slice(headerIndex + 1).forEach((raw, i) => {
    const rowNumber = headerIndex + i + 2
    if (!raw || raw.every((v) => text(v) === null)) return
    const get = (f: ApparelField) => (at.has(f) ? raw[at.get(f)!] : undefined)

    const color = text(get("color"))
    const size = text(get("size"))
    const parent = text(get("parent_code"))
    const name = text(get("name"))
    if (!name) {
      errors.push(`Fila ${rowNumber}: falta el nombre, no se carga`)
      return
    }
    const sku = text(get("sku")) ?? [parent ?? slug(name), slug(color), slug(size)].filter(Boolean).join("-")
    if (seen.has(sku)) {
      errors.push(`Fila ${rowNumber}: el SKU ${sku} ya está en la fila ${seen.get(sku)}, no se carga`)
      return
    }

    const amount = (f: ApparelField): number | null => {
      const value = get(f)
      const n = parseAmount(value)
      if (n === null && text(value) !== null) {
        errors.push(`Fila ${rowNumber}: "${text(value)}" no es un número válido en ${FIELD_LABELS[f]}`)
      }
      return n
    }
    const positive = (n: number | null) => (n !== null && n > 0 ? n : null)

    const image = text(get("image"))
    const isUrl = !!image && /^https:\/\//i.test(image)
    if (image && /^http:\/\//i.test(image)) {
      errors.push(`Fila ${rowNumber}: el link de la imagen tiene que empezar con https://`)
    }

    seen.set(sku, rowNumber)
    rows.push({
      rowNumber,
      sku,
      name,
      parent_code: parent,
      category: text(get("category")) ?? "Sin categoría",
      subcategory: text(get("subcategory")),
      brand: text(get("brand")),
      model: text(get("model")),
      gender: text(get("gender")),
      color,
      size,
      size_type: text(get("size_type")),
      stock: Math.trunc(amount("stock") ?? 0),
      price: positive(amount("price")),
      cash_price: positive(amount("cash_price")),
      cost: positive(amount("cost")),
      manufacturer_code: text(get("manufacturer_code")),
      catalog_code: text(get("catalog_code")),
      season: text(get("season")),
      source_status: text(get("source_status")),
      import_notes: text(get("import_notes")),
      barcode: text(get("barcode")),
      supplier: text(get("supplier")),
      image_url: isUrl ? image : null,
      image_file: image && !/^https?:\/\//i.test(image) ? image : null,
    })
  })

  return {
    columns,
    rows,
    errors,
    summary: {
      articles: new Set(rows.map((r) => r.parent_code ?? r.name)).size,
      variants: rows.length,
      units: rows.reduce((a, r) => a + r.stock, 0),
      withoutPrice: rows.filter((r) => r.price === null).length,
      negativeStock: rows.filter((r) => r.stock < 0).length,
      withoutSize: rows.filter((r) => !r.size).length,
      withNotes: rows.filter((r) => r.import_notes).length,
      withImage: rows.filter((r) => r.image_url || r.image_file).length,
    },
  }
}

/**
 * Fila del listado -> fila de `products`. Sólo incluye las columnas que el archivo
 * trae: al volver a importar un listado parcial no se borra lo ya cargado.
 */
export function toProductPayload(
  row: ApparelRow,
  opts: { fields: Set<ApparelField>; withExtras: boolean; isNew: boolean; updateStock: boolean },
): Record<string, unknown> {
  const { fields, withExtras, isNew, updateStock } = opts
  const out: Record<string, unknown> = { sku: row.sku, name: row.name }
  const direct = ["parent_code", "category", "subcategory", "brand", "model", "gender", "color", "size", "barcode", "supplier"] as const
  for (const f of direct) if (isNew || fields.has(f)) out[f] = row[f]
  if (withExtras) for (const f of EXTRA_FIELDS) if (isNew || fields.has(f)) out[f] = row[f]
  if (row.image_url) out.image_url = row.image_url
  if (row.cost !== null) out.cost = row.cost
  if (row.price !== null) out.price = row.price

  if (isNew) {
    out.price = row.price ?? 0
    out.cost = row.cost ?? 0
    out.stock_quantity = row.stock
    // En ropa hay pocas unidades por talle: avisar recién en la última.
    out.min_stock_level = 1
    // Sin precio no se puede vender: queda desactivado hasta que se lo carguen.
    out.is_active = row.price !== null
  } else if (updateStock && fields.has("stock")) {
    out.stock_quantity = row.stock
  }
  return out
}

// ---------- Fotos ----------

const fileKey = (name: string) => normalizeText(name.replace(/^.*[\\/]/, "").replace(/\.(jpe?g|png|webp|gif|avif)$/i, "")).replace(/ /g, "")

/** Nombre sugerido: una foto por artículo+color, que comparten todos sus talles. */
export function suggestedPhotoName(p: { parent_code?: string | null; sku?: string | null; color?: string | null }): string {
  const color = normalizeText(p.color).replace(/ /g, "-").toUpperCase()
  return `${[p.parent_code || p.sku || "", color].filter(Boolean).join("-")}.jpg`
}

export interface PhotoTarget {
  id: string
  sku?: string | null
  parent_code?: string | null
  color?: string | null
  image_file?: string | null
}

/**
 * A qué productos corresponde cada foto, por nombre de archivo. De más a menos
 * específico: columna Imagen > SKU > código+color > código solo. La más específica gana.
 */
export function matchPhotos(files: string[], products: PhotoTarget[]): { matches: Map<string, string[]>; unmatched: string[] } {
  const byKey = new Map<string, string>()
  for (const f of files) if (!byKey.has(fileKey(f))) byKey.set(fileKey(f), f)
  const matches = new Map<string, string[]>()
  for (const p of products) {
    const keys = [p.image_file, p.sku, p.parent_code && suggestedPhotoName(p), p.parent_code].filter(Boolean) as string[]
    const file = keys.map((k) => byKey.get(fileKey(k))).find(Boolean)
    if (file) matches.set(file, [...(matches.get(file) ?? []), p.id])
  }
  return { matches, unmatched: files.filter((f) => !matches.has(f)) }
}
