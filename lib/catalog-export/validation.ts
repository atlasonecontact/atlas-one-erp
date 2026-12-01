// Validaciones previas a exportar. Separa lo que se EXCLUYE (no puede ir al
// archivo) de lo que solo se ADVIERTE (el dueño decide).

import type { ExportTemplate } from "./templates"
import type { ColumnSelection } from "./templates"
import type { PricedProduct } from "./types"

export type ExclusionReason = "invalid_price" | "invalid_final_price"
export type WarningType = "missing_barcode" | "duplicate_barcode" | "duplicate_sku" | "missing_category" | "missing_required"

export interface ExportIssue<T extends string> {
  productId: string
  productName: string
  type: T
  detail?: string
}

export interface ExportValidation {
  valid: PricedProduct[]
  excluded: ExportIssue<ExclusionReason>[]
  warnings: ExportIssue<WarningType>[]
}

export const EXCLUSION_LABELS: Record<ExclusionReason, string> = {
  invalid_price: "Sin precio válido (cero, negativo o vacío)",
  invalid_final_price: "El precio final no es un número válido",
}

export const WARNING_LABELS: Record<WarningType, string> = {
  missing_barcode: "Sin código de barras (la plataforma lo pide)",
  duplicate_barcode: "Código de barras repetido",
  duplicate_sku: "SKU repetido",
  missing_category: "Sin categoría",
  missing_required: "Falta un campo obligatorio",
}

const isBlank = (v: unknown) => v === null || v === undefined || String(v).trim() === ""

export function validateExportTemplate(
  rows: PricedProduct[],
  template: ExportTemplate,
  columns: ColumnSelection[],
): ExportValidation {
  const excluded: ExportIssue<ExclusionReason>[] = []
  const warnings: ExportIssue<WarningType>[] = []
  const valid: PricedProduct[] = []

  for (const p of rows) {
    if (!Number.isFinite(p.originalPrice) || p.originalPrice <= 0) {
      excluded.push({ productId: p.id, productName: p.name, type: "invalid_price" })
      continue
    }
    if (!Number.isFinite(p.finalPrice) || p.finalPrice <= 0) {
      excluded.push({ productId: p.id, productName: p.name, type: "invalid_final_price" })
      continue
    }
    valid.push(p)
  }

  const exportedKeys = new Set(columns.map((c) => c.key))
  const requiredKeys = template.columns.filter((c) => c.required).map((c) => c.key)
  const barcodeCount = new Map<string, number>()
  const skuCount = new Map<string, number>()
  for (const p of valid) {
    if (p.barcode?.trim()) barcodeCount.set(p.barcode.trim(), (barcodeCount.get(p.barcode.trim()) ?? 0) + 1)
    if (p.sku?.trim()) skuCount.set(p.sku.trim(), (skuCount.get(p.sku.trim()) ?? 0) + 1)
  }

  for (const p of valid) {
    const issue = (type: WarningType, detail?: string) =>
      warnings.push({ productId: p.id, productName: p.name, type, detail })

    if (template.requiresBarcode && isBlank(p.barcode)) issue("missing_barcode")
    if (p.barcode?.trim() && (barcodeCount.get(p.barcode.trim()) ?? 0) > 1) issue("duplicate_barcode", p.barcode.trim())
    if (exportedKeys.has("sku") && p.sku?.trim() && (skuCount.get(p.sku.trim()) ?? 0) > 1)
      issue("duplicate_sku", p.sku.trim())
    if (isBlank(p.category) || p.category === "Sin categoría") issue("missing_category")
    for (const key of requiredKeys) {
      if (key === "barcode" || key === "price") continue // ya cubiertos arriba
      const value = key === "name" ? p.name : (p as unknown as Record<string, unknown>)[key]
      if (isBlank(value)) issue("missing_required", key)
    }
  }

  return { valid, excluded, warnings }
}
