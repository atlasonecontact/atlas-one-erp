import * as XLSX from "xlsx"
import { describe, expect, it } from "vitest"
import { buildExportRows, generateCSVExport, generateExcelExport } from "./file"
import { applyPriceRounding, calculateExportPrice, getExportableProducts, priceProducts, subcategoryKey, summarizePricing } from "./pricing"
import { buildExport } from "./products"
import { getTemplate, resolveColumns, revealsPricing, TEMPLATES } from "./templates"
import { DEFAULT_FILTERS, EMPTY_RULES, type ExportProduct, type PricingRules } from "./types"
import { validateExportTemplate } from "./validation"

const product = (over: Partial<ExportProduct> = {}): ExportProduct => ({
  id: "00000000-0000-4000-8000-000000000001",
  name: "Coca-Cola 500 ml",
  sku: "COCA-500",
  barcode: "7790895000997",
  description: null,
  brand: "Coca-Cola",
  category: "Bebidas",
  subcategory: "Gaseosas",
  line: null,
  supplier: "Distribuidora Norte",
  price: 1000,
  stock: 10,
  unit: "ml",
  image_url: null,
  is_active: true,
  ...over,
})

const rules = (over: Partial<PricingRules> = {}): PricingRules => ({ ...EMPTY_RULES, ...over })
const none = { method: "none" as const }

describe("jerarquía de reglas", () => {
  const p = product()
  it("sin reglas mantiene el precio original", () => {
    expect(calculateExportPrice(p, rules(), none)).toEqual({ percentage: 0, rule: "none", finalPrice: 1000 })
  })
  it("aplica el aumento general", () => {
    expect(calculateExportPrice(p, rules({ general: 25 }), none).finalPrice).toBe(1250)
  })
  it("categoría le gana a general (sin importar mayúsculas)", () => {
    const r = calculateExportPrice(p, rules({ general: 25, categories: { bebidas: 20 } }), none)
    expect(r).toMatchObject({ rule: "category", percentage: 20, finalPrice: 1200 })
  })
  it("subcategoría le gana a categoría", () => {
    const r = calculateExportPrice(
      p,
      rules({ general: 25, categories: { Bebidas: 20 }, subcategories: { [subcategoryKey("Bebidas", "Gaseosas")]: 15 } }),
      none,
    )
    expect(r).toMatchObject({ rule: "subcategory", finalPrice: 1150 })
  })
  it("producto le gana a todo", () => {
    const r = calculateExportPrice(
      p,
      rules({
        general: 25,
        categories: { Bebidas: 20 },
        subcategories: { [subcategoryKey("Bebidas", "Gaseosas")]: 15 },
        products: { [p.id]: 30 },
      }),
      none,
    )
    expect(r).toMatchObject({ rule: "product", finalPrice: 1300 })
  })
  it("un 0% explícito por producto es una regla válida (lo saca del aumento general)", () => {
    expect(calculateExportPrice(p, rules({ general: 25, products: { [p.id]: 0 } }), none)).toMatchObject({
      rule: "product",
      finalPrice: 1000,
    })
  })
  it("ignora porcentajes inválidos y cae a la regla siguiente", () => {
    expect(calculateExportPrice(p, rules({ general: 10, categories: { Bebidas: -5 } }), none).rule).toBe("general")
  })
})

describe("redondeo (después del aumento)", () => {
  it("ejemplo del spec: 1837 → 1900 con múltiplo de 100", () => {
    expect(applyPriceRounding(1837, { method: "ceil100" })).toBe(1900)
  })
  it("no sube un precio que ya es múltiplo (evita errores de coma flotante)", () => {
    expect(calculateExportPrice(product({ price: 1000 }), rules({ general: 25 }), { method: "ceil50" }).finalPrice).toBe(1250)
    expect(calculateExportPrice(product({ price: 1100 }), rules({ general: 10 }), { method: "ceil10" }).finalPrice).toBe(1210)
  })
  it("entero más cercano, múltiplos de 10 y personalizado", () => {
    expect(applyPriceRounding(1234.5, { method: "integer" })).toBe(1235)
    expect(applyPriceRounding(1231, { method: "ceil10" })).toBe(1240)
    expect(applyPriceRounding(1201, { method: "custom", value: 25 })).toBe(1225)
    expect(applyPriceRounding(1201.456, { method: "none" })).toBe(1201.46)
  })
})

describe("selección y resumen", () => {
  const catalog = [
    product({ id: "a", is_active: true, stock: 5 }),
    product({ id: "b", is_active: false }),
    product({ id: "c", stock: 0, category: "Snacks" }),
    product({ id: "d", brand: "Pepsi" }),
  ]
  it("filtra inactivos, sin stock, categorías, marcas y exclusiones manuales", () => {
    expect(getExportableProducts(catalog, DEFAULT_FILTERS).map((p) => p.id)).toEqual(["a", "c", "d"])
    expect(getExportableProducts(catalog, { ...DEFAULT_FILTERS, includeOutOfStock: false }).map((p) => p.id)).toEqual(["a", "d"])
    expect(getExportableProducts(catalog, { ...DEFAULT_FILTERS, brands: ["pepsi"] }).map((p) => p.id)).toEqual(["d"])
    expect(getExportableProducts(catalog, { ...DEFAULT_FILTERS, excludedProductIds: ["a"] }).map((p) => p.id)).toEqual(["c", "d"])
    expect(getExportableProducts(catalog, { ...DEFAULT_FILTERS, categories: ["Snacks"] }).map((p) => p.id)).toEqual(["c"])
  })
  it("uso propio nunca aplica reglas", () => {
    const priced = priceProducts([product()], "own", rules({ general: 50 }), none)
    expect(priced[0].finalPrice).toBe(1000)
  })
  it("resume modificados y diferencia total", () => {
    const priced = priceProducts(
      [product({ id: "a" }), product({ id: "b", category: "Snacks", subcategory: null })],
      "platform",
      rules({ categories: { Bebidas: 20 } }),
      none,
    )
    expect(summarizePricing(priced)).toMatchObject({ selected: 2, modified: 1, unmodified: 1, totalDifference: 200 })
  })
  it("no modifica el producto original (copia temporal)", () => {
    const original = product()
    priceProducts([original], "platform", rules({ general: 25 }), none)
    expect(original.price).toBe(1000)
  })
})

describe("validaciones", () => {
  const template = TEMPLATES.rappi
  const columns = resolveColumns(template, "platform", null, null)
  it("excluye precios inválidos y advierte faltantes y duplicados", () => {
    const priced = priceProducts(
      [
        product({ id: "1" }),
        product({ id: "2" }),
        product({ id: "3", price: 0 }),
        product({ id: "4", price: Number.NaN }),
        product({ id: "5", barcode: null, category: null }),
      ],
      "platform",
      rules(),
      none,
    )
    const v = validateExportTemplate(priced, template, columns)
    expect(v.valid.map((p) => p.id)).toEqual(["1", "2", "5"])
    expect(v.excluded.map((e) => e.type)).toEqual(["invalid_price", "invalid_price"])
    const types = v.warnings.map((w) => `${w.productId}:${w.type}`)
    expect(types).toContain("1:duplicate_barcode")
    expect(types).toContain("5:missing_barcode")
    expect(types).toContain("5:missing_category")
  })
})

describe("archivo comercial", () => {
  const catalog = [product(), product({ id: "x", name: "Red Bull 250 ml", barcode: "9002490100070", price: 2000 })]
  const build = buildExport(catalog, {
    mode: "platform",
    platform: "rappi",
    rules: rules({ general: 25 }),
    rounding: { method: "ceil100" },
    filters: DEFAULT_FILTERS,
    columns: ["name", "barcode", "price", "supplier"],
    columnHeaders: { price: "Precio con recargo" },
  })

  it("no incluye proveedor ni encabezados que delaten el ajuste", () => {
    const headers = build.columns.map((c) => c.header)
    expect(build.columns.map((c) => c.key)).not.toContain("supplier")
    expect(headers.some(revealsPricing)).toBe(false)
    expect(headers).toEqual(["EAN", "Nombre", "Precio"])
  })

  it("el precio del archivo es el final y no hay rastros del porcentaje", () => {
    const rows = buildExportRows(build.validation.valid, build.columns)
    expect(rows[0]).toEqual({ EAN: "7790895000997", Nombre: "Coca-Cola 500 ml", Precio: 1300 })

    const buffer = generateExcelExport(rows, build.columns.map((c) => c.header))
    const wb = XLSX.read(buffer, { type: "buffer", cellFormula: true })
    expect(wb.SheetNames).toEqual(["Productos"])
    const ws = wb.Sheets.Productos
    const cells = Object.keys(ws).filter((k) => !k.startsWith("!"))
    expect(cells.some((k) => (ws[k] as XLSX.CellObject).f)).toBe(false) // sin fórmulas
    expect(cells.some((k) => (ws[k] as XLSX.CellObject).c)).toBe(false) // sin comentarios
    const text = JSON.stringify(XLSX.utils.sheet_to_json(ws)) + JSON.stringify(wb.Props ?? {})
    expect(text).not.toMatch(/aumento|recargo|markup|margen|porcentaje|%|:25\b|0\.25/i)
    // Solo las 3 columnas pedidas, ninguna extra.
    expect(Object.keys(XLSX.utils.sheet_to_json<Record<string, unknown>>(ws)[0])).toEqual(["EAN", "Nombre", "Precio"])
  })

  it("CSV con BOM, comillas escapadas y precios numéricos", () => {
    const csv = generateCSVExport([{ Nombre: 'Alfajor "triple", choco', Precio: 920 }], ["Nombre", "Precio"])
    expect(csv).toBe('﻿Nombre,Precio\r\n"Alfajor ""triple"", choco",920')
  })

  it("uso propio puede incluir proveedor", () => {
    const cols = resolveColumns(getTemplate("own", null), "own", ["name", "supplier", "price"], null)
    expect(cols.map((c) => c.key)).toEqual(["name", "supplier", "price"])
  })
})
