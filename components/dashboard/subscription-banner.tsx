"use client"

import { useEffect, useState } from "react"
import { AlertTriangle, Clock, X } from "lucide-react"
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

  return (
    <div
      role="alert"
      className={cn(
        "mb-4 flex items-start gap-3 rounded-lg border px-4 py-3 text-sm",
        expired
          ? "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300"
          : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      )}
    >
      {expired ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> : <Clock className="mt-0.5 h-4 w-4 shrink-0" />}
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {expired ? `Tu suscripción venció el ${formatDay(paidUntil)}` : `Tu suscripción vence el ${formatDay(paidUntil)}`}
        </p>
        <p className="mt-0.5 opacity-90">
          {expired
            ? "Pagá la suscripción para seguir usando Atlas One sin interrupciones."
            : "Acordate de pagar la suscripción antes de esa fecha."}{" "}
          <a href={`mailto:${CONTACT_EMAIL}?subject=Pago%20de%20suscripci%C3%B3n%20Atlas%20One`} className="font-semibold underline">
            Contactanos para pagar
          </a>
        </p>
      </div>
      <button type="button" onClick={dismiss} className="shrink-0 opacity-70 hover:opacity-100" title="Cerrar">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
