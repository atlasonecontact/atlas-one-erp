import { describe, expect, it } from "vitest"
import { applyCost, sameArticle, searchProducts, similarProducts } from "./similar"

const p = (id: string, name: string, extra = {}) => ({ id, name, ...extra })
const ids = (l: { id: string }[]) => l.map((x) => x.id)

describe("a qué productos aplicar el costo", () => {
  it("ropa: mismo código de artículo, aunque otro se llame igual", () => {
    const all = [p("1", "REMERA", { parent_code: "0001" }), p("2", "REMERA", { parent_code: "0001" }), p("3", "REMERA", { parent_code: "0002" }), p("4", "REMERA")]
    expect(ids(sameArticle(all[0], all))).toEqual(["2"])
    expect(ids(sameArticle(all[3], all))).toEqual([])
  })
  it("ropa sin código: mismo nombre y marca", () => {
    const all = [p("1", "Buzo", { brand: "A" }), p("2", "BUZO", { brand: "a" }), p("3", "Buzo", { brand: "B" })]
    expect(ids(sameArticle(all[0], all))).toEqual(["2"])
  })
  it("kiosco: sugiere los sabores, no cualquier cosa de la marca", () => {
    const all = [
      p("1", "Alfajor Jorgito Chocolate 50g", { brand: "Jorgito" }),
      p("2", "Alfajor Jorgito Blanco 50g", { brand: "Jorgito" }),
      p("3", "Jorgito Conitos x6", { brand: "Jorgito" }),
      p("4", "Coca-Cola 500ml", { brand: "Coca-Cola" }),
    ]
    expect(ids(similarProducts(all[0], all))).toEqual(["2"])
    expect(ids(searchProducts("coca 500", all))).toEqual(["4"])
    expect(searchProducts("  ", all)).toEqual([])
  })
  it("guarda por tandas y corta si hay error", async () => {
    const calls: string[][] = []
    const db = (failAt: number) => ({ from: () => { const q: any = { update: () => q, eq: () => q, in: (_: string, v: string[]) => (calls.push(v), q), select: async () => calls.length === failAt ? { data: null, error: { message: "x" } } : { data: calls.at(-1)!.map((id) => ({ id })), error: null } }; return q } })
    const many = Array.from({ length: 230 }, (_, i) => `p${i}`)
    expect((await applyCost(db(0), "k", many, 5)).updated).toHaveLength(230)
    expect(calls.map((c) => c.length)).toEqual([100, 100, 30])
    calls.length = 0
    expect(await applyCost(db(2), "k", many, 5)).toMatchObject({ error: "x", updated: many.slice(0, 100) })
  })
})
