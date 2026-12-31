"use client"

import { useMemo, useState } from "react"
import { Copy } from "lucide-react"
import { Input } from "@/components/ui/input"
import { formatCurrency } from "@/lib/utils/currency"
import { sameArticle, searchProducts, similarProducts } from "@/lib/products/similar"
import type { Product } from "@/components/products/product-modal"

const MAX_VISIBLE = 50

interface Props {
  product: Product
  cost: number
  products: Product[]
  isApparel: boolean
  selected: string[]
  onChange: (ids: string[]) => void
}

/** Al editar un producto: usar el mismo costo en otros. En ropa, los talles del artículo; en kiosco, los que el usuario elija. */
export function ApplyCostTo({ product, cost, products, isApparel, selected, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const suggested = useMemo(
    () => (isApparel ? sameArticle(product, products) : similarProducts(product, products)),
    [product, products, isApparel],
  )
  const chosen = useMemo(() => new Set(selected), [selected])

  const list = useMemo(() => {
    if (isApparel) return suggested
    if (query.trim()) return searchProducts(query, products).filter((p) => p.id !== product.id)
    // Los ya elegidos por el buscador siguen a la vista.
    const known = new Set(suggested.map((p) => p.id))
    return [...products.filter((p) => chosen.has(p.id) && !known.has(p.id)), ...suggested]
  }, [isApparel, suggested, query, products, product.id, chosen])
  // En ropa se muestran todos: ya vienen marcados y no puede quedar ninguno escondido.
  const visible = isApparel ? list : list.slice(0, MAX_VISIBLE)
  const allMarked = visible.length > 0 && visible.every((p) => chosen.has(p.id))

  if (!(cost > 0) || (isApparel ? suggested.length === 0 : products.length < 2)) return null

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true)
          if (isApparel) onChange(suggested.map((p) => p.id))
        }}
        className="inline-flex items-center gap-2 text-left text-sm text-cyan-400 hover:text-cyan-300"
      >
        <Copy className="h-4 w-4 shrink-0" />
        {isApparel
          ? `Aplicar este costo a los otros talles y colores (${suggested.length})`
          : "Aplicar este costo a otros productos"}
      </button>
    )
  }

  const toggleAll = () => {
    const ids = new Set(visible.map((p) => p.id))
    onChange(allMarked ? selected.filter((id) => !ids.has(id)) : [...new Set([...selected, ...ids])])
  }

  return (
    <div className="space-y-3 rounded-lg border border-cyan-500/20 p-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-foreground">
          {selected.length === 0
            ? "Elegí a qué productos aplicarlo"
            : `Al guardar, ${selected.length === 1 ? "1 producto más queda" : `${selected.length} productos más quedan`} con costo ${formatCurrency(cost)}`}
        </p>
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            setQuery("")
            onChange([])
          }}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          Cancelar
        </button>
      </div>
      {!isApparel && (
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // Enter guardaría el producto antes de terminar de elegir.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          placeholder="Buscar otro producto"
          aria-label="Buscar otro producto"
          className="bg-[#0d1424] border-cyan-500/20 text-foreground"
        />
      )}
      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {query.trim() ? "No hay productos con ese nombre." : "No encontramos productos parecidos. Buscalos por nombre."}
        </p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" checked={allMarked} onChange={toggleAll} className="h-4 w-4 accent-cyan-500" />
            Marcar todos ({visible.length})
          </label>
          <ul className="max-h-52 space-y-1 overflow-y-auto">
            {visible.map((p) => (
              <li key={p.id}>
                <label className="flex items-center gap-2 py-1 text-sm">
                  <input
                    type="checkbox"
                    checked={chosen.has(p.id)}
                    onChange={() => onChange(chosen.has(p.id) ? selected.filter((id) => id !== p.id) : [...selected, p.id])}
                    className="h-4 w-4 shrink-0 accent-cyan-500"
                  />
                  <span className="min-w-0 flex-1 break-words text-foreground">
                    {(isApparel && [p.color, p.size && `Talle ${p.size}`].filter(Boolean).join(" · ")) ||
                      [p.name, p.presentation].filter(Boolean).join(" · ")}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{p.cost > 0 ? formatCurrency(p.cost) : "Sin costo"}</span>
                </label>
              </li>
            ))}
          </ul>
          {list.length > visible.length && (
            <p className="text-xs text-muted-foreground">Se muestran {visible.length} de {list.length}. Escribí más para achicar la lista.</p>
          )}
        </>
      )}
    </div>
  )
}
