import { fetchAllRows } from "@/lib/supabase/fetch-all"
import { formatCurrency } from "@/lib/utils/currency"

export interface SaleCost {
  /** Costo de los productos con costo cargado. */
  cost: number
  /** Productos de la venta sin costo cargado: con alguno, la ganancia no se puede saber. */
  missing: string[]
}

export const NO_COST = "Sin costo"

export const formatProfit = (n: number) => (n < 0 ? `-${formatCurrency(-n)}` : formatCurrency(n))

/** Costo de un renglón de venta, o null si el producto no tiene costo cargado. */
export function lineCost(r: any): number | null {
  const unit = Number(r.cost_price ?? r.products?.cost ?? 0) || 0
  return unit > 0 ? unit * (Number(r.quantity) || 0) : null
}

/** Suma el costo por venta. Usa el costo congelado al vender y, si no quedó guardado, el actual (igual que Estadísticas). */
export function costsBySale(rows: any[]): Map<string, SaleCost> {
  const out = new Map<string, SaleCost>()
  for (const r of rows) {
    const entry = out.get(r.sale_id) ?? { cost: 0, missing: [] }
    const cost = lineCost(r)
    if (cost !== null) entry.cost += cost
    else entry.missing.push(r.product_name || r.products?.name || "Producto")
    out.set(r.sale_id, entry)
  }
  return out
}

/** Ganancia bruta (lo cobrado menos el costo), o null si falta algún costo. */
export function saleProfit(total: number, cost: SaleCost | undefined): number | null {
  return cost && cost.missing.length === 0 ? total - cost.cost : null
}

export interface ProfitSummary {
  cost: number
  profit: number
  /** Ventas que no entran en la cuenta porque les falta el costo de algún producto. */
  withoutCost: number
}

/** Totales de las ventas completadas. Costo y ganancia salen de las mismas ventas. */
export function summarizeProfit(sales: { id: string; total_amount: number; status: string }[], costs: Map<string, SaleCost>): ProfitSummary {
  const out: ProfitSummary = { cost: 0, profit: 0, withoutCost: 0 }
  for (const s of sales) {
    if (s.status !== "completed") continue
    const cost = costs.get(s.id)
    const profit = saleProfit(s.total_amount, cost)
    if (profit === null) out.withoutCost++
    else {
      out.cost += cost!.cost
      out.profit += profit
    }
  }
  return out
}

export async function fetchSaleCosts(supabase: any, saleIds: string[]): Promise<Map<string, SaleCost>> {
  const size = 100 // los ids viajan en la URL
  const batches: string[][] = []
  for (let i = 0; i < saleIds.length; i += size) batches.push(saleIds.slice(i, i + size))
  const rows: any[] = []
  const worker = async () => {
    for (let ids = batches.shift(); ids; ids = batches.shift()) {
      const batch = ids
      const { data, error } = await fetchAllRows((from, to) =>
        supabase
          .from("sale_items")
          .select("id, sale_id, product_name, quantity, cost_price, products(name, cost)")
          .in("sale_id", batch)
          .order("id")
          .range(from, to),
      )
      if (error) throw error
      for (const r of data ?? []) rows.push(r)
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  return costsBySale(rows)
}
