"use client"

import { useCallback, useEffect, useState } from "react"
import { Download, FileSpreadsheet, History, Loader2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { createClient } from "@/lib/supabase/client"
import { useToast } from "@/components/ui/toast-provider"
import { RULE_LABELS, ROUNDING_LABELS } from "@/lib/catalog-export/pricing"
import { TEMPLATES } from "@/lib/catalog-export/templates"
import type { PricingRules, RoundingConfig } from "@/lib/catalog-export/types"
import { downloadFromResponse } from "./download"

interface HistoryRow {
  id: string
  file_name: string
  mode: "own" | "platform"
  platform: keyof typeof TEMPLATES | null
  file_format: "xlsx" | "csv"
  products_count: number
  excluded_count: number
  exported_by_name: string | null
  status: string
  created_at: string
  configuration_snapshot: {
    profileName?: string | null
    rules?: PricingRules
    rounding?: RoundingConfig
  } | null
}

function describeConfig(row: HistoryRow) {
  if (row.mode === "own") return "Precios originales"
  const s = row.configuration_snapshot
  const r = s?.rules
  const parts: string[] = []
  if (s?.profileName) parts.push(`"${s.profileName}"`)
  if (r?.general !== null && r?.general !== undefined) parts.push(`${RULE_LABELS.general} ${r.general}%`)
  const nCat = Object.keys(r?.categories ?? {}).length
  const nSub = Object.keys(r?.subcategories ?? {}).length
  const nProd = Object.keys(r?.products ?? {}).length
  if (nCat) parts.push(`${nCat} categoría(s)`)
  if (nSub) parts.push(`${nSub} subcategoría(s)`)
  if (nProd) parts.push(`${nProd} producto(s)`)
  if (s?.rounding && s.rounding.method !== "none") parts.push(ROUNDING_LABELS[s.rounding.method])
  return parts.join(" · ") || "Sin reglas"
}

export function ExportHistory({ kioskoId, refreshKey }: { kioskoId: string; refreshKey: number }) {
  const [rows, setRows] = useState<HistoryRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)
  const toast = useToast()

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const supabase = createClient()
    // Sin la columna rows (pesada): solo se lee al re-descargar, del lado del servidor.
    const { data, error } = await supabase
      .from("catalog_export_history")
      .select("id, file_name, mode, platform, file_format, products_count, excluded_count, exported_by_name, status, created_at, configuration_snapshot")
      .eq("kiosko_id", kioskoId)
      .order("created_at", { ascending: false })
      .limit(100)
    if (error) setError(error.message)
    setRows((data as HistoryRow[]) ?? [])
    setLoading(false)
  }, [kioskoId])

  useEffect(() => {
    load()
  }, [load, refreshKey])

  const redownload = async (row: HistoryRow) => {
    setDownloading(row.id)
    try {
      const res = await fetch(`/api/catalog-export/history/${row.id}/download`)
      await downloadFromResponse(res, row.file_name)
    } catch (e) {
      toast.error("No se pudo descargar", e instanceof Error ? e.message : undefined)
    } finally {
      setDownloading(null)
    }
  }

  if (loading) {
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 rounded-xl bg-muted/50 animate-pulse" />
        ))}
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-4 text-sm space-y-2">
        <p className="text-foreground">No se pudo cargar el historial.</p>
        <p className="text-xs text-muted-foreground">
          {/does not exist|relation/i.test(error) ? "Falta correr el script 242_catalog_export.sql en Supabase." : error}
        </p>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="w-4 h-4 mr-1" /> Reintentar
        </Button>
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-primary/10 bg-card p-10 flex flex-col items-center text-center gap-2">
        <History className="w-10 h-10 text-muted-foreground opacity-50" />
        <p className="text-foreground font-medium">Todavía no exportaste ningún catálogo</p>
        <p className="text-sm text-muted-foreground">Cada exportación queda guardada acá para volver a descargarla igual.</p>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.id} className="rounded-xl border border-primary/10 bg-card p-3 flex flex-col sm:flex-row sm:items-center gap-3">
          <FileSpreadsheet className="hidden sm:block w-8 h-8 text-primary/70 shrink-0" />
          <div className="flex-1 min-w-0 space-y-0.5">
            <p className="text-sm font-medium text-foreground truncate">{row.file_name}</p>
            <p className="text-xs text-muted-foreground">
              {row.mode === "own" ? "Uso propio" : (TEMPLATES[row.platform ?? "otra"]?.name ?? row.platform)} ·{" "}
              {new Date(row.created_at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })} ·{" "}
              {row.products_count} productos · {row.file_format.toUpperCase()}
              {row.exported_by_name ? ` · ${row.exported_by_name}` : ""}
            </p>
            <p className="text-xs text-muted-foreground truncate">Configuración: {describeConfig(row)}</p>
          </div>
          <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 self-start sm:self-center">
            {row.status === "completed" ? "Completada" : row.status}
          </span>
          <Button variant="outline" size="sm" onClick={() => redownload(row)} disabled={downloading === row.id}>
            {downloading === row.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            <span className="ml-1">Descargar</span>
          </Button>
        </div>
      ))}
    </div>
  )
}
