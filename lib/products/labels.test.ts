import { describe, expect, it } from "vitest"
import { buildLabelsHtml, encodeBars, isEan13, moduleWidth, newInternalCode, pageCount, saveNewCodes, SHEETS } from "./labels"

describe("etiquetas", () => {
  it("valida y codifica EAN-13 (ejemplo de la norma)", () => {
    expect(isEan13("5901234123457")).toBe(true)
    expect(isEan13("5901234123456")).toBe(false)
    expect(encodeBars("5901234123457")!.modules).toBe(
      "10100010110100111011001100100110111101001110101010110011011011001000010101110010011101000100101",
    )
  })
  it("genera códigos internos válidos y sin repetir", () => {
    const used = new Set<string>()
    const codes = Array.from({ length: 2000 }, () => newInternalCode(used))
    expect(new Set(codes).size).toBe(2000)
    expect(codes.every((c) => isEan13(c) && c.startsWith("2"))).toBe(true)
  })
  it("un código interno entra en todas las hojas; un SKU largo no", () => {
    for (const s of SHEETS) expect(moduleWidth("2000000000008", s)).not.toBeNull()
    for (const s of SHEETS) expect(moduleWidth("0024922-NEGROLILAR-36.5", s)).toBeNull()
  })
  it("las hojas entran en una A4", () => {
    for (const s of SHEETS) {
      expect(s.left + s.cols * s.width + (s.cols - 1) * s.gapX).toBeLessThanOrEqual(210)
      expect(s.top + s.rows * s.height).toBeLessThanOrEqual(297)
    }
  })
  it("respeta las etiquetas ya usadas y no deja pasar HTML", () => {
    const opts = { sheet: SHEETS[0], skip: 23, cutLines: false }
    expect(pageCount(2, opts)).toBe(2)
    const html = buildLabelsHtml([{ name: "<img src=x>", code: "2000000000008" }, { name: "B", code: "2000000000008" }], opts)
    expect(html).not.toContain("<img")
    expect(html.match(/<section>/g)).toHaveLength(2)
  })
  it("sólo da por guardados los que la base actualizó", async () => {
    const from = () => {
      let id = ""
      const q: any = { update: () => q, or: () => q, select: () => q, eq: (c: string, v: string) => (c === "id" && (id = v), q), then: (a: any, b: any) => Promise.resolve({ data: id === "b" ? [] : [{ id }], error: null }).then(a, b) }
      return q
    }
    const r = await saveNewCodes({ from }, "k", new Map([["a", "1"], ["b", "2"], ["c", "3"]]))
    expect([...r.saved.keys()].sort()).toEqual(["a", "c"])
  })
})
