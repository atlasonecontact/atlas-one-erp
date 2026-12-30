"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

interface Props {
  open: boolean
  count: number
  total: number
  /** Cuántos van procesados; null si no está borrando. */
  progress: number | null
  onClose: () => void
  onConfirm: () => void
}

const WORD = "BORRAR"

export function BulkDeleteDialog({ open, count, total, progress, onClose, onConfirm }: Props) {
  const [typed, setTyped] = useState("")
  useEffect(() => {
    if (open) setTyped("")
  }, [open])
  const busy = progress !== null
  const ready = typed.trim().toUpperCase() === WORD && !busy

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="border-red-500/30 bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-foreground">
            {count === total ? `Borrar los ${count} productos` : `Borrar ${count} producto${count === 1 ? "" : "s"}`}
          </DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (ready) onConfirm()
          }}
        >
          <p className="text-sm text-muted-foreground">
            No se puede deshacer. Los que tengan ventas, compras o pedidos no se borran: quedan desactivados, para no perder ese historial.
          </p>
          <label className="block space-y-2 text-sm text-foreground">
            <span>Escribí {WORD} para confirmar</span>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} disabled={busy} autoFocus autoComplete="off" />
          </label>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy} className="bg-transparent">
              Cancelar
            </Button>
            <Button type="submit" disabled={!ready} className="gap-2 bg-red-500 text-white hover:bg-red-600">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {busy ? `Procesando ${progress} de ${count}` : "Borrar"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
