import { type NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { resolveExportAccess } from "@/lib/catalog-export/access"
import { exportRequestSchema, profileToConfig, type ExportProfileRow } from "@/lib/catalog-export/config"
import { buildExportRows, slugifyFileName } from "@/lib/catalog-export/file"
import { buildExport, loadCatalog } from "@/lib/catalog-export/products"
import { fileResponse } from "@/lib/catalog-export/respond"
import { TEMPLATES } from "@/lib/catalog-export/templates"
import { EMPTY_RULES } from "@/lib/catalog-export/types"

/**
 * Genera el archivo de exportacion. Todo el calculo pasa aca: el navegador
 * solo manda la configuracion (reglas, filtros, columnas); los precios salen
 * de la tabla products y nunca se escriben de vuelta.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient()
    const access = await resolveExportAccess(supabase)
    if (!access) return NextResponse.json({ error: "No autorizado" }, { status: 401 })
    if (!access.canExport) {
      return NextResponse.json({ error: "No tenés permiso para exportar el catálogo" }, { status: 403 })
    }

    const parsed = exportRequestSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: "Configuración inválida", details: parsed.error.flatten() }, { status: 400 })
    }
    const req = parsed.data
    if (req.mode === "platform" && !req.platform) {
      return NextResponse.json({ error: "Elegí una plataforma" }, { status: 400 })
    }

    let profile: ExportProfileRow | null = null
    if (req.profileId) {
      const { data } = await supabase
        .from("catalog_export_profiles")
        .select("*")
        .eq("id", req.profileId)
        .eq("kiosko_id", access.kioskoId)
        .maybeSingle()
      profile = (data as ExportProfileRow | null) ?? null
      if (!profile) return NextResponse.json({ error: "La configuración ya no existe" }, { status: 404 })
    }

    // Quien no puede gestionar precios solo exporta con una configuracion guardada:
    // las reglas salen de la base, no del navegador.
    let rules = req.rules
    let rounding = req.rounding
    if (req.mode === "own") {
      rules = EMPTY_RULES
      rounding = { method: "none" }
    } else if (!access.canManagePricing) {
      if (!profile) {
        return NextResponse.json(
          { error: "Elegí una configuración guardada: no tenés permiso para definir porcentajes" },
          { status: 403 },
        )
      }
      const cfg = profileToConfig(profile)
      rules = cfg.rules
      rounding = cfg.rounding
    }

    const catalog = await loadCatalog(supabase, access.kioskoId)
    const { columns, validation } = buildExport(catalog, {
      mode: req.mode,
      platform: req.mode === "own" ? null : req.platform,
      rules,
      rounding,
      filters: req.filters,
      columns: req.columns,
      columnHeaders: req.columnHeaders,
    })

    if (validation.valid.length === 0) {
      return NextResponse.json({ error: "No hay productos válidos para exportar con esta selección" }, { status: 422 })
    }

    const headers = columns.map((c) => c.header)
    const rows = buildExportRows(validation.valid, columns)
    const destination = req.mode === "own" ? "uso_propio" : TEMPLATES[req.platform!].name
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-")
    const fileName = `${slugifyFileName(req.fileName || `catalogo_${destination}`)}_${stamp}.${req.format}`

    // Historial interno: aca SI se guarda la configuracion (para reconstruir
    // como se genero), pero jamas viaja dentro del archivo.
    const { data: history, error: historyError } = await supabase
      .from("catalog_export_history")
      .insert({
        kiosko_id: access.kioskoId,
        profile_id: profile?.id ?? null,
        mode: req.mode,
        platform: req.mode === "own" ? null : req.platform,
        file_name: fileName,
        file_format: req.format,
        products_count: rows.length,
        excluded_count: validation.excluded.length,
        warnings_count: validation.warnings.length,
        exported_by: access.userId,
        exported_by_name: access.userName,
        configuration_snapshot: {
          profileName: profile?.name ?? null,
          rules,
          rounding,
          filters: req.filters,
          columns: columns.map((c) => c.key),
          columnHeaders: req.columnHeaders,
        },
        headers,
        rows,
      })
      .select("id")
      .single()

    if (historyError) console.error("[catalog-export] No se pudo guardar el historial:", historyError.message)

    return fileResponse(rows, headers, req.format, fileName, {
      "X-Export-History-Id": history?.id ?? "",
      "X-Export-Products": String(rows.length),
      "X-Export-Excluded": String(validation.excluded.length),
      "X-Export-History-Saved": historyError ? "0" : "1",
      "Access-Control-Expose-Headers": "Content-Disposition, X-Export-History-Id, X-Export-Products, X-Export-Excluded, X-Export-History-Saved",
    })
  } catch (error) {
    console.error("[catalog-export] Error:", error)
    return NextResponse.json({ error: "Error interno al generar la exportación" }, { status: 500 })
  }
}
