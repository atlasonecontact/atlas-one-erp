"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { lowStockLimit } from "@/lib/products/variants"
import { X, PackagePlus, ClipboardList, Pencil, Barcode, CalendarClock } from "lucide-react"

interface DetailProduct {
  id: string
  name: string
  brand?: string
  category: string
  subcategory?: string
  supplier?: string
  cost: number
  price: number
  stock: number
  barcode?: string
  status: string
  expiration_date?: string | null
  sku?: string
  size?: string
  color?: string
  gender?: string
  parent_code?: string
  manufacturer_code?: string
  cash_price?: number | null
  image_url?: string
}

interface ProductDetailModalProps {
  open: boolean
  onClose: () => void
  product: DetailProduct | null
  onEdit: (product: DetailProduct) => void
  onQuickAddStock: (product: DetailProduct, quantity: number) => void
  onStartReception: (product: DetailProduct) => void
}

// Cajita de detalle que se abre al escanear un producto ya cargado (pistolita
// o camara) en /dashboard/productos: para consultar rapido sin tener que
// buscarlo a mano en la tabla.
export function ProductDetailModal({
  open,
  onClose,
  product,
  onEdit,
  onQuickAddStock,
  onStartReception,
}: ProductDetailModalProps) {
  const [quickStockQty, setQuickStockQty] = useState("")

  if (!open || !product) return null

  const details = [
    ["Color", product.color],
    ["Talle", product.size],
    ["Género", product.gender],
    ["Código de artículo", product.parent_code],
    ["Código de fabricante", product.manufacturer_code],
    ["Precio contado", product.cash_price ? `$${product.cash_price.toLocaleString("es-AR")}` : null],
  ].filter(([, value]) => value)

  const margin = product.price > 0 ? ((product.price - product.cost) / product.price) * 100 : 0

  const handleQuickAdd = () => {
    const qty = Number(quickStockQty)
    if (!qty || qty <= 0) return
    onQuickAddStock(product, qty)
    setQuickStockQty("")
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-card border border-cyan-500/20 rounded-2xl w-full max-w-md max-h-[90vh] overflow-hidden flex flex-col">
        <div className="flex items-center justify-between p-6 border-b border-cyan-500/10 shrink-0">
          <h2 className="text-lg font-bold text-foreground">Producto encontrado</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {product.image_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={product.image_url} alt={product.name} className="h-40 w-full rounded-lg bg-white object-contain" />
          )}
          <div className="p-4 rounded-lg bg-cyan-500/10 border border-cyan-500/20 space-y-1">
            <p className="text-foreground font-semibold text-lg">{product.name}</p>
            <p className="text-sm text-muted-foreground">
              {product.category}
              {product.subcategory ? ` · ${product.subcategory}` : ""}
              {product.brand ? ` · ${product.brand}` : ""}
            </p>
            {product.barcode && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground pt-1">
                <Barcode className="w-3.5 h-3.5" />
                {product.barcode}
              </p>
            )}
          </div>

          {details.length > 0 && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 px-1 text-sm">
              {details.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-semibold text-foreground">{value}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div className="p-3 rounded-lg bg-muted border border-cyan-500/10">
              <p className="text-muted-foreground">Stock</p>
              <p className={`font-semibold ${product.stock <= lowStockLimit(product) ? "text-yellow-400" : "text-foreground"}`}>
                {product.stock} un.
              </p>
            </div>
            <div className="p-3 rounded-lg bg-muted border border-cyan-500/10">
              <p className="text-muted-foreground">Costo</p>
              <p className="text-foreground font-semibold">${product.cost.toLocaleString("es-AR")}</p>
            </div>
            <div className="p-3 rounded-lg bg-muted border border-cyan-500/10">
              <p className="text-muted-foreground">Precio</p>
              <p className="text-cyan-400 font-semibold">${product.price.toLocaleString("es-AR")}</p>
            </div>
          </div>

          <div className="flex items-center justify-between text-sm px-1">
            <span className="text-muted-foreground">Margen</span>
            <span className={margin >= 30 ? "text-emerald-400" : margin >= 10 ? "text-amber-400" : "text-red-400"}>
              {margin.toFixed(1)}%
            </span>
          </div>

          {product.supplier && (
            <div className="flex items-center justify-between text-sm px-1">
              <span className="text-muted-foreground">Proveedor</span>
              <span className="text-muted-foreground">{product.supplier}</span>
            </div>
          )}

          {product.expiration_date && (
            <div className="flex items-center gap-1.5 text-sm px-1 text-muted-foreground">
              <CalendarClock className="w-3.5 h-3.5" />
              Vence: {new Date(product.expiration_date).toLocaleDateString("es-AR")}
            </div>
          )}

          <div className="space-y-2">
            <label className="text-sm text-muted-foreground">Agregar stock rápido</label>
            <div className="flex gap-2">
              <Input
                type="number"
                value={quickStockQty}
                onChange={(e) => setQuickStockQty(e.target.value)}
                placeholder="Cantidad"
                className="bg-background border-cyan-500/20 text-foreground"
              />
              <Button
                type="button"
                onClick={handleQuickAdd}
                disabled={!quickStockQty || Number(quickStockQty) <= 0}
                className="bg-cyan-500 hover:bg-cyan-400 text-black font-semibold gap-2 shrink-0"
              >
                <PackagePlus className="w-4 h-4" />
                Agregar
              </Button>
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onStartReception(product)
                onClose()
              }}
              className="flex-1 border-cyan-500/20 text-cyan-400 hover:bg-cyan-500/10 bg-transparent gap-2"
            >
              <ClipboardList className="w-4 h-4" />
              Recepción
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onEdit(product)
                onClose()
              }}
              className="flex-1 border-cyan-500/20 text-muted-foreground hover:bg-muted bg-transparent gap-2"
            >
              <Pencil className="w-4 h-4" />
              Editar ficha
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
