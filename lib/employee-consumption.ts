// Consumo de empleado: el empleado se lleva algo del local con un descuento
// fijo que configura sólo el dueño (kioscos.employee_discount_pct, script 247).

export const EMPLOYEE_CONSUMPTION = "employee_consumption"

const round2 = (n: number) => Math.round(n * 100) / 100

export function clampDiscountPct(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.min(100, Math.max(0, n))
}

// Aplica el descuento a cada precio unitario (así sale_items suma igual que el
// total cobrado). Con pct 0 devuelve los mismos precios.
export function applyEmployeeDiscount<T extends { unitPrice: number; quantity: number }>(
  items: T[],
  pct: number,
): { items: T[]; total: number } {
  const factor = 1 - clampDiscountPct(pct) / 100
  const discounted = items.map((it) => ({ ...it, unitPrice: round2(it.unitPrice * factor) }))
  const total = round2(discounted.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0))
  return { items: discounted, total }
}
