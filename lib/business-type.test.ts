import { describe, expect, it } from "vitest"
import { normalizeBusinessType, sortSizes, variantLabel, variantSku } from "./business-type"

describe("business-type", () => {
  it("ordena talles de letra y número", () => {
    expect(sortSizes(["XL", "40", "S", "38.5", "M", "Único", "36"])).toEqual(["S", "M", "XL", "36", "38.5", "40", "Único"])
  })
  it("cualquier valor desconocido es kiosco", () => {
    expect(normalizeBusinessType(undefined)).toBe("kiosco")
    expect(normalizeBusinessType("indumentaria")).toBe("indumentaria")
  })
  it("arma etiqueta y SKU de variante", () => {
    expect(variantLabel({ color: "Negro", size: "M" })).toBe("Negro · T. M")
    expect(variantLabel({})).toBe("")
    expect(variantSku("0027035", "Azul/Blanco", "38.5")).toBe("0027035-AZULBLANCO-38.5")
  })
})
