"use client"

import { useEffect, useState } from "react"
import { Moon, X } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { useToast } from "@/components/ui/toast-provider"

export interface SurchargeConfig {
  enabled: boolean
  percentage: number
  start_time: string // "HH:MM"
  end_time: string // "HH:MM"
  // Productos a los que NO se les aplica el recargo (ids de products). Opcional/vacío = se aplica a todos.
  excluded_product_ids?: string[]
}

export interface SurchargeProductOption {
  id: string
  name: string
  category?: string
}

export const DEFAULT_SURCHARGE: SurchargeConfig = {
  enabled: false,
  percentage: 10,
  start_time: "22:00",
  end_time: "04:00",
}

// ¿La hora actual (en minutos desde 00:00) cae dentro de la franja? Soporta que
// la franja cruce la medianoche (ej: 22:00 a 04:00).
export function isSurchargeActiveNow(config: SurchargeConfig | null, now: Date = new Date()): boolean {
  if (!config?.enabled) return false
  const toMinutes = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number)
    return (h || 0) * 60 + (m || 0)
  }
  const start = toMinutes(config.start_time)
  const end = toMinutes(config.end_time)
  const current = now.getHours() * 60 + now.getMinutes()
  if (start === end) return false
  if (start < end) return current >= start && current < end
  // Cruza la medianoche.
  return current >= start || current < end
}

interface SurchargeModalProps {
  open: boolean
  onClose: () => void
  kioskoId: string
  config: SurchargeConfig | null
  onSaved: (config: SurchargeConfig) => void
  // Catálogo para elegir qué productos quedan fuera del recargo.
  products?: SurchargeProductOption[]
}

export function SurchargeModal({ open, onClose, kioskoId, config, onSaved, products = [] }: SurchargeModalProps) {
  const [excludedIds, setExcludedIds] = useState<string[]>([])
  const [excludeSearch, setExcludeSearch] = useState("")
  const [enabled, setEnabled] = useState(false)
  const [percentage, setPercentage] = useState(10)
  const [startTime, setStartTime] = useState("22:00")
  const [endTime, setEndTime] = useState("04:00")
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const supabase = createClient()
  const toast = useToast()

  useEffect(() => {
    if (!open) return
    setSaveError(null)
    const c = config || DEFAULT_SURCHARGE
    setEnabled(c.enabled)
    setPercentage(c.percentage)
    setStartTime(c.start_time)
    setEndTime(c.end_time)
    setExcludedIds(c.excluded_product_ids || [])
    setExcludeSearch("")
  }, [open, config])

  const toggleExcluded = (id: string) =>
    setExcludedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const excludedProducts = products.filter((p) => excludedIds.includes(p.id))
  const searchTerm = excludeSearch.trim().toLowerCase()
  const searchResults = searchTerm
    ? products
        .filter((p) => !excludedIds.includes(p.id) && p.name?.toLowerCase().includes(searchTerm))
        .slice(0, 8)
    : []

  const handleSave = async () => {
    setSaveError(null)
    if (!kioskoId) {
      setSaveError("No se encontró tu sucursal todavía (kioskoId vacío). Esperá un segundo y probá de nuevo.")
      return
    }
    setSaving(true)
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser()

      const payload = {
        kiosko_id: kioskoId,
        enabled,
        percentage,
        start_time: startTime,
        end_time: endTime,
        excluded_product_ids: excludedIds,
        updated_at: new Date().toISOString(),
      }
      const { error } = await supabase.from("price_surcharges").upsert(payload, { onConflict: "kiosko_id" })
      if (error) {
        throw new Error(`${error.message} (code: ${error.code || "?"}, user: ${user?.id?.slice(0, 8) || "sin sesión"}, kiosko: ${kioskoId.slice(0, 8)})`)
      }

      onSaved({ enabled, percentage, start_time: startTime, end_time: endTime, excluded_product_ids: excludedIds })
      toast.success(
        enabled ? "Recargo configurado" : "Recargo desactivado",
        enabled ? `+${percentage}% de ${startTime} a ${endTime}` : undefined,
      )
      onClose()
    } catch (error: any) {
      console.error("[SurchargeModal] Error al guardar:", error)
      setSaveError(error?.message || "Error desconocido")
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-cyan-500/20 bg-card p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15">
              <Moon className="h-5 w-5 text-violet-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground">Recargo por horario</h2>
              <p className="text-xs text-muted-foreground">Sube el precio de todos los productos en una franja del día</p>
            </div>
          </div>
          <button onClick={onClose} className="text-muted-foreground transition-colors hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        <label className="mb-5 flex cursor-pointer items-center justify-between rounded-lg border border-border bg-accent p-3">
          <span className="text-sm font-medium text-foreground">Activar recargo</span>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-5 w-5 accent-cyan-500"
          />
        </label>

        <div className="mb-4 space-y-2">
          <label className="text-sm text-muted-foreground">Porcentaje de aumento</label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={500}
              step={1}
              value={percentage}
              onChange={(e) => setPercentage(Math.max(0, Number(e.target.value)))}
              className="h-11 w-28 rounded-md border border-cyan-500/20 bg-[#0d1424] px-3 text-center text-lg font-mono text-foreground"
            />
            <span className="text-muted-foreground">%</span>
          </div>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <label className="text-sm text-muted-foreground">Desde</label>
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="h-11 w-full rounded-md border border-cyan-500/20 bg-[#0d1424] px-3 text-foreground"
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm text-muted-foreground">Hasta</label>
            <input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="h-11 w-full rounded-md border border-cyan-500/20 bg-[#0d1424] px-3 text-foreground"
            />
          </div>
        </div>

        {startTime > endTime && (
          <p className="mb-4 text-xs text-muted-foreground">
            Cruza la medianoche: se aplica desde las {startTime} hasta las {endTime} del día siguiente.
          </p>
        )}

        <div className="mb-6 space-y-2">
          <label className="text-sm text-muted-foreground">Productos sin recargo</label>
          <p className="text-xs text-muted-foreground">Estos productos mantienen su precio normal aunque el recargo esté activo.</p>
          <input
            type="text"
            value={excludeSearch}
            onChange={(e) => setExcludeSearch(e.target.value)}
            placeholder="Buscar producto para excluir..."
            className="h-10 w-full rounded-md border border-cyan-500/20 bg-[#0d1424] px-3 text-sm text-foreground"
          />
          {searchResults.length > 0 && (
            <div className="max-h-40 overflow-y-auto rounded-md border border-border bg-accent">
              {searchResults.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    toggleExcluded(p.id)
                    setExcludeSearch("")
                  }}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm text-foreground hover:bg-cyan-500/10"
                >
                  <span className="truncate">{p.name}</span>
                  <span className="shrink-0 text-xs text-cyan-400">Excluir</span>
                </button>
              ))}
            </div>
          )}
          {excludedProducts.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {excludedProducts.map((p) => (
                <span
                  key={p.id}
                  className="flex items-center gap-1 rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-xs text-violet-300"
                >
                  {p.name}
                  <button
                    type="button"
                    onClick={() => toggleExcluded(p.id)}
                    className="text-violet-300 hover:text-foreground"
                    title="Volver a aplicarle el recargo"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {saveError && (
          <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300 break-words select-all">
            {saveError}
          </div>
        )}

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="h-11 w-full rounded-lg bg-cyan-500 font-semibold text-black transition-colors hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? "Guardando..." : "Guardar"}
        </button>
      </div>
    </div>
  )
}
