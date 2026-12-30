"use client"

import { useEffect, useMemo } from "react"
import { Shirt, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { formatCurrency } from "@/lib/utils/currency"
import { byColor, type PosVariant, type VariantGroup } from "@/lib/products/variants"

interface Props {
  group: VariantGroup | null
  onSelect: (variant: PosVariant) => void
  onClose: () => void
}

// Elegir color y talle antes de agregar al carrito.
export function VariantPickerModal({ group, onSelect, onClose }: Props) {
  const colors = useMemo(() => (group ? byColor(group.variants) : []), [group])

  useEffect(() => {
    if (!group) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [group, onClose])

  if (!group) return null
  const samePrice = group.minPrice === group.maxPrice

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Elegir talle de ${group.name}`}
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-cyan-500/20 bg-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-4 border-b border-cyan-500/10 p-5">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/5">
            {group.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={group.imageUrl} alt="" className="h-full w-full object-contain" />
            ) : (
              <Shirt className="h-8 w-8 text-muted-foreground" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-lg font-bold leading-snug text-foreground">{group.name}</h2>
            <p className="mt-1 font-semibold text-cyan-400">
              {samePrice ? formatCurrency(group.minPrice) : `Desde ${formatCurrency(group.minPrice)}`}
            </p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="text-muted-foreground hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {colors.map(({ color, variants }) => (
            <div key={color}>
              <p className="mb-2 text-sm font-medium text-foreground">{color}</p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onSelect(v)}
                    className={cn(
                      "rounded-lg border p-2 text-center transition-colors",
                      // Sin stock avisa pero no bloquea, igual que en el resto del punto de venta.
                      v.stock > 0 ? "border-cyan-500/30 hover:bg-cyan-500/15" : "border-dashed border-red-500/30 opacity-70 hover:bg-red-500/10",
                    )}
                  >
                    <span className="block text-base font-bold text-foreground">{v.size || "Sin talle"}</span>
                    <span className={cn("block text-xs", v.stock > 0 ? "text-muted-foreground" : "text-red-400")}>
                      {v.stock > 0 ? `${v.stock} un.` : "Sin stock"}
                    </span>
                    {!samePrice && <span className="block text-xs text-cyan-400">{formatCurrency(v.price)}</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
