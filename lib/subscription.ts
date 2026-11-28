// Estado de la suscripción de una cuenta a partir de paid_until (tabla account_subscriptions).
// Lo usan el panel admin (/dashboard/admin/cuentas) y el cartel del dueño.

export type SubscriptionState = "unregistered" | "active" | "due_soon" | "expired"

// Cuántos días antes del vencimiento se empieza a avisar.
export const DUE_SOON_DAYS = 3

export function getSubscriptionState(paidUntil: string | null | undefined, now: Date = new Date()): SubscriptionState {
  if (!paidUntil) return "unregistered"
  const until = new Date(paidUntil).getTime()
  if (Number.isNaN(until)) return "unregistered"
  if (until <= now.getTime()) return "expired"
  if (until - now.getTime() <= DUE_SOON_DAYS * 24 * 60 * 60 * 1000) return "due_soon"
  return "active"
}

export function formatDay(date: string | null | undefined): string {
  if (!date) return "—"
  return new Date(date).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" })
}
