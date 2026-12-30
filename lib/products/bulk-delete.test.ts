import { describe, expect, it } from "vitest"
import { deleteOrDeactivate } from "./bulk-delete"

function fakeDb(opts: { sold?: string[]; historyError?: boolean; blocked?: boolean }) {
  const log = { deleted: [] as string[], deactivated: [] as string[] }
  const from = (table: string) => {
    let op = "select"
    let ids: string[] = []
    const run = () => {
      if (table !== "products") {
        if (opts.historyError) return { data: null, error: { message: "sin permiso" } }
        const data = table === "sale_items" ? ids.filter((i) => opts.sold?.includes(i)).map((product_id) => ({ product_id })) : []
        return { data, error: null }
      }
      if (op === "delete" && opts.blocked) return { data: null, error: { code: "23503", message: "fk" } }
      log[op === "delete" ? "deleted" : "deactivated"].push(...ids)
      return { data: ids.map((id) => ({ id })), error: null }
    }
    const q: any = {
      select: () => q, order: () => q, range: () => q, eq: () => q,
      in: (_: string, v: string[]) => ((ids = v), q),
      delete: () => ((op = "delete"), q),
      update: () => ((op = "update"), q),
      then: (ok: any, ko: any) => Promise.resolve(run()).then(ok, ko),
    }
    return q
  }
  return { db: { from }, log }
}

describe("borrado masivo", () => {
  it("borra los que no tienen historial y desactiva los vendidos", async () => {
    const { db, log } = fakeDb({ sold: ["b"] })
    const r = await deleteOrDeactivate(db, "k", ["a", "b", "c"])
    expect([r.deleted, r.deactivated, r.failed]).toEqual([["a", "c"], ["b"], []])
    expect(log.deleted).not.toContain("b")
  })
  it("si no puede revisar el historial no borra nada", async () => {
    const { db, log } = fakeDb({ historyError: true })
    const r = await deleteOrDeactivate(db, "k", ["a"])
    expect([log.deleted, r.failed, r.error]).toEqual([[], ["a"], "sin permiso"])
  })
  it("si la base bloquea el borrado, desactiva", async () => {
    const r = await deleteOrDeactivate(fakeDb({ blocked: true }).db, "k", ["a"])
    expect([r.deleted, r.deactivated]).toEqual([[], ["a"]])
  })
  it("procesa todos los lotes", async () => {
    const r = await deleteOrDeactivate(fakeDb({}).db, "k", Array.from({ length: 1194 }, (_, i) => `p${i}`))
    expect(r.deleted).toHaveLength(1194)
  })
})
