import { describe, expect, it } from "vitest"
import { applyEmployeeDiscount, clampDiscountPct } from "./employee-consumption"

describe("employee-consumption", () => {
  it("aplica el % a cada precio y suma el total", () => {
    const r = applyEmployeeDiscount([{ unitPrice: 1000, quantity: 2 }, { unitPrice: 333.33, quantity: 1 }], 15)
    expect(r.items.map((i) => i.unitPrice)).toEqual([850, 283.33])
    expect(r.total).toBe(1983.33)
  })
  it("0% no cambia nada y valores raros se acotan", () => {
    expect(applyEmployeeDiscount([{ unitPrice: 500, quantity: 3 }], 0).total).toBe(1500)
    expect(clampDiscountPct("abc")).toBe(0)
    expect(clampDiscountPct(150)).toBe(100)
    expect(clampDiscountPct(-5)).toBe(0)
  })
})
