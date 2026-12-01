import { type NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { resolveExportAccess } from "@/lib/catalog-export/access"
import { fileResponse } from "@/lib/catalog-export/respond"
import type { ExportRow, FileFormat } from "@/lib/catalog-export/types"

/** Vuelve a descargar una exportacion anterior, identica a la original. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const supabase = await createServerClient()
    const access = await resolveExportAccess(supabase)
    if (!access) return NextResponse.json({ error: "No autorizado" }, { status: 401 })
    if (!access.canExport) return NextResponse.json({ error: "Sin permiso" }, { status: 403 })

    const { data, error } = await supabase
      .from("catalog_export_history")
      .select("file_name, file_format, headers, rows")
      .eq("id", id)
      .eq("kiosko_id", access.kioskoId)
      .maybeSingle()
    if (error || !data) return NextResponse.json({ error: "Exportación no encontrada" }, { status: 404 })

    return fileResponse(
      (data.rows ?? []) as ExportRow[],
      (data.headers ?? []) as string[],
      data.file_format as FileFormat,
      data.file_name,
    )
  } catch (error) {
    console.error("[catalog-export] Error al re-descargar:", error)
    return NextResponse.json({ error: "Error interno" }, { status: 500 })
  }
}
