/** Etiquetas con código de barras para imprimir en hojas A4. Sin dependencias del navegador. */

export interface LabelItem {
  name: string
  color?: string
  size?: string
  price?: number | null
  code: string
}

export interface SheetFormat {
  id: string
  label: string
  cols: number
  rows: number
  /** Medidas en milímetros. */
  width: number
  height: number
  left: number
  top: number
  gapX: number
  /** Margen interno de cada etiqueta. En hojas sin borde cubre lo que la impresora no alcanza. */
  padY: number
  padX: number
}

export const SHEETS: SheetFormat[] = [
  { id: "24", label: "24 por hoja (70 × 37 mm)", cols: 3, rows: 8, width: 70, height: 37, left: 0, top: 0.5, gapX: 0, padY: 4.5, padX: 3.5 },
  { id: "21", label: "21 por hoja (63,5 × 38,1 mm)", cols: 3, rows: 7, width: 63.5, height: 38.1, left: 7.25, top: 15.15, gapX: 2.5, padY: 3, padX: 2.5 },
  { id: "65", label: "65 por hoja (38,1 × 21,2 mm)", cols: 5, rows: 13, width: 38.1, height: 21.2, left: 4.75, top: 10.7, gapX: 2.5, padY: 1.2, padX: 0.5 },
]

// ---------- Códigos ----------

export function ean13CheckDigit(first12: string): string {
  const sum = [...first12].reduce((a, d, i) => a + Number(d) * (i % 2 === 0 ? 1 : 3), 0)
  return String((10 - (sum % 10)) % 10)
}

export const isEan13 = (code: string) => /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === code[12]

/**
 * Código propio para prendas sin código de fábrica: EAN-13 que empieza con 2, el
 * rango reservado para uso interno de cada comercio (no choca con los de fábrica).
 */
export function newInternalCode(used: Set<string>, random: () => number = Math.random): string {
  for (;;) {
    const body = "2" + Array.from({ length: 11 }, () => Math.floor(random() * 10)).join("")
    const code = body + ean13CheckDigit(body)
    if (!used.has(code)) {
      used.add(code)
      return code
    }
  }
}

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"]
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"]
const invert = (s: string) => s.replace(/[01]/g, (b) => (b === "0" ? "1" : "0"))
const reverse = (s: string) => [...s].reverse().join("")

function ean13Modules(code: string): string {
  const parity = PARITY[Number(code[0])]
  const left = [...code.slice(1, 7)].map((d, i) => (parity[i] === "L" ? L[+d] : reverse(invert(L[+d])))).join("")
  const right = [...code.slice(7)].map((d) => invert(L[+d])).join("")
  return `101${left}01010${right}101`
}

// Anchos barra/espacio de los 106 símbolos de Code 128, más el de parada.
const C128 =
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112".split(" ")

function code128Modules(code: string): string | null {
  if (!code || !/^[\x20-\x7e]+$/.test(code)) return null
  const values = [104, ...[...code].map((c) => c.charCodeAt(0) - 32)]
  const check = values.reduce((a, v, i) => a + v * Math.max(1, i), 0) % 103
  return [...values, check, 106].map((v) => [...C128[v]].map((n, i) => (i % 2 ? "0" : "1").repeat(+n)).join("")).join("")
}

export interface Bars {
  modules: string
  /** Margen blanco obligatorio a cada lado, en módulos. */
  quiet: number
}

export function encodeBars(code: string): Bars | null {
  if (isEan13(code)) return { modules: ean13Modules(code), quiet: 11 }
  const modules = code128Modules(code)
  return modules ? { modules, quiet: 10 } : null
}

const PAD = 1.5
/** Barra más fina que una impresora común y un lector de mostrador resuelven sin problemas. */
const MIN_MODULE = 0.25
const MAX_MODULE = 0.38

/** Ancho de la barra fina en mm, o null si el código no entra legible en esa etiqueta. */
export function moduleWidth(code: string, sheet: SheetFormat): number | null {
  const bars = encodeBars(code)
  if (!bars) return null
  const w = (sheet.width - PAD * 2) / (bars.modules.length + bars.quiet * 2)
  return w < MIN_MODULE ? null : Math.min(w, MAX_MODULE)
}

// ---------- Hoja ----------

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function barsSvg(code: string, sheet: SheetFormat): string {
  const bars = encodeBars(code)
  const mod = moduleWidth(code, sheet)
  if (!bars || !mod) return ""
  const total = bars.modules.length + bars.quiet * 2
  let path = ""
  for (const m of bars.modules.matchAll(/1+/g)) path += `M${bars.quiet + m.index!} 0h${m[0].length}v1h-${m[0].length}z`
  return `<svg style="width:${(total * mod).toFixed(2)}mm" viewBox="0 0 ${total} 1" preserveAspectRatio="none" shape-rendering="crispEdges"><path d="${path}"/></svg>`
}

export interface SheetOptions {
  sheet: SheetFormat
  /** Etiquetas ya usadas de la primera hoja: se dejan en blanco. */
  skip: number
  cutLines: boolean
}

export function pageCount(labels: number, { sheet, skip }: SheetOptions): number {
  return labels === 0 ? 0 : Math.ceil((labels + skip) / (sheet.cols * sheet.rows))
}

/** Documento completo, listo para imprimir. */
export function buildLabelsHtml(items: LabelItem[], opts: SheetOptions): string {
  const { sheet, skip, cutLines } = opts
  const per = sheet.cols * sheet.rows
  const small = sheet.height < 30
  const pages: string[] = Array.from({ length: pageCount(items.length, opts) }, () => "")
  items.forEach((item, n) => {
    const slot = n + skip
    const i = slot % per
    const left = sheet.left + (i % sheet.cols) * (sheet.width + sheet.gapX)
    const top = sheet.top + Math.floor(i / sheet.cols) * sheet.height
    const variant = [item.color, item.size && `T. ${item.size}`].filter(Boolean).join(" · ")
    const price = item.price ? `$${Math.round(item.price).toLocaleString("es-AR")}` : ""
    pages[Math.floor(slot / per)] +=
      `<div class="l" style="left:${left.toFixed(2)}mm;top:${top.toFixed(2)}mm"><p class="n">${esc(item.name)}</p>` +
      `<p class="v"><span>${esc(variant)}</span><b>${price}</b></p>${barsSvg(item.code, sheet)}<p class="c">${esc(item.code)}</p></div>`
  })
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiquetas</title><style>
@page{size:A4 portrait;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{width:210mm;font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff}
section{position:relative;width:210mm;height:296.9mm;overflow:hidden;break-after:page}
section:last-child{break-after:auto}
.l{position:absolute;width:${sheet.width}mm;height:${sheet.height}mm;padding:${sheet.padY}mm ${PAD}mm;display:flex;flex-direction:column;align-items:center;overflow:hidden${cutLines ? ";outline:.1mm dashed #999" : ""}}
.n{width:100%;padding:0 ${sheet.padX}mm;font-size:${small ? 5.5 : 8}pt;line-height:1.15;text-align:center;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${small ? 1 : 2};flex-shrink:0}
.v{width:100%;padding:0 ${sheet.padX}mm;display:flex;justify-content:space-between;gap:1mm;font-size:${small ? 6 : 9.5}pt;font-weight:700;line-height:1.25;white-space:nowrap;flex-shrink:0;margin-bottom:${small ? 0.4 : 1}mm}
.v span{overflow:hidden;text-overflow:ellipsis}
svg{display:block;flex:1;min-height:0}
.c{font-size:${small ? 5.5 : 7.5}pt;line-height:1.2;letter-spacing:.2mm;flex-shrink:0}
</style></head><body>${pages.map((p) => `<section>${p}</section>`).join("")}</body></html>`
}

// ---------- Guardar los códigos nuevos ----------

/** Guarda un código por producto, sólo si todavía no tiene. Devuelve los que quedaron guardados. */
export async function saveNewCodes(
  supabase: any,
  kioskoId: string,
  codes: Map<string, string>,
  onProgress?: (done: number) => void,
): Promise<{ saved: Map<string, string>; error: string | null }> {
  const saved = new Map<string, string>()
  let error: string | null = null
  const queue = [...codes]
  let done = 0
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [id, barcode] = next
      try {
        const { data, error: e } = await supabase
          .from("products")
          .update({ barcode, updated_at: new Date().toISOString() })
          .eq("id", id)
          .eq("kiosko_id", kioskoId)
          // Si mientras tanto alguien le asoció el código de fábrica, no se pisa.
          .or("barcode.is.null,barcode.eq.")
          .select("id")
        if (e) error ??= e.message
        else if (data?.length) saved.set(id, barcode)
      } catch (e) {
        error ??= e instanceof Error ? e.message : "Se cortó la conexión"
      }
      onProgress?.(++done)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  return { saved, error }
}
