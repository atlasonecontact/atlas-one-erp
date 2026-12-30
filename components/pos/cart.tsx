"use client"

import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { ShoppingCart, Trash2, Minus, Plus, X } from "lucide-react"
import type { CartItem } from "@/app/dashboard/ventas/page"
import { formatCurrency } from "@/lib/utils/currency"

interface CartProps {
  items: CartItem[]
  subtotal: number
  tax: number
  total: number
  onUpdateQuantity: (id: string, quantity: number) => void
  onRemove: (id: string) => void
  onClear: () => void
  onCheckout: () => void
  sellerControl?: ReactNode
}

export function Cart({ items, subtotal, tax, total, onUpdateQuantity, onRemove, onClear, onCheckout, sellerControl }: CartProps) {
  return (
    <div className="w-72 xl:w-80 2xl:w-96 flex flex-col rounded-xl border border-cyan-500/10 bg-card">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-cyan-500/10">
        <div className="flex items-center gap-2">
          <ShoppingCart className="w-5 h-5 text-cyan-400" />
          <h2 className="font-semibold text-foreground">Carrito</h2>
          {items.length > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-400 text-xs">{items.length}</span>
          )}
        </div>
        {items.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onClear}
            className="text-muted-foreground hover:text-red-400 hover:bg-red-500/10"
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        )}
      </div>

      {/* Items */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <ShoppingCart className="w-12 h-12 mb-3 opacity-50" />
            <p className="text-sm">El carrito está vacío</p>
            <p className="text-xs mt-1">Agrega productos para comenzar</p>
          </div>
        ) : (
          items.map((item) => (
            <div key={item.id} className="flex items-center gap-3 p-3 rounded-lg bg-accent border border-cyan-500/10">
              <div className="flex-1 min-w-0">
                <p className="break-words text-sm font-medium leading-snug text-foreground">{item.name}</p>
                <p className="text-sm text-cyan-400">{formatCurrency(item.price)}</p>
              </div>

              {/* Quantity controls */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onUpdateQuantity(item.id, item.quantity - 1)}
                  className="w-7 h-7 rounded-md bg-accent flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-8 text-center text-sm text-foreground">{item.quantity}</span>
                <button
                  onClick={() => onUpdateQuantity(item.id, item.quantity + 1)}
                  // Tope de stock sólo si hay stock de verdad: en 0 (o negativo) no hay
                  // un límite con sentido, así que no se bloquea sumar más unidades.
                  disabled={item.stock > 0 && item.quantity >= item.stock}
                  className="w-7 h-7 rounded-md bg-accent flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                onClick={() => onRemove(item.id)}
                className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-red-400 hover:bg-red-500/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>

      {/* Summary */}
      {items.length > 0 && (
        <div className="p-4 border-t border-cyan-500/10 space-y-3">
          {sellerControl}
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="text-foreground">{formatCurrency(subtotal)}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">IVA (21%, incluido)</span>
            <span className="text-foreground">{formatCurrency(tax)}</span>
          </div>
          <div className="flex justify-between text-lg font-bold pt-2 border-t border-cyan-500/10">
            <span className="text-foreground">Total</span>
            <span className="text-cyan-400">{formatCurrency(total)}</span>
          </div>

          <Button
            onClick={onCheckout}
            className="w-full bg-cyan-500 hover:bg-cyan-400 text-black font-semibold py-5 mt-2"
          >
            Cobrar
          </Button>
        </div>
      )}
    </div>
  )
}
