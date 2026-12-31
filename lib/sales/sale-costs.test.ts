import { describe, expect, it } from "vitest"
import { costsBySale, fetchSaleCosts, saleProfit, summarizeProfit } from "./sale-costs"

const costs = costsBySale([
  { sale_id: "a", quantity: 2, cost_price: 100, products: { cost: 999 } },
  { sale_id: "a", quantity: 1, cost_price: null, products: { cost: 50 } },
  { sale_id: "b", quantity: 1, cost_price: 30 },
  { sale_id: "b", quantity: 1, cost_price: null, product_name: "Media", products: { cost: 0 } },
  { sale_id: "c", quantity: 1, cost_price: 500 },
])

describe("costo y ganancia por venta", () => {
  it("usa el costo congelado y, si falta, el actual", () => {
    expect(saleProfit(400, costs.get("a"))).toBe(150)
  })
  it("sin algún costo no inventa la ganancia", () => {
    expect(costs.get("b")!.missing).toEqual(["Media"])
    expect(saleProfit(400, costs.get("b"))).toBeNull()
    expect(saleProfit(400, undefined)).toBeNull()
  })
  it("los totales dejan afuera anuladas y ventas sin costo, y admiten pérdida", () => {
    const sales = [
      { id: "a", total_amount: 400, status: "completed" },
      { id: "b", total_amount: 400, status: "completed" },
      { id: "c", total_amount: 450, status: "completed" },
      { id: "a", total_amount: 400, status: "cancelled" },
    ]
    expect(summarizeProfit(sales, costs)).toEqual({ cost: 750, profit: 100, withoutCost: 1 })
  })
  it("trae todas las ventas aunque sean muchas, y avisa si falla", async () => {
    const db = (error: any) => ({ from: () => {
      let ids: string[] = []
      const q: any = { select: () => q, in: (_: string, v: string[]) => ((ids = v), q), order: () => q, range: () => q, then: (a: any, b: any) => Promise.resolve({ data: error ? null : ids.map((sale_id) => ({ sale_id, quantity: 1, cost_price: 1 })), error }).then(a, b) }
      return q
    } })
    const ids = Array.from({ length: 950 }, (_, i) => `s${i}`)
    expect((await fetchSaleCosts(db(null), ids)).size).toBe(950)
    await expect(fetchSaleCosts(db({ message: "x" }), ids)).rejects.toBeTruthy()
  })
})
