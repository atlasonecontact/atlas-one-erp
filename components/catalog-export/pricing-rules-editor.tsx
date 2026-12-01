"use client"

import { useMemo, useState } from "react"
import { Plus, Search, Trash2 } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { formatCurrency } from "@/lib/utils/currency"
import { MAX_PERCENTAGE, ROUNDING_LABELS, subcategoryKey } from "@/lib/catalog-export/pricing"
import type { ExportProduct, PricingRules, RoundingConfig } from "@/lib/catalog-export/types"

interface Props {
  rules: PricingRules
  rounding: RoundingConfig
  catalog: ExportProduct[]
  readOnly: boolean
  onRulesChange: (rules: PricingRules) => void
  onRoundingChange: (rounding: RoundingConfig) => void
}

const parsePct = (raw: string): number | null => {
  if (raw.trim() === "") return null
  const n = Number(raw.replace(",", "."))
  if (!Number.isFinite(n)) return null
  return Math.min(Math.max(n, 0), MAX_PERCENTAGE)
}

function PctInput({
  value,
  onChange,
  disabled,
  placeholder = "0",
  ariaLabel,
}: {
  value: number | null | undefined
  onChange: (v: number | null) => void
  disabled?: boolean
  placeholder?: string
  ariaLabel: string
}) {
  return (
    <div className="relative w-24 shrink-0">
      <Input
        type="number"
        inputMode="decimal"
        min={0}
        max={MAX_PERCENTAGE}
        step="0.5"
        aria-label={ariaLabel}
        disabled={disabled}
        placeholder={placeholder}
        value={value ?? ""}
        onChange={(e) => onChange(parsePct(e.target.value))}
        className="pr-7 text-right"
      />
      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
    </div>
  )
}

const selectClass =
  "h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground disabled:opacity-50 min-w-0"

function RuleRow({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-1.5 border-b border-border/50 last:border-0">
      <div className="flex-1 min-w-0">
        <p className="text-sm text-foreground truncate">{label}</p>
        {sub && <p className="text-xs text-muted-foreground truncate">{sub}</p>}
      </div>
      {children}
    </div>
  )
}

export function PricingRulesEditor({ rules, rounding, catalog, readOnly, onRulesChange, onRoundingChange }: Props) {
  const [newCategory, setNewCategory] = useState("")
  const [subCategory, setSubCategory] = useState("")
  const [newSub, setNewSub] = useState("")
  const [productQuery, setProductQuery] = useState("")

  const categories = useMemo(
    () => Array.from(new Set(catalog.map((p) => p.category).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b, "es")),
    [catalog],
  )
  const subcategoriesByCategory = useMemo(() => {
    const map = new Map<string, Set<string>>()
    for (const p of catalog) {
      if (!p.category || !p.subcategory) continue
      if (!map.has(p.category)) map.set(p.category, new Set())
      map.get(p.category)!.add(p.subcategory)
    }
    return map
  }, [catalog])
  const subLabel = useMemo(() => {
    const labels = new Map<string, string>()
    for (const [cat, subs] of subcategoriesByCategory)
      for (const s of subs) labels.set(subcategoryKey(cat, s), `${cat} → ${s}`)
    return labels
  }, [subcategoriesByCategory])
  const productsById = useMemo(() => new Map(catalog.map((p) => [p.id, p])), [catalog])

  const productMatches = useMemo(() => {
    const q = productQuery.trim().toLocaleLowerCase("es-AR")
    if (q.length < 2) return []
    return catalog
      .filter((p) => !(p.id in rules.products))
      .filter((p) => p.name.toLocaleLowerCase("es-AR").includes(q) || (p.barcode ?? "").includes(q) || (p.sku ?? "").toLowerCase().includes(q))
      .slice(0, 8)
  }, [catalog, productQuery, rules.products])

  const setMap = (field: "categories" | "subcategories" | "products", key: string, value: number | null) => {
    const next = { ...rules[field] }
    if (value === null) delete next[key]
    else next[key] = value
    onRulesChange({ ...rules, [field]: next })
  }
  const removeKey = (field: "categories" | "subcategories" | "products", key: string) => {
    const next = { ...rules[field] }
    delete next[key]
    onRulesChange({ ...rules, [field]: next })
  }

  const section = "rounded-xl border border-primary/10 bg-card p-4 space-y-3"

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* General + redondeo */}
      <div className={section}>
        <div>
          <h3 className="font-semibold text-foreground">Aumento general del catálogo</h3>
          <p className="text-xs text-muted-foreground">Se aplica a todo producto que no tenga una regla más específica.</p>
        </div>
        <div className="flex items-center gap-3">
          <PctInput
            ariaLabel="Aumento general"
            value={rules.general}
            disabled={readOnly}
            onChange={(v) => onRulesChange({ ...rules, general: v })}
          />
          <p className="text-xs text-muted-foreground">
            Ej: {formatCurrency(1000)} → {formatCurrency(1000 * (1 + (rules.general ?? 0) / 100))}
          </p>
        </div>
        <div className="pt-2 space-y-2">
          <h3 className="font-semibold text-foreground">Redondeo</h3>
          <p className="text-xs text-muted-foreground">Se aplica después del aumento.</p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              className={selectClass}
              disabled={readOnly}
              value={rounding.method}
              onChange={(e) => onRoundingChange({ method: e.target.value as RoundingConfig["method"], value: rounding.value })}
              aria-label="Método de redondeo"
            >
              {Object.entries(ROUNDING_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            {rounding.method === "custom" && (
              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                múltiplo de $
                <Input
                  type="number"
                  inputMode="decimal"
                  min={1}
                  className="w-24"
                  disabled={readOnly}
                  value={rounding.value ?? ""}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    onRoundingChange({ method: "custom", value: Number.isFinite(n) && n > 0 ? n : null })
                  }}
                  aria-label="Múltiplo de redondeo"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Categorias */}
      <div className={section}>
        <div>
          <h3 className="font-semibold text-foreground">Por categoría</h3>
          <p className="text-xs text-muted-foreground">Le gana al aumento general.</p>
        </div>
        {!readOnly && (
          <div className="flex gap-2">
            <select className={`${selectClass} flex-1`} value={newCategory} onChange={(e) => setNewCategory(e.target.value)} aria-label="Categoría a agregar">
              <option value="">Elegí una categoría…</option>
              {categories
                .filter((c) => !(c in rules.categories))
                .map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
            </select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!newCategory}
              onClick={() => {
                setMap("categories", newCategory, rules.general ?? 0)
                setNewCategory("")
              }}
            >
              <Plus className="w-4 h-4" />
            </Button>
          </div>
        )}
        {Object.keys(rules.categories).length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin reglas por categoría.</p>
        ) : (
          <div>
            {Object.entries(rules.categories).map(([cat, v]) => (
              <RuleRow key={cat} label={cat} sub={categories.includes(cat) ? undefined : "No hay productos con esta categoría"}>
                <PctInput ariaLabel={`Aumento ${cat}`} value={v} disabled={readOnly} onChange={(n) => setMap("categories", cat, n ?? 0)} />
                {!readOnly && (
                  <Button type="button" variant="ghost" size="sm" aria-label={`Quitar ${cat}`} onClick={() => removeKey("categories", cat)}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
              </RuleRow>
            ))}
          </div>
        )}
      </div>

      {/* Subcategorias */}
      <div className={section}>
        <div>
          <h3 className="font-semibold text-foreground">Por subcategoría</h3>
          <p className="text-xs text-muted-foreground">Le gana a la categoría y al general.</p>
        </div>
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            <select
              className={`${selectClass} flex-1`}
              value={subCategory}
              onChange={(e) => {
                setSubCategory(e.target.value)
                setNewSub("")
              }}
              aria-label="Categoría de la subcategoría"
            >
              <option value="">Categoría…</option>
              {Array.from(subcategoriesByCategory.keys())
                .sort((a, b) => a.localeCompare(b, "es"))
                .map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
            </select>
            <select className={`${selectClass} flex-1`} value={newSub} disabled={!subCategory} onChange={(e) => setNewSub(e.target.value)} aria-label="Subcategoría a agregar">
              <option value="">Subcategoría…</option>
              {Array.from(subcategoriesByCategory.get(subCategory) ?? [])
                .filter((s) => !(subcategoryKey(subCategory, s) in rules.subcategories))
                .sort((a, b) => a.localeCompare(b, "es"))
                .map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
            </select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!newSub}
              onClick={() => {
                setMap("subcategories", subcategoryKey(subCategory, newSub), rules.categories[subCategory] ?? rules.general ?? 0)
                setNewSub("")
              }}
            >
              <Plus className="w-4 h-4" />
            </Button>
          </div>
        )}
        {Object.keys(rules.subcategories).length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin reglas por subcategoría.</p>
        ) : (
          <div>
            {Object.entries(rules.subcategories).map(([key, v]) => (
              <RuleRow key={key} label={subLabel.get(key) ?? key.replace("::", " → ")}>
                <PctInput ariaLabel={`Aumento ${key}`} value={v} disabled={readOnly} onChange={(n) => setMap("subcategories", key, n ?? 0)} />
                {!readOnly && (
                  <Button type="button" variant="ghost" size="sm" aria-label="Quitar subcategoría" onClick={() => removeKey("subcategories", key)}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
              </RuleRow>
            ))}
          </div>
        )}
      </div>

      {/* Productos */}
      <div className={section}>
        <div>
          <h3 className="font-semibold text-foreground">Por producto</h3>
          <p className="text-xs text-muted-foreground">La regla más fuerte: le gana a todas las demás.</p>
        </div>
        {!readOnly && (
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Buscá por nombre, código o SKU"
              className="pl-8"
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
            />
            {productMatches.length > 0 && (
              <div className="absolute z-20 mt-1 w-full rounded-md border border-border bg-popover shadow-lg max-h-64 overflow-auto">
                {productMatches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="w-full text-left px-3 py-2 text-sm hover:bg-accent flex justify-between gap-2"
                    onClick={() => {
                      setMap("products", p.id, rules.general ?? 0)
                      setProductQuery("")
                    }}
                  >
                    <span className="truncate">{p.name}</span>
                    <span className="text-muted-foreground shrink-0">{formatCurrency(p.price || 0)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {Object.keys(rules.products).length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin reglas por producto.</p>
        ) : (
          <div className="max-h-72 overflow-auto">
            {Object.entries(rules.products).map(([id, v]) => {
              const p = productsById.get(id)
              const final = p ? p.price * (1 + v / 100) : null
              return (
                <RuleRow
                  key={id}
                  label={p?.name ?? "Producto eliminado del catálogo"}
                  sub={p && final !== null ? `${formatCurrency(p.price)} → ${formatCurrency(final)} (antes de redondear)` : undefined}
                >
                  <PctInput ariaLabel={`Aumento ${p?.name ?? id}`} value={v} disabled={readOnly} onChange={(n) => setMap("products", id, n ?? 0)} />
                  {!readOnly && (
                    <Button type="button" variant="ghost" size="sm" aria-label="Quitar producto" onClick={() => removeKey("products", id)}>
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  )}
                </RuleRow>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
