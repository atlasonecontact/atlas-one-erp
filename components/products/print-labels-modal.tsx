"use client"

import { useEffect, useMemo, useState } from "react"
import { Loader2, Printer } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { createClient } from "@/lib/supabase/client"
import { variantLabel } from "@/lib/business-type"
import { buildLabelsHtml, moduleWidth, newInternalCode, pageCount, saveNewCodes, SHEETS, type LabelItem } from "@/lib/products/labels"

export interface LabelProduct {
  id: string
  name: string
  color?: string
  size?: string
  price: number
  cash_price?: number | null
  stock: number
  barcode?: string
}

interface Props {
  open: boolean
  kioskoId: string | null
  products: LabelProduct[]
  /** Todos los códigos del local, para no repetir. */
  usedCodes: string[]
  canSave: boolean
  onCodesSaved: (codes: Map<string, string>) => void
  onClose: () => void
}

const MAX_QTY = 500

// Se imprime desde un iframe aparte para que no se mezclen los estilos del sistema.
function printHtml(html: string) {
  document.getElementById("etiquetas-impresion")?.remove()
  const frame = document.createElement("iframe")
  frame.id = "etiquetas-impresion"
  frame.title = "Etiquetas"
  frame.setAttribute("aria-hidden", "true")
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0"
  frame.onload = () => {
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
  }
  frame.srcdoc = html
  document.body.appendChild(frame)
}

export function PrintLabelsModal({ open, kioskoId, products, usedCodes, canSave, onCodesSaved, onClose }: Props) {
  const supabase = useMemo(() => createClient(), [])
  const [sheetId, setSheetId] = useState(SHEETS[0].id)
  const [priceMode, setPriceMode] = useState<"list" | "cash" | "none">("list")
  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const [skip, setSkip] = useState(0)
  const [cutLines, setCutLines] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setQuantities({})
    setSkip(0)
    setError(null)
  }, [open])

  const sheet = SHEETS.find((s) => s.id === sheetId)!
  const perSheet = sheet.cols * sheet.rows
  const busy = progress !== null
  const qty = (p: LabelProduct) => quantities[p.id] ?? 1
  const hasCash = products.some((p) => Number(p.cash_price) > 0)
  const wanted = products.filter((p) => qty(p) > 0)
  const missing = wanted.filter((p) => !p.barcode?.trim())
  const tooLong = wanted.filter((p) => p.barcode?.trim() && !moduleWidth(p.barcode.trim(), sheet))
  const tooLongIds = new Set(tooLong.map((p) => p.id))
  const printable = wanted.filter((p) => !tooLongIds.has(p.id) && (canSave || p.barcode?.trim()))
  const total = printable.reduce((a, p) => a + qty(p), 0)
  const opts = { sheet, skip: Math.min(skip, perSheet - 1), cutLines }
  const pages = pageCount(total, opts)

  const setAll = (value: (p: LabelProduct) => number) =>
    setQuantities(Object.fromEntries(products.map((p) => [p.id, Math.min(MAX_QTY, Math.max(0, Math.floor(value(p))))])))

  const print = async () => {
    if (busy || !kioskoId || total === 0) return
    setError(null)
    const codes = new Map<string, string>()
    if (missing.length > 0) {
      if (canSave) {
        const used = new Set(usedCodes)
        const fresh = new Map(missing.map((p) => [p.id, newInternalCode(used)]))
        setProgress(0)
        const result = await saveNewCodes(supabase, kioskoId, fresh, setProgress)
        setProgress(null)
        result.saved.forEach((code, id) => codes.set(id, code))
        if (codes.size > 0) onCodesSaved(result.saved)
        // Una etiqueta con un código que no quedó guardado no serviría para vender.
        if (codes.size < missing.length) {
          setError(
            `No se pudo guardar el código de ${missing.length - codes.size} productos${result.error ? `: ${result.error}` : ""}. No se imprimió nada: actualizá la página y probá de nuevo.`,
          )
          return
        }
      }
    }
    const items: LabelItem[] = printable.flatMap((p) => {
      const price = priceMode === "none" ? null : priceMode === "cash" ? Number(p.cash_price) || p.price : p.price
      const item = { name: p.name, color: p.color, size: p.size, price, code: codes.get(p.id) ?? p.barcode!.trim() }
      return Array.from({ length: qty(p) }, () => item)
    })
    printHtml(buildLabelsHtml(items, opts))
  }

  const field = "h-9 w-full rounded-md border border-cyan-500/20 bg-background px-2 text-sm text-foreground"

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col border-cyan-500/20 bg-card sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-foreground">Imprimir etiquetas</DialogTitle>
          <DialogDescription>Hoja A4 autoadhesiva, o papel común para recortar.</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-sm text-foreground">
            <span>Tipo de hoja</span>
            <select value={sheetId} onChange={(e) => setSheetId(e.target.value)} disabled={busy} className={field}>
              {SHEETS.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm text-foreground">
            <span>Precio</span>
            <select value={priceMode} onChange={(e) => setPriceMode(e.target.value as typeof priceMode)} disabled={busy} className={field}>
              <option value="list">Precio de lista</option>
              {hasCash && <option value="cash">Precio contado</option>}
              <option value="none">Sin precio</option>
            </select>
          </label>
          <label className="space-y-1 text-sm text-foreground">
            <span>Etiquetas ya usadas</span>
            <Input
              type="number"
              min={0}
              max={perSheet - 1}
              value={skip}
              disabled={busy}
              onChange={(e) => setSkip(Math.min(perSheet - 1, Math.max(0, Math.floor(Number(e.target.value) || 0))))}
              className={field}
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setAll(() => 1)} className="border-cyan-500/20 bg-transparent">
            Una de cada uno
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setAll((p) => p.stock)} className="border-cyan-500/20 bg-transparent">
            Según el stock
          </Button>
          <label className="ml-auto flex items-center gap-2 text-foreground">
            <input type="checkbox" checked={cutLines} disabled={busy} onChange={(e) => setCutLines(e.target.checked)} />
            Líneas para recortar
          </label>
        </div>

        <ul className="min-h-0 flex-1 divide-y divide-cyan-500/10 overflow-y-auto rounded-lg border border-cyan-500/10">
          {products.map((p) => (
            <li key={p.id} className="flex items-center gap-3 p-2 [contain-intrinsic-size:auto_52px] [content-visibility:auto]">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{p.name}</p>
                <p className="text-xs text-muted-foreground">
                  {[variantLabel(p), `${p.stock} un.`, p.barcode?.trim() || (canSave ? "Código nuevo" : "Sin código")].filter(Boolean).join(" · ")}
                </p>
                {tooLongIds.has(p.id) && <p className="text-xs text-amber-400">El código no entra en esta hoja: probá con una etiqueta más grande</p>}
              </div>
              <Input
                type="number"
                min={0}
                max={MAX_QTY}
                value={qty(p)}
                disabled={busy}
                aria-label={`Cantidad de etiquetas de ${p.name} ${variantLabel(p)}`}
                onChange={(e) =>
                  setQuantities((prev) => ({ ...prev, [p.id]: Math.min(MAX_QTY, Math.max(0, Math.floor(Number(e.target.value) || 0))) }))
                }
                className="h-8 w-20 border-cyan-500/20 bg-background text-foreground"
              />
            </li>
          ))}
        </ul>

        {missing.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {canSave
              ? `${missing.length} no ${missing.length === 1 ? "tiene" : "tienen"} código de barras: al imprimir se les crea uno propio y queda guardado. Si la prenda trae código de fábrica, conviene escanearlo y asociarlo antes.`
              : `${missing.length} sin código de barras no se van a imprimir: tu usuario no tiene permiso para crearlos.`}
          </p>
        )}
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <p className="text-xs text-muted-foreground">En la ventana de impresión elegí tamaño A4, márgenes “Ninguno” y escala 100 %. Probá primero en una hoja común.</p>

        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-foreground" aria-live="polite">
            {total} etiqueta{total === 1 ? "" : "s"} · {pages} hoja{pages === 1 ? "" : "s"}
          </p>
          <Button onClick={print} disabled={busy || total === 0} className="gap-2 bg-cyan-500 font-semibold text-black hover:bg-cyan-400">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
            {busy ? `Guardando códigos ${progress} de ${missing.length}` : "Imprimir"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
