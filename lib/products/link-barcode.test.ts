import { describe, expect, it } from "vitest"
import { linkBarcode, searchVariants } from "./link-barcode"

const v = (id: string, x: object) => ({ id, name: id, category: "", price: 1, stock: 1, status: "active", ...x })
const all = [
  v("a", { baseName: "CALZADO ADIDAS GALAXY 8 W", color: "Verde", size: "38", parentCode: "0026500", manufacturerCode: "IH9790" }),
  v("b", { baseName: "CALZADO ADIDAS GALAXY 8 W", color: "Verde", size: "39", parentCode: "0026500", manufacturerCode: "IH9790" }),
  v("c", { baseName: "REMERA SONDER", color: "Negro", size: "M" }),
]
function db(taken: object[], updated: object[]) {
  const log: any[] = []
  const from = () => {
    let res: any = { data: taken, error: null }
    const q: any = { select: () => q, eq: () => q, neq: () => q, limit: () => q, update: (x: any) => (log.push(x), (res = { data: updated, error: null }), q), then: (a: any, b: any) => Promise.resolve(res).then(a, b) }
    return q
  }
  return { db: { from }, log }
}

describe("vincular código de barras", () => {
  it("busca por palabras sueltas, talle y código de fabricante", () => {
    expect(searchVariants(all, "galaxy verde 39").map((p) => p.id)).toEqual(["b"])
    expect(searchVariants(all, "ih9790")).toHaveLength(2)
    expect(searchVariants(all, " ")).toEqual([])
  })
  it("guarda el código limpio", async () => {
    const { db: d, log } = db([], [{ id: "a" }])
    expect(await linkBarcode(d, "k", "a", " 7791234567890 ")).toBeNull()
    expect(log[0].barcode).toBe("7791234567890")
  })
  it("no pisa un código que ya usa otro producto", async () => {
    const { db: d, log } = db([{ id: "c", name: "REMERA", color: "Negro", size: "M" }], [])
    expect(await linkBarcode(d, "k", "a", "779")).toContain("REMERA · Negro · M")
    expect(log).toHaveLength(0)
  })
  it("avisa si la base no actualizó nada", async () => {
    expect(await linkBarcode(db([], []).db, "k", "a", "779")).toContain("permiso")
  })
})
