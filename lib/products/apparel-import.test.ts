import { describe, expect, it } from "vitest"
import * as XLSX from "xlsx"
import {
  matchColumns,
  matchPhotos,
  parseAmount,
  parseApparelRows,
  pickSheet,
  suggestedPhotoName,
  toProductPayload,
  type ApparelField,
} from "./apparel-import"

const HEAD = [
  "Código producto", "SKU variante", "Nombre artículo", "Tipo", "Categoría", "Marca", "Modelo", "Género", "Color",
  "Talle", "Tipo de talle", "Stock", "Precio lista", "Precio contado", "Código fabricante", "Código catálogo",
  "Temporada", "Estado origen", "Observaciones", "Imagen",
]
const row = (over: Record<string, unknown> = {}) => {
  const base: Record<string, unknown> = {
    "Código producto": "0001", "SKU variante": "0001-NEGRO-M", "Nombre artículo": "REMERA PRUEBA", Tipo: "Remera",
    Categoría: "Indumentaria", Marca: "Marca", Modelo: "PRUEBA", Género: null, Color: "Negro", Talle: "M",
    "Tipo de talle": "Letra", Stock: 2, "Precio lista": 10000, "Precio contado": 8900, "Código fabricante": "FAB1",
    "Código catálogo": "1/14848", Temporada: "Todo El Año", "Estado origen": "OK", Observaciones: null, Imagen: null,
    ...over,
  }
  return HEAD.map((h) => base[h])
}

describe("importación de indumentaria", () => {
  it("reconoce las 20 columnas, cada una en su campo", () => {
    expect(matchColumns(HEAD).map((c) => c.field)).toEqual([
      "parent_code", "sku", "name", "subcategory", "category", "brand", "model", "gender", "color", "size", "size_type",
      "stock", "price", "cash_price", "manufacturer_code", "catalog_code", "season", "source_status", "import_notes", "image",
    ])
  })

  it("no confunde códigos ni precios entre sí, y conserva los ceros", () => {
    const [r] = parseApparelRows([HEAD, row()]).rows
    expect(r).toMatchObject({
      sku: "0001-NEGRO-M", parent_code: "0001", manufacturer_code: "FAB1", catalog_code: "1/14848", price: 10000, cash_price: 8900,
    })
  })

  it("elige la hoja principal y no la de revisión ni la de ayuda", () => {
    expect(
      pickSheet([
        { name: "LEEME", rows: [["Archivo limpio"], ["Fuente", "x"], ["a"], ["b"]] },
        { name: "REVISAR", rows: [HEAD, row()] },
        { name: "PRODUCTOS", rows: [HEAD, row(), row({ "SKU variante": "0001-NEGRO-L", Talle: "L" })] },
      ]),
    ).toBe("PRODUCTOS")
  })

  it("sin precio queda desactivado, nunca con un precio inventado", () => {
    const res = parseApparelRows([HEAD, row({ "Precio lista": null, "Precio contado": null })])
    expect(res.summary.withoutPrice).toBe(1)
    const p = toProductPayload(res.rows[0], { fields: new Set(), withExtras: true, isNew: true, updateStock: false })
    expect(p).toMatchObject({ price: 0, is_active: false, stock_quantity: 2 })
  })

  it("conserva el stock negativo y lo informa", () => {
    const res = parseApparelRows([HEAD, row({ Stock: -1 })])
    expect(res.rows[0].stock).toBe(-1)
    expect(res.summary.negativeStock).toBe(1)
  })

  it("no carga dos veces el mismo SKU", () => {
    const res = parseApparelRows([HEAD, row(), row()])
    expect(res.rows).toHaveLength(1)
    expect(res.errors[0]).toContain("ya está en la fila 2")
  })

  it("al reimportar no toca el stock ni borra columnas que el archivo no trae", () => {
    const [r] = parseApparelRows([HEAD, row()]).rows
    const fields = new Set<ApparelField>(["sku", "name", "price", "stock"])
    const keep = toProductPayload(r, { fields, withExtras: true, isNew: false, updateStock: false })
    expect(keep).toEqual({ sku: "0001-NEGRO-M", name: "REMERA PRUEBA", price: 10000 })
    expect(toProductPayload(r, { fields, withExtras: true, isNew: false, updateStock: true }).stock_quantity).toBe(2)
  })

  it("sin el script 246 no manda las columnas nuevas", () => {
    const [r] = parseApparelRows([HEAD, row()]).rows
    const p = toProductPayload(r, { fields: new Set(), withExtras: false, isNew: true, updateStock: false })
    expect(p).not.toHaveProperty("cash_price")
    expect(p).toHaveProperty("size", "M")
  })

  it("lee números argentinos", () => {
    expect(["$ 69.000", "61.410,50", "1,234.5", "8900", "", "abc", 5].map(parseAmount)).toEqual([69000, 61410.5, 1234.5, 8900, null, null, 5])
  })

  it("un CSV conserva los ceros del código y no convierte 1/12 en fecha", () => {
    const wb = XLSX.read('Código producto;SKU variante;Nombre artículo;Código catálogo\n0026238;0026238-A;X;1/12', { type: "string", raw: true })
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null })
    expect(parseApparelRows(rows).rows[0]).toMatchObject({ parent_code: "0026238", catalog_code: "1/12" })
  })

  it("separa links de nombres de archivo en Imagen", () => {
    const rows = parseApparelRows([
      HEAD,
      row({ Imagen: "https://x.com/a.jpg" }),
      row({ "SKU variante": "b", Imagen: "0001-NEGRO.jpg" }),
      row({ "SKU variante": "c", Imagen: "javascript:alert(1)" }),
    ]).rows
    expect(rows.map((r) => r.image_url)).toEqual(["https://x.com/a.jpg", null, null])
    expect(rows[1].image_file).toBe("0001-NEGRO.jpg")
  })
})

describe("costo", () => {
  const read = (header: string, value: unknown) =>
    parseApparelRows([["SKU variante", "Nombre artículo", header], ["0001-NEGRO-M", "REMERA", value]])
  it("reconoce los títulos habituales, también costo unitario", () => {
    for (const h of ["Costo", "Costo unitario", "COSTOS UNITARIOS", "Costo de la mercadería", "Precio de compra"]) {
      expect(read(h, "$ 1.500,50").rows[0].cost).toBe(1500.5)
    }
  })
  it("un costo vacío o en cero no borra el que ya está cargado", () => {
    for (const v of ["", 0]) {
      const { rows, columns } = read("Costo unitario", v)
      const fields = new Set(columns.flatMap((c) => (c.field ? [c.field] : [])))
      expect(toProductPayload(rows[0], { fields, withExtras: true, isNew: false, updateStock: false })).not.toHaveProperty("cost")
    }
  })
})

describe("fotos", () => {
  const products = [
    { id: "1", sku: "0001-NEGROBLANC-M", parent_code: "0001", color: "Negro/Blanco" },
    { id: "2", sku: "0001-NEGROBLANC-L", parent_code: "0001", color: "Negro/Blanco" },
    { id: "3", sku: "0001-ROJO-L", parent_code: "0001", color: "Rojo" },
  ]
  it("una foto por color sirve para todos sus talles", () => {
    expect(suggestedPhotoName(products[0])).toBe("0001-NEGRO-BLANCO.jpg")
    const { matches, unmatched } = matchPhotos(["0001-negro-blanco.PNG", "0001.jpg", "otra.jpg"], products)
    expect(matches.get("0001-negro-blanco.PNG")).toEqual(["1", "2"])
    expect(matches.get("0001.jpg")).toEqual(["3"])
    expect(unmatched).toEqual(["otra.jpg"])
  })
})
