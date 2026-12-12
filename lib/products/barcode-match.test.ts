import { describe, expect, it } from "vitest"
import { barcodesMatch, findByCode, normalizeBarcode } from "./barcode-match"

describe("barcode-match", () => {
  it("ignora espacios y ceros a la izquierda", () => {
    expect(normalizeBarcode(" 7790001234567 ")).toBe("7790001234567")
    expect(barcodesMatch("012345678905", "12345678905")).toBe(true)
    expect(barcodesMatch("0012345678905", "012345678905")).toBe(true)
    expect(barcodesMatch("7790001234567 ", "7790001234567")).toBe(true)
  })
  it("no hace coincidir vacíos ni códigos distintos", () => {
    expect(barcodesMatch("", "")).toBe(false)
    expect(barcodesMatch(null, undefined)).toBe(false)
    expect(barcodesMatch("123", "1234")).toBe(false)
  })
  it("findByCode prefiere la coincidencia exacta", () => {
    const list = [
      { id: "a", barcode: "0123456" },
      { id: "b", barcode: "123456" },
      { id: "c", barcode: "7790001234567 ", sku: null },
    ]
    expect(findByCode(list, "123456")?.id).toBe("b")
    expect(findByCode(list, "7790001234567")?.id).toBe("c")
    expect(findByCode(list, "999")).toBeUndefined()
  })
})
