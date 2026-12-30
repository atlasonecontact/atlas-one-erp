"use client"

import { useEffect, useMemo, useState } from "react"
import { ArrowLeft, Barcode, Loader2, Shirt } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { createClient } from "@/lib/supabase/client"
import { formatCurrency } from "@/lib/utils/currency"
import { linkBarcode, searchVariants } from "@/lib/products/link-barcode"
import { byColor, groupForGrid, isGroup, siblingsOf, type PosVariant, type VariantGroup } from "@/lib/products/variants"

interface Props {
  /** Código escaneado que no está cargado; null = cerrado. */
  code: string | null
  kioskoId: string | null
  products: PosVariant[]
  onLinked: (product: PosVariant, code: string) => void
  onCreateNew: (code: string) => void
  onClose: () => void
}

const MAX = 30

// Escanearon un código que ningún producto tiene: se elige cuál es una sola vez
// y desde ahí el sistema lo reconoce.
export function LinkBarcodeModal({ code, kioskoId, products, onLinked, onCreateNew, onClose }: Props) {
  const supabase = useMemo(() => createClient(), [])
  const [query, setQuery] = useState("")
  const [group, setGroup] = useState<VariantGroup | null>(null)
  const [chosen, setChosen] = useState<PosVariant | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setQuery("")
    setGroup(null)
    setChosen(null)
    setError(null)
  }, [code])

  const results = useMemo(() => groupForGrid(searchVariants(products, query)), [products, query])

  const save = async () => {
    if (!code || !kioskoId || !chosen || saving) return
    setSaving(true)
    setError(null)
    try {
      const problem = await linkBarcode(supabase, kioskoId, chosen.id, code)
      if (problem) setError(problem)
      else onLinked({ ...chosen, barcode: code.trim() }, code.trim())
    } catch {
      setError("No se pudo guardar. Revisá la conexión y probá de nuevo")
    } finally {
      setSaving(false)
    }
  }

  const back = () => {
    setError(null)
    if (chosen) setChosen(null)
    else setGroup(null)
  }

  return (
    <Dialog open={!!code} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col border-cyan-500/20 bg-card sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-foreground">¿Qué producto es?</DialogTitle>
          <DialogDescription>
            El código <span className="font-mono text-foreground">{code}</span> todavía no está asociado a ningún producto. Elegilo una vez y el
            sistema lo va a reconocer siempre.
          </DialogDescription>
        </DialogHeader>

        {(group || chosen) && (
          <button type="button" onClick={back} disabled={saving} className="flex items-center gap-1 self-start text-sm text-cyan-400 hover:underline">
            <ArrowLeft className="h-4 w-4" />
            Volver
          </button>
        )}

        {chosen ? (
          <div className="space-y-4">
            <div className="space-y-1 rounded-lg border border-cyan-500/20 bg-cyan-500/10 p-4">
              <p className="font-semibold text-foreground">{chosen.baseName ?? chosen.name}</p>
              <p className="text-sm text-muted-foreground">
                {[chosen.category, chosen.color, chosen.size && `Talle ${chosen.size}`].filter(Boolean).join(" · ")}
              </p>
              <p className="text-sm text-cyan-400">{formatCurrency(chosen.price)}</p>
            </div>
            {chosen.barcode && (
              <p className="text-sm text-amber-400">Este producto ya tiene el código {chosen.barcode}. Si seguís, se reemplaza por el nuevo.</p>
            )}
            {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
            <Button onClick={save} disabled={saving} className="w-full gap-2 bg-cyan-500 font-semibold text-black hover:bg-cyan-400">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Barcode className="h-4 w-4" />}
              {chosen.barcode ? "Reemplazar código" : "Asociar código"}
            </Button>
          </div>
        ) : group ? (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
            <p className="font-semibold text-foreground">{group.name}</p>
            {byColor(group.variants).map(({ color, variants }) => (
              <div key={color}>
                <p className="mb-2 text-sm font-medium text-foreground">{color}</p>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setChosen(v)}
                      className="rounded-lg border border-cyan-500/30 p-2 text-center hover:bg-cyan-500/15"
                    >
                      <span className="block font-bold text-foreground">{v.size || "Sin talle"}</span>
                      <span className="block text-xs text-muted-foreground">{v.barcode ? "Ya tiene código" : `${v.stock} un.`}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nombre, marca, color, talle o código de la etiqueta"
              aria-label="Buscar producto"
              className="border-cyan-500/20 bg-background text-foreground"
            />
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
              {results.slice(0, MAX).map((r) => {
                const many = isGroup(r)
                return (
                  <button
                    key={many ? r.key : r.id}
                    type="button"
                    onClick={() => (many ? setGroup(siblingsOf(r, products)) : setChosen(r))}
                    className="flex w-full items-center gap-3 rounded-lg border border-cyan-500/10 p-2 text-left hover:bg-cyan-500/10"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded bg-white/5">
                      {r.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={r.imageUrl} alt="" className="h-full w-full object-contain" />
                      ) : (
                        <Shirt className="h-5 w-5 text-muted-foreground" />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-medium text-foreground">{r.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {many ? `${r.variants.length} variantes: elegí color y talle` : r.category}
                      </span>
                    </span>
                  </button>
                )
              })}
              {results.length > MAX && <p className="text-xs text-muted-foreground">Hay {results.length - MAX} más: agregá otra palabra.</p>}
              {query.trim() && results.length === 0 && <p className="text-sm text-muted-foreground">Ningún producto coincide con esa búsqueda.</p>}
            </div>
            <Button
              variant="outline"
              onClick={() => code && onCreateNew(code)}
              className="border-cyan-500/20 bg-transparent text-muted-foreground hover:text-foreground"
            >
              No está cargado: crear producto nuevo
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
