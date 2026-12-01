"use client"

import { useMemo, useState } from "react"
import { AlertTriangle, Ban, Search } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { formatCurrency } from "@/lib/utils/currency"
import { RULE_LABELS, summarizePricing } from "@/lib/catalog-export/pricing"
import type { AppliedRule, ExportMode, PricedProduct } from "@/lib/catalog-export/types"
import { EXCLUSION_LABELS, WARNING_LABELS, type ExportValidation } from "@/lib/catalog-export/validation"

interface Props {
  mode: ExportMode
  priced: PricedProduct[]
  validation: ExportValidation
  excludedIds: string[]
  onToggleExclude: (id: string) => void
}

const RULE_STYLES: Record<AppliedRule, string> = {
  product: "bg-purple-500/15 text-purple-400 border-purple-500/30",
  subcategory: "bg-blue-500/15 text-blue-400 border-blue-500/30",
  category: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30",
  general: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  none: "bg-muted text-muted-foreground border-border",
}

const PAGE = 50

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "up" }) {
  return (
    <div className="rounded-lg border border-primary/10 bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-lg font-semibold ${tone === "up" ? "text-emerald-500" : "text-foreground"}`}>{value}</p>
    </div>
  )
}

export function ExportPreview({ mode, priced, validation, excludedIds, onToggleExclude }: Props) {
  const [query, setQuery] = useState("")
  const [ruleFilter, setRuleFilter] = useState<"all" | "modified" | "unmodified" | AppliedRule>("all")
  const [page, setPage] = useState(1)
  const [showIssues, setShowIssues] = useState(false)

  const summary = useMemo(() => summarizePricing(validation.valid), [validation.valid])
  const warningsById = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const w of validation.warnings) m.set(w.productId, [...(m.get(w.productId) ?? []), WARNING_LABELS[w.type]])
    return m
  }, [validation.warnings])
  const excludedByValidation = useMemo(() => new Map(validation.excluded.map((e) => [e.productId, EXCLUSION_LABELS[e.type]])), [validation.excluded])

  // La tabla muestra lo seleccionado + lo excluido a mano (para poder volver a incluirlo).
  const manualExcluded = new Set(excludedIds)
  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("es-AR")
    return priced.filter((p) => {
      if (q && !`${p.name} ${p.brand ?? ""} ${p.barcode ?? ""} ${p.sku ?? ""}`.toLocaleLowerCase("es-AR").includes(q)) return false
      const modified = p.finalPrice !== p.originalPrice
      if (ruleFilter === "modified") return modified
      if (ruleFilter === "unmodified") return !modified
      if (ruleFilter !== "all") return p.appliedRule === ruleFilter
      return true
    })
  }, [priced, query, ruleFilter])
  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  const visible = rows.slice((page - 1) * PAGE, page * PAGE)
  const diffPct = summary.avgOriginal ? ((summary.avgExported - summary.avgOriginal) / summary.avgOriginal) * 100 : 0

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <Kpi label="Productos a exportar" value={String(summary.selected)} />
        <Kpi label="Con precio modificado" value={String(summary.modified)} />
        <Kpi label="Sin modificación" value={String(summary.unmodified)} />
        <Kpi label="Precio promedio original" value={formatCurrency(summary.avgOriginal)} />
        <Kpi label="Precio promedio exportado" value={formatCurrency(summary.avgExported)} />
        <Kpi
          label={`Diferencia total${mode === "platform" ? ` (${diffPct.toFixed(1).replace(".", ",")}%)` : ""}`}
          value={formatCurrency(summary.totalDifference)}
          tone={summary.totalDifference > 0 ? "up" : undefined}
        />
      </div>
      {mode === "platform" && (
        <p className="text-xs text-muted-foreground">
          🔒 Estos porcentajes y diferencias son solo para vos: no se incluyen en el archivo que se entrega a la plataforma.
        </p>
      )}

      {(validation.excluded.length > 0 || validation.warnings.length > 0) && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
          <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => setShowIssues((v) => !v)}>
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="text-foreground">
              {validation.excluded.length > 0 && `${validation.excluded.length} producto(s) no se van a exportar. `}
              {validation.warnings.length > 0 && `${validation.warnings.length} advertencia(s) para revisar.`}
            </span>
            <span className="ml-auto text-xs text-muted-foreground">{showIssues ? "Ocultar" : "Ver detalle"}</span>
          </button>
          {showIssues && (
            <ul className="mt-2 max-h-56 overflow-auto space-y-1 text-xs">
              {validation.excluded.map((e) => (
                <li key={`x-${e.productId}`} className="text-red-400">
                  ✕ {e.productName}: {EXCLUSION_LABELS[e.type]}
                </li>
              ))}
              {validation.warnings.map((w, i) => (
                <li key={`w-${w.productId}-${i}`} className="text-amber-400">
                  ⚠ {w.productName}: {WARNING_LABELS[w.type]}
                  {w.detail ? ` (${w.detail})` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Buscar en la vista previa"
            className="pl-8"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <select
          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          value={ruleFilter}
          onChange={(e) => {
            setRuleFilter(e.target.value as typeof ruleFilter)
            setPage(1)
          }}
          aria-label="Filtrar vista previa"
        >
          <option value="all">Todos</option>
          <option value="modified">Con precio modificado</option>
          <option value="unmodified">Sin modificación</option>
          {mode === "platform" &&
            (Object.keys(RULE_LABELS) as AppliedRule[]).map((r) => (
              <option key={r} value={r}>
                Regla: {RULE_LABELS[r]}
              </option>
            ))}
        </select>
      </div>

      <div className="rounded-xl border border-primary/10 bg-card overflow-x-auto">
        <table className="w-full text-sm min-w-[860px]">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="p-2 text-left w-10" title="Incluir en la exportación">✓</th>
              <th className="p-2 text-left">Producto</th>
              <th className="p-2 text-left">Marca</th>
              <th className="p-2 text-left">Categoría</th>
              <th className="p-2 text-left">Código</th>
              <th className="p-2 text-right">Original</th>
              <th className="p-2 text-right">Exportado</th>
              {mode === "platform" && <th className="p-2 text-left">Regla</th>}
              <th className="p-2 text-right">Stock</th>
              <th className="p-2 text-left">Estado</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-6 text-center text-muted-foreground">
                  No hay productos para mostrar con estos filtros.
                </td>
              </tr>
            ) : (
              visible.map((p) => {
                const isManual = manualExcluded.has(p.id)
                const invalid = excludedByValidation.get(p.id)
                const warns = warningsById.get(p.id)
                return (
                  <tr key={p.id} className={`border-t border-border/50 ${isManual || invalid ? "opacity-50" : ""}`}>
                    <td className="p-2">
                      <Checkbox
                        checked={!isManual}
                        onCheckedChange={() => onToggleExclude(p.id)}
                        aria-label={isManual ? `Incluir ${p.name}` : `Excluir ${p.name}`}
                      />
                    </td>
                    <td className="p-2 max-w-[240px]">
                      <p className="truncate text-foreground">{p.name}</p>
                      {invalid && (
                        <p className="text-xs text-red-400 flex items-center gap-1">
                          <Ban className="w-3 h-3" /> {invalid}
                        </p>
                      )}
                      {!invalid && warns && <p className="text-xs text-amber-400 truncate">⚠ {warns.join(" · ")}</p>}
                    </td>
                    <td className="p-2 text-muted-foreground">{p.brand ?? "—"}</td>
                    <td className="p-2 text-muted-foreground">
                      {p.category ?? "—"}
                      {p.subcategory ? ` / ${p.subcategory}` : ""}
                    </td>
                    <td className="p-2 text-muted-foreground font-mono text-xs">{p.barcode ?? "—"}</td>
                    <td className="p-2 text-right">{Number.isFinite(p.originalPrice) ? formatCurrency(p.originalPrice) : "—"}</td>
                    <td className={`p-2 text-right font-semibold ${p.finalPrice !== p.originalPrice ? "text-emerald-500" : ""}`}>
                      {Number.isFinite(p.finalPrice) ? formatCurrency(p.finalPrice) : "—"}
                    </td>
                    {mode === "platform" && (
                      <td className="p-2">
                        <span className={`inline-block rounded border px-1.5 py-0.5 text-xs whitespace-nowrap ${RULE_STYLES[p.appliedRule]}`}>
                          {RULE_LABELS[p.appliedRule]}
                          {p.appliedRule !== "none" ? ` +${String(p.appliedPercentage).replace(".", ",")}%` : ""}
                        </span>
                      </td>
                    )}
                    <td className="p-2 text-right">{p.stock}</td>
                    <td className="p-2 text-xs">{p.is_active ? "Activo" : "Inactivo"}</td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {rows.length} productos · página {page} de {pages}
          </span>
          <div className="flex gap-2">
            <button type="button" className="px-3 py-1 rounded border border-border disabled:opacity-40" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Anterior
            </button>
            <button type="button" className="px-3 py-1 rounded border border-border disabled:opacity-40" disabled={page === pages} onClick={() => setPage((p) => p + 1)}>
              Siguiente
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
