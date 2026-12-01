// Generacion de archivos. Una sola hoja, solo valores finales (nunca formulas),
// sin comentarios ni metadatos: el archivo para una plataforma no debe dejar
// rastro de los porcentajes aplicados.

import * as XLSX from "xlsx"
import type { ColumnSelection } from "./templates"
import type { ExportCellValue, ExportRow, PricedProduct } from "./types"

function cellValue(p: PricedProduct, key: ColumnSelection["key"]): ExportCellValue {
  switch (key) {
    case "price":
      return p.finalPrice
    case "stock":
      return Number.isFinite(p.stock) ? p.stock : 0
    case "status":
      return p.is_active ? "Activo" : "Inactivo"
    case "name":
      return p.name
    default: {
      const v = (p as unknown as Record<string, unknown>)[key]
      return v === null || v === undefined || v === "" ? null : (v as ExportCellValue)
    }
  }
}

/** Filas comerciales del archivo (lo unico que se guarda para re-descargar). */
export function buildExportRows(products: PricedProduct[], columns: ColumnSelection[]): ExportRow[] {
  return products.map((p) => {
    const row: ExportRow = {}
    for (const c of columns) row[c.header] = cellValue(p, c.key)
    return row
  })
}

function toSheet(rows: ExportRow[], headers: string[]) {
  const aoa: ExportCellValue[][] = [headers, ...rows.map((r) => headers.map((h) => r[h] ?? null))]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws["!cols"] = headers.map((h) => ({ wch: Math.min(Math.max(h.length + 2, 12), 45) }))
  return ws
}

export function generateExcelExport(rows: ExportRow[], headers: string[], sheetName = "Productos"): Buffer {
  const wb = XLSX.utils.book_new()
  // Propiedades del documento vacias: sin autor, titulo ni comentarios.
  wb.Props = {}
  XLSX.utils.book_append_sheet(wb, toSheet(rows, headers), sheetName.slice(0, 31))
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer
}

export function generateCSVExport(rows: ExportRow[], headers: string[]): string {
  const escape = (v: ExportCellValue) => {
    if (v === null || v === undefined) return ""
    const s = typeof v === "number" ? String(v) : v
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [headers.map(escape).join(","), ...rows.map((r) => headers.map((h) => escape(r[h] ?? null)).join(","))]
  // BOM para que Excel abra bien las tildes.
  return "﻿" + lines.join("\r\n")
}

export function slugifyFileName(name: string) {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60) || "catalogo"
  )
}
