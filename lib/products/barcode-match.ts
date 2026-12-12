/**
 * Comparación de códigos de barras tolerante a las diferencias que meten los lectores:
 * espacios al principio/final, y ceros a la izquierda (un mismo producto puede leerse
 * como UPC-A de 12 dígitos o EAN-13 de 13 con un 0 adelante, según el lector o la cámara).
 */
export function normalizeBarcode(code: unknown): string {
  if (code === null || code === undefined) return ""
  const s = String(code).trim()
  // Solo a los códigos 100% numéricos se les sacan los ceros de adelante.
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, "") : s.toLowerCase()
}

export function barcodesMatch(a: unknown, b: unknown): boolean {
  const na = normalizeBarcode(a)
  return na !== "" && na === normalizeBarcode(b)
}

/** Busca por código de barras, id o SKU. Primero coincidencia exacta, después normalizada. */
export function findByCode<T extends { id: string; barcode?: string | null; sku?: string | null }>(
  products: T[],
  code: string,
): T | undefined {
  const raw = code.trim()
  return (
    products.find((p) => p.barcode === raw || p.id === raw || p.sku === raw) ||
    products.find((p) => barcodesMatch(p.barcode, raw) || barcodesMatch(p.sku, raw))
  )
}
