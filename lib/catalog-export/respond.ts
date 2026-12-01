import { NextResponse } from "next/server"
import { generateCSVExport, generateExcelExport } from "./file"
import type { ExportRow, FileFormat } from "./types"

export function fileResponse(
  rows: ExportRow[],
  headers: string[],
  format: FileFormat,
  fileName: string,
  extraHeaders: Record<string, string> = {},
) {
  const encoded = encodeURIComponent(fileName)
  const disposition = `attachment; filename="${fileName}"; filename*=UTF-8''${encoded}`
  if (format === "csv") {
    return new NextResponse(generateCSVExport(rows, headers), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": disposition, ...extraHeaders },
    })
  }
  const buffer = generateExcelExport(rows, headers)
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": disposition,
      ...extraHeaders,
    },
  })
}
