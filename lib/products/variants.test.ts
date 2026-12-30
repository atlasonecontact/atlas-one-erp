import { describe, expect, it } from "vitest"
import { byColor, displayName, findByArticleCode, groupForGrid, isGroup, lowStockLimit, scaleCashPrice, siblingsOf, type PosVariant } from "./variants"

const v = (id: string, over: Partial<PosVariant> = {}): PosVariant => ({
  id, name: `Zapatilla · ${id}`, baseName: "Zapatilla", category: "Calzado", price: 100, stock: 1, status: "active", parentCode: "0027", ...over,
})

describe("variantes", () => {
  it("agrupa por artículo y deja los productos de kiosco igual", () => {
    const kiosco = { id: "k", name: "Alfajor", category: "Golosinas", price: 1, stock: 5, status: "active" }
    const out = groupForGrid([v("a", { stock: -1 }), kiosco, v("b", { price: 120, stock: 3 })])
    expect(out).toHaveLength(2)
    expect(out[1]).toBe(kiosco)
    const g = out[0]
    expect(isGroup(g) && [g.stock, g.minPrice, g.maxPrice, g.variants.length]).toEqual([3, 100, 120, 2])
  })
  it("con una sola variante no agrupa", () => expect(isGroup(groupForGrid([v("a")])[0])).toBe(false))
  it("el selector muestra todos los talles aunque la búsqueda filtre", () => {
    const all = [v("a"), v("b"), v("c")]
    const g = groupForGrid(all.slice(0, 2))[0]
    expect(isGroup(g) && siblingsOf(g, all).variants).toHaveLength(3)
  })
  it("encuentra por código de artículo o de fabricante, con o sin ceros", () => {
    const all = [v("a", { manufacturerCode: "NM60" }), v("b", { parentCode: "0099" })]
    expect(findByArticleCode(all, "27").map((p) => p.id)).toEqual(["a"])
    expect(findByArticleCode(all, "nm60").map((p) => p.id)).toEqual(["a"])
    expect(findByArticleCode(all, "")).toEqual([])
  })
  it("ordena los talles dentro de cada color", () => {
    const out = byColor([v("1", { color: "Negro", size: "42" }), v("2", { color: "Negro", size: "37.5" }), v("3", { color: "Rojo", size: "M" })])
    expect(out.map((c) => [c.color, c.variants.map((x) => x.size)])).toEqual([["Negro", ["37.5", "42"]], ["Rojo", ["M"]]])
  })
  it("nombre, umbral de stock y precio contado", () => {
    expect(displayName({ name: "Remera", color: "Negro", size: "M" })).toBe("Remera · Negro · T. M")
    expect(displayName({ name: "Alfajor" })).toBe("Alfajor")
    expect([lowStockLimit({ size: "M" }), lowStockLimit({})]).toEqual([1, 10])
    expect([scaleCashPrice(890, 1000, 1200), scaleCashPrice(null, 1000, 1200)]).toEqual([1068, null])
  })
})
