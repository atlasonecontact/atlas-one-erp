"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangle, CheckCircle, Download, FileSpreadsheet, ImageIcon, Loader2, Upload, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { createClient } from "@/lib/supabase/client"
import { fetchAllRows } from "@/lib/supabase/fetch-all"
import { shrinkPhoto } from "@/lib/products/shrink-photo"
import {
  EXTRA_FIELDS,
  FIELD_LABELS,
  findHeaderRow,
  matchPhotos,
  parseApparelRows,
  pickSheet,
  toProductPayload,
  type ApparelField,
  type PhotoTarget,
} from "@/lib/products/apparel-import"
import { displayName } from "@/lib/products/variants"
import { formatCurrency } from "@/lib/utils/currency"

interface Props {
  open: boolean
  onClose: () => void
  kioskoId: string | null
  /** Se llama cuando cambió algo en la base, para refrescar la lista. */
  onDone: () => void | Promise<void>
}

interface SheetData {
  name: string
  rows: unknown[][]
}

interface Result {
  created: number
  updated: number
  photos: number
  failed: string[]
  warnings: string[]
}

const chunk = <T,>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

const TEMPLATE_HEADERS = [
  "Código producto", "SKU variante", "Nombre artículo", "Tipo", "Categoría", "Marca", "Modelo", "Género", "Color", "Talle",
  "Tipo de talle", "Stock", "Costo unitario", "Precio lista", "Precio contado", "Código fabricante", "Código catálogo", "Temporada",
  "Estado origen", "Observaciones", "Imagen",
]

async function readWorkbook(file: File): Promise<SheetData[]> {
  const XLSX = await import("xlsx")
  const buffer = await file.arrayBuffer()
  let wb: import("xlsx").WorkBook
  if (/\.csv$/i.test(file.name)) {
    let text: string
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer)
    } catch {
      text = new TextDecoder("windows-1252").decode(buffer) // CSV guardado por Excel en español
    }
    // raw: todo como texto, para no perder los ceros de "0026238" ni volver fecha "1/12".
    wb = XLSX.read(text, { type: "string", raw: true })
  } else {
    wb = XLSX.read(buffer, { type: "array" })
  }
  return wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true }),
  }))
}

// Importador para tiendas de ropa/calzado: Excel o CSV + fotos.
export function ApparelImportModal({ open, onClose, kioskoId, onDone }: Props) {
  const supabase = useMemo(() => createClient(), [])
  const [fileName, setFileName] = useState("")
  const [sheets, setSheets] = useState<SheetData[]>([])
  const [sheetName, setSheetName] = useState("")
  const [photos, setPhotos] = useState<File[]>([])
  const [updateStock, setUpdateStock] = useState(false)
  const [extrasReady, setExtrasReady] = useState<boolean | null>(null)
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [result, setResult] = useState<Result | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const photosRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setFileName("")
    setSheets([])
    setSheetName("")
    setPhotos([])
    setUpdateStock(false)
    setBusy("")
    setError("")
    setResult(null)
    // ¿Está corrido el script 246? Si no, se importa igual y se avisa qué no se guarda.
    supabase
      .from("products")
      .select(EXTRA_FIELDS.join(","))
      .limit(1)
      .then(({ error }: { error: any }) => setExtrasReady(!error))
  }, [open, supabase])

  const parsed = useMemo(() => {
    const sheet = sheets.find((s) => s.name === sheetName)
    return sheet ? parseApparelRows(sheet.rows) : null
  }, [sheets, sheetName])

  const usableSheets = useMemo(() => sheets.filter((s) => findHeaderRow(s.rows) >= 0), [sheets])

  if (!open) return null

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    setError("")
    setResult(null)
    setBusy("Leyendo el archivo...")
    try {
      const data = await readWorkbook(file)
      const best = pickSheet(data)
      if (!best) throw new Error('No encontré los encabezados. Tiene que haber una columna "Nombre artículo" o "SKU variante".')
      setSheets(data)
      setSheetName(best)
      setFileName(file.name)
    } catch (e) {
      setSheets([])
      setSheetName("")
      setFileName("")
      setError(e instanceof Error ? e.message : "No se pudo leer el archivo")
    } finally {
      setBusy("")
    }
  }

  const downloadTemplate = async () => {
    const XLSX = await import("xlsx")
    const example = (sku: string, talle: string) => [
      "0001", sku, "REMERA EJEMPLO", "Remera", "Indumentaria", "Marca", "EJEMPLO", "Mujer", "Negro", talle, "Letra", 2, 11000, 20000,
      17800, "ABC123", "1/100", "Todo El Año", "OK", "", "0001-NEGRO.jpg",
    ]
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS, example("0001-NEGRO-S", "S"), example("0001-NEGRO-M", "M")])
    XLSX.utils.book_append_sheet(wb, ws, "PRODUCTOS_VARIANTES")
    XLSX.writeFile(wb, "plantilla_indumentaria_atlas.xlsx")
  }

  const loadExisting = async () => {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase.from("products").select("id, sku, parent_code, color").eq("kiosko_id", kioskoId!).order("id").range(from, to),
    )
    if (error) throw new Error(error.message)
    return data as { id: string; sku: string | null; parent_code: string | null; color: string | null }[]
  }

  const importRows = async (out: Result) => {
    if (!parsed) return
    setBusy("Comparando con lo que ya está cargado...")
    const known = new Set((await loadExisting()).map((p) => p.sku).filter(Boolean))
    const fields = new Set(parsed.columns.map((c) => c.field).filter((f): f is ApparelField => !!f))
    const withExtras = extrasReady === true
    const fresh = parsed.rows.filter((r) => !known.has(r.sku))
    const existing = parsed.rows.filter((r) => known.has(r.sku))
    let done = 0
    const step = (n: number) => {
      done += n
      setBusy(`Cargando productos: ${done} de ${parsed.rows.length}`)
    }

    for (const batch of chunk(fresh, 100)) {
      const payload = batch.map((r) => ({
        ...toProductPayload(r, { fields, withExtras, isNew: true, updateStock }),
        // Todas las filas de un insert múltiple tienen que traer las mismas columnas.
        image_url: r.image_url,
        kiosko_id: kioskoId,
      }))
      const { data, error } = await supabase.from("products").insert(payload).select("id")
      if (error) out.failed.push(`Filas ${batch[0].rowNumber} a ${batch[batch.length - 1].rowNumber}: ${error.message}`)
      else out.created += data?.length ?? 0
      step(batch.length)
    }

    // De a uno: sólo se pisan las columnas que trae el archivo.
    for (const batch of chunk(existing, 15)) {
      await Promise.all(
        batch.map(async (r) => {
          const { data, error } = await supabase
            .from("products")
            .update({
              ...toProductPayload(r, { fields, withExtras, isNew: false, updateStock }),
              updated_at: new Date().toISOString(),
            })
            .eq("kiosko_id", kioskoId!)
            .eq("sku", r.sku)
            .select("id")
          if (error || !data?.length) out.failed.push(`Fila ${r.rowNumber} (${r.sku}): ${error?.message ?? "no se pudo actualizar"}`)
          else out.updated++
        }),
      )
      step(batch.length)
    }
  }

  const uploadPhotos = async (out: Result) => {
    if (photos.length === 0) return
    setBusy("Buscando a qué producto corresponde cada foto...")
    const fileOf = new Map((parsed?.rows ?? []).map((r) => [r.sku, r.image_file]))
    const targets: PhotoTarget[] = (await loadExisting()).map((p) => ({ ...p, image_file: p.sku ? fileOf.get(p.sku) : null }))
    const { matches, unmatched } = matchPhotos(photos.map((f) => f.name), targets)
    if (unmatched.length > 0) {
      out.warnings.push(`${unmatched.length} fotos no coinciden con ningún producto: ${unmatched.slice(0, 8).join(", ")}${unmatched.length > 8 ? "..." : ""}`)
    }

    let n = 0
    for (const batch of chunk([...matches], 3)) {
      await Promise.all(
        batch.map(async ([name, ids]) => {
          try {
            const { blob, ext } = await shrinkPhoto(photos.find((f) => f.name === name)!)
            const path = `${kioskoId}/import-${crypto.randomUUID()}.${ext}`
            const bucket = supabase.storage.from("product-images")
            const { error: upError } = await bucket.upload(path, blob, { contentType: blob.type })
            if (upError) throw upError
            const { error } = await supabase
              .from("products")
              .update({ image_url: bucket.getPublicUrl(path).data.publicUrl, updated_at: new Date().toISOString() })
              .eq("kiosko_id", kioskoId!)
              .in("id", ids)
            if (error) throw error
            out.photos++
          } catch (e: any) {
            out.failed.push(`Foto ${name}: ${e?.message ?? "no se pudo subir"}`)
          }
        }),
      )
      n += batch.length
      setBusy(`Subiendo fotos: ${n} de ${matches.size}`)
    }
  }

  const handleImport = async () => {
    if (!kioskoId || busy) return
    setError("")
    const out: Result = { created: 0, updated: 0, photos: 0, failed: [], warnings: [] }
    try {
      await importRows(out)
      await uploadPhotos(out)
    } catch (e) {
      out.failed.push(e instanceof Error ? e.message : "Se cortó la importación")
    }
    setResult(out)
    setBusy("")
    await onDone()
  }

  const s = parsed?.summary
  const ignored = parsed?.columns.filter((c) => !c.field) ?? []
  const missingExtras = extrasReady === false && parsed?.columns.some((c) => c.field && (EXTRA_FIELDS as readonly string[]).includes(c.field))
  const canImport = !busy && extrasReady !== null && ((parsed?.rows.length ?? 0) > 0 || photos.length > 0)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-cyan-500/20 bg-card">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-cyan-500/10 p-6">
          <div>
            <h2 className="text-xl font-bold text-foreground">Importar productos</h2>
            <p className="mt-1 text-sm text-muted-foreground">Excel o CSV, una fila por talle y color. También podés subir las fotos.</p>
          </div>
          <button onClick={onClose} disabled={!!busy} aria-label="Cerrar" className="text-muted-foreground hover:text-foreground disabled:opacity-40">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {result ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4">
                {result.failed.length ? <AlertTriangle className="h-6 w-6 shrink-0 text-yellow-400" /> : <CheckCircle className="h-6 w-6 shrink-0 text-green-400" />}
                <div className="text-sm text-foreground">
                  <p className="font-semibold">{result.failed.length ? "Terminó con problemas" : "Importación terminada"}</p>
                  <p className="mt-1 text-muted-foreground">
                    {result.created} productos nuevos · {result.updated} actualizados · {result.photos} fotos cargadas
                  </p>
                </div>
              </div>
              {[...result.failed, ...result.warnings].slice(0, 30).map((m, i) => (
                <p key={i} className="text-sm text-yellow-400">{m}</p>
              ))}
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => fileRef.current?.click()}
                  className="rounded-xl border-2 border-dashed border-cyan-500/20 p-6 text-center transition-colors hover:border-cyan-500/40"
                >
                  <FileSpreadsheet className="mx-auto mb-2 h-8 w-8 text-cyan-400" />
                  <p className="break-words text-sm font-medium text-foreground">{fileName || "Elegir Excel o CSV"}</p>
                  <p className="mt-1 text-xs text-muted-foreground">.xlsx, .xls o .csv</p>
                </button>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => photosRef.current?.click()}
                  className="rounded-xl border-2 border-dashed border-cyan-500/20 p-6 text-center transition-colors hover:border-cyan-500/40"
                >
                  <ImageIcon className="mx-auto mb-2 h-8 w-8 text-cyan-400" />
                  <p className="text-sm font-medium text-foreground">{photos.length ? `${photos.length} fotos elegidas` : "Elegir fotos (opcional)"}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Nombre: código-color, por ejemplo 0001-NEGRO.jpg</p>
                </button>
              </div>
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = "" }} />
              <input ref={photosRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { setPhotos(Array.from(e.target.files ?? [])); e.target.value = "" }} />
              <button type="button" onClick={downloadTemplate} className="inline-flex items-center gap-2 text-sm text-cyan-400 hover:text-cyan-300">
                <Download className="h-4 w-4" /> Descargar plantilla de Excel
              </button>

              {error && <p className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-400">{error}</p>}

              {parsed && s && (
                <>
                  {usableSheets.length > 1 && (
                    <label className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      Hoja a importar
                      <select value={sheetName} onChange={(e) => setSheetName(e.target.value)} className="h-9 rounded-md border border-cyan-500/20 bg-card px-2 text-foreground">
                        {usableSheets.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
                      </select>
                    </label>
                  )}

                  <div className="grid grid-cols-3 gap-3">
                    {[["Artículos", s.articles], ["Variantes", s.variants], ["Unidades", s.units]].map(([label, n]) => (
                      <div key={label} className="rounded-lg border border-cyan-500/10 bg-white/5 p-3">
                        <p className="text-xs text-muted-foreground">{label}</p>
                        <p className="text-xl font-bold text-foreground">{Number(n).toLocaleString("es-AR")}</p>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1 text-sm text-yellow-400">
                    {s.withoutPrice > 0 && <p>{s.withoutPrice} sin precio: los nuevos se cargan desactivados hasta que les pongas precio.</p>}
                    {s.negativeStock > 0 && <p>{s.negativeStock} con stock negativo: se cargan como vienen, conviene contarlos.</p>}
                    {s.withoutSize > 0 && <p>{s.withoutSize} sin talle: se cargan sin talle.</p>}
                    {ignored.length > 0 && <p>Columnas que no se usan: {ignored.map((c) => c.header).join(", ")}.</p>}
                    {missingExtras && (
                      <p>
                        Falta correr el script 246 en Supabase. Si importás ahora no se guardan:{" "}
                        {parsed.columns.filter((c) => c.field && (EXTRA_FIELDS as readonly string[]).includes(c.field)).map((c) => c.header).join(", ")}.
                      </p>
                    )}
                    {parsed.errors.slice(0, 10).map((m) => <p key={m}>{m}</p>)}
                    {parsed.errors.length > 10 && <p>Y {parsed.errors.length - 10} avisos más.</p>}
                  </div>

                  <details className="rounded-lg border border-cyan-500/10 p-3 text-sm">
                    <summary className="cursor-pointer text-foreground">Cómo se lee cada columna</summary>
                    <ul className="mt-3 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                      {parsed.columns.map((c) => (
                        <li key={c.index} className="flex justify-between gap-3 text-muted-foreground">
                          <span>{c.header}</span>
                          <span className={c.field ? "text-right text-foreground" : "text-yellow-400"}>{c.field ? FIELD_LABELS[c.field] : "No se usa"}</span>
                        </li>
                      ))}
                    </ul>
                  </details>

                  <div className="overflow-x-auto rounded-lg border border-cyan-500/10">
                    <table className="w-full text-left text-sm">
                      <thead className="text-xs text-muted-foreground">
                        <tr>{["SKU", "Producto", "Marca", "Stock", "Lista", "Contado"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {parsed.rows.slice(0, 8).map((r) => (
                          <tr key={r.sku} className="border-t border-cyan-500/5 text-foreground">
                            <td className="px-3 py-2 font-mono text-xs">{r.sku}</td>
                            <td className="px-3 py-2">{displayName(r)}</td>
                            <td className="px-3 py-2">{r.brand ?? "-"}</td>
                            <td className="px-3 py-2">{r.stock}</td>
                            <td className="px-3 py-2">{r.price === null ? "-" : formatCurrency(r.price)}</td>
                            <td className="px-3 py-2">{r.cash_price === null ? "-" : formatCurrency(r.cash_price)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <label className="flex items-start gap-2 text-sm text-foreground">
                    <input type="checkbox" checked={updateStock} onChange={(e) => setUpdateStock(e.target.checked)} className="mt-1" />
                    <span>
                      Reemplazar también el stock de los productos que ya están cargados
                      <span className="block text-xs text-muted-foreground">Dejalo sin marcar si ya vendiste desde la última carga: si no, se pierden esos descuentos.</span>
                    </span>
                  </label>
                </>
              )}
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-3 border-t border-cyan-500/10 p-4">
          {busy && (
            <span className="mr-auto flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="h-4 w-4 animate-spin" /> {busy}
            </span>
          )}
          <Button variant="outline" onClick={onClose} disabled={!!busy} className="border-cyan-500/20 bg-transparent text-muted-foreground">
            {result ? "Cerrar" : "Cancelar"}
          </Button>
          {!result && (
            <Button onClick={handleImport} disabled={!canImport} className="gap-2 bg-cyan-500 font-semibold text-black hover:bg-cyan-400">
              <Upload className="h-4 w-4" />
              {parsed ? `Importar ${parsed.rows.length} productos` : "Subir fotos"}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
