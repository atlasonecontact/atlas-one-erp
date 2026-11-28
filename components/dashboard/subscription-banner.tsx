"use client"

import { useEffect, useState } from "react"
import { Bell, X } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import { formatDay, getSubscriptionState, type SubscriptionState } from "@/lib/subscription"

const CONTACT_EMAIL = "atlasonecontact@gmail.com"
const DISMISS_KEY = "atlas.subscriptionBanner.dismissed"

// Cartel para el DUEÑO de la cuenta cuando la suscripción está por vencer o venció.
// El estado lo marca el admin a mano desde /dashboard/admin/cuentas (script 241).
// No bloquea nada: se puede cerrar, y vuelve a aparecer en la próxima sesión.
export function SubscriptionBanner() {
  const [state, setState] = useState<SubscriptionState>("unregistered")
  const [paidUntil, setPaidUntil] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    try {
      setDismissed(window.sessionStorage.getItem(DISMISS_KEY) === "1")
    } catch {
      // sin sessionStorage el cartel simplemente no recuerda que se cerró
    }
    const supabase = createClient()
    supabase.rpc("my_subscription_status").then(({ data, error }) => {
      // Error (ej: todavía no se corrió el script 241) o sin fila = no mostrar nada.
      if (error || !data) return
      const until = (data as { paid_until: string | null }).paid_until
      setPaidUntil(until)
      setState(getSubscriptionState(until))
    })
  }, [])

  if (dismissed || (state !== "expired" && state !== "due_soon")) return null

  const expired = state === "expired"
  const dismiss = () => {
    setDismissed(true)
    try {
      window.sessionStorage.setItem(DISMISS_KEY, "1")
    } catch {
      // ignorar
    }
  }

  // Tono de recordatorio amable, no de reclamo: nada de "venció" ni rojo.
  return (
    <div
      role="status"
      className={cn(
        "mb-4 flex items-start gap-3 rounded-lg border px-4 py-3 text-sm",
        expired
          ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          : "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
      )}
    >
      <Bell className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {expired ? "Recordá abonar tu suscripción" : "Recordatorio de tu suscripción"}
        </p>
        <p className="mt-0.5 opacity-90">
          {expired
            ? "Tenés pendiente el pago de tu suscripción a Atlas One. ¡Gracias por elegirnos!"
            : `Te recordamos abonar tu suscripción a Atlas One antes del ${formatDay(paidUntil)}. ¡Gracias por seguir con nosotros!`}{" "}
          <a href={`mailto:${CONTACT_EMAIL}?subject=Pago%20de%20suscripci%C3%B3n%20Atlas%20One`} className="font-semibold underline">
            Coordinar el pago
          </a>
        </p>
      </div>
      <button type="button" onClick={dismiss} className="shrink-0 opacity-70 hover:opacity-100" title="Cerrar">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
