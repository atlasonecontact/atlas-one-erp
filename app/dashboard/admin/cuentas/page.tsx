"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { ShieldAlert, Ban, RotateCcw, CheckCircle2, XCircle, Trash2, Undo2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { useToast } from "@/components/ui/toast-provider"
import { cn } from "@/lib/utils"
import { isAdminEmail } from "@/lib/admin"
import { formatDay, getSubscriptionState, type SubscriptionState } from "@/lib/subscription"

// Panel solo para las cuentas admin de lib/admin.ts (las mismas que el bypass de
// dashboard/layout.tsx y lib/supabase/middleware.ts) — no es un rol nuevo.
// Acá se ve la lista de cuentas existentes, se marca a mano quién pagó la
// suscripción (+1 mes por pago, script 241) y se puede suspender/reactivar una puntual.

interface Account {
  kiosko_id: string
  kiosko_name: string
  owner_id: string | null
  owner_email: string | null
  owner_name: string | null
  business_name: string | null
  access_status: string
  paid_until: string | null
  last_payment_at: string | null
  created_at: string
  // Quitada de la lista (script 245). No borra la cuenta ni sus datos.
  hidden?: boolean
}

const PAYMENT_BADGE: Record<SubscriptionState, { label: (a: Account) => string; className: string }> = {
  unregistered: { label: () => "Sin registrar", className: "bg-muted text-muted-foreground" },
  active: { label: (a) => `Al día · hasta ${formatDay(a.paid_until)}`, className: "bg-green-500/15 text-green-500" },
  due_soon: { label: (a) => `Vence ${formatDay(a.paid_until)}`, className: "bg-amber-500/15 text-amber-500" },
  expired: { label: (a) => `Vencida · ${formatDay(a.paid_until)}`, className: "bg-red-500/15 text-red-400" },
}

type Filter = "all" | "active" | "pending" | "unregistered" | "suspended"

const FILTERS: { key: Filter; label: string; hint: string; accent: string }[] = [
  { key: "all", label: "Cuentas", hint: "Registradas en total", accent: "text-foreground" },
  { key: "active", label: "Al día", hint: "Pagaron este mes", accent: "text-green-500" },
  { key: "pending", label: "Por cobrar", hint: "Vencidas o por vencer", accent: "text-amber-500" },
  { key: "unregistered", label: "Sin registrar", hint: "Sin ningún pago marcado", accent: "text-muted-foreground" },
  { key: "suspended", label: "Suspendidas", hint: "Sin acceso", accent: "text-red-400" },
]

function PaymentBadge({ account }: { account: Account }) {
  const state = getSubscriptionState(account.paid_until)
  const badge = PAYMENT_BADGE[state]
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium", badge.className)}>
      {badge.label(account)}
    </span>
  )
}

export default function AdminCuentasPage() {
  const router = useRouter()
  const toast = useToast()
  const supabase = createClient()
  const [checking, setChecking] = useState(true)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [showHidden, setShowHidden] = useState(false)

  const stateOf = (a: Account) => getSubscriptionState(a.paid_until)
  const hiddenCount = accounts.filter((a) => a.hidden).length
  // Las cuentas borradas de la lista no cuentan ni aparecen, salvo en "Ver borradas".
  const listed = accounts.filter((a) => (showHidden ? a.hidden : !a.hidden))
  const counts = {
    all: listed.length,
    active: listed.filter((a) => stateOf(a) === "active").length,
    pending: listed.filter((a) => stateOf(a) === "expired" || stateOf(a) === "due_soon").length,
    unregistered: listed.filter((a) => stateOf(a) === "unregistered").length,
    suspended: listed.filter((a) => a.access_status === "suspended").length,
  }
  const q = query.trim().toLowerCase()
  const visibleAccounts = listed.filter((a) => {
    const s = stateOf(a)
    const matchesFilter =
      filter === "all" ||
      (filter === "active" && s === "active") ||
      (filter === "pending" && (s === "expired" || s === "due_soon")) ||
      (filter === "unregistered" && s === "unregistered") ||
      (filter === "suspended" && a.access_status === "suspended")
    const matchesQuery =
      !q ||
      [a.kiosko_name, a.business_name, a.owner_name, a.owner_email].some((v) => v?.toLowerCase().includes(q))
    return matchesFilter && matchesQuery
  })

  useEffect(() => {
    const check = async () => {
      const { data } = await supabase.auth.getUser()
      if (!isAdminEmail(data.user?.email)) {
        router.push("/dashboard")
        return
      }
      setChecking(false)
      loadAccounts()
    }
    check()
  }, [])

  const loadAccounts = async () => {
    setIsLoading(true)
    const { data, error } = await supabase.rpc("admin_list_accounts")
    if (error) {
      toast.error("No se pudo cargar la lista", error.message)
    } else {
      setAccounts((data as Account[]) || [])
    }
    setIsLoading(false)
  }

  const setStatus = async (account: Account, status: "approved" | "suspended") => {
    if (!account.owner_id) return
    setUpdatingId(account.owner_id)
    const { error } = await supabase.rpc("admin_set_access_status", {
      p_profile_id: account.owner_id,
      p_status: status,
    })
    if (error) {
      toast.error("No se pudo actualizar", error.message)
    } else {
      setAccounts((prev) =>
        prev.map((a) => (a.owner_id === account.owner_id ? { ...a, access_status: status } : a)),
      )
      toast.success(
        status === "suspended" ? "Cuenta suspendida" : "Cuenta reactivada",
        account.kiosko_name,
      )
    }
    setUpdatingId(null)
  }

  const setHidden = async (account: Account, hidden: boolean) => {
    if (
      hidden &&
      !window.confirm(
        `¿Borrar "${account.kiosko_name}" de la lista?\n\nDeja de aparecer acá. La cuenta y sus datos no se eliminan, y la podés volver a mostrar desde "Ver borradas".`,
      )
    ) {
      return
    }
    setUpdatingId(account.kiosko_id)
    const { error } = await supabase.rpc("admin_set_account_hidden", {
      p_kiosko_id: account.kiosko_id,
      p_hidden: hidden,
    })
    if (error) {
      toast.error("No se pudo actualizar", error.message)
    } else {
      setAccounts((prev) => prev.map((a) => (a.kiosko_id === account.kiosko_id ? { ...a, hidden } : a)))
      toast.success(hidden ? "Cuenta borrada de la lista" : "Cuenta restaurada", account.kiosko_name)
    }
    setUpdatingId(null)
  }

  const hideButton = (a: Account, size: "sm" | "lg") => (
    <button
      type="button"
      disabled={updatingId === a.kiosko_id}
      onClick={() => setHidden(a, !a.hidden)}
      className={cn(
        size === "lg"
          ? "touch-target inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold"
          : "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold",
        "transition-colors disabled:opacity-50",
        a.hidden
          ? "bg-cyan-500/15 text-cyan-400 hover:bg-cyan-500/25"
          : "bg-muted text-muted-foreground hover:bg-red-500/15 hover:text-red-400",
      )}
      title={a.hidden ? "Volver a mostrarla en la lista" : "Sacarla de la lista (no borra sus datos)"}
    >
      {a.hidden ? <Undo2 className={size === "lg" ? "h-4 w-4" : "h-3.5 w-3.5"} /> : <Trash2 className={size === "lg" ? "h-4 w-4" : "h-3.5 w-3.5"} />}
      {a.hidden ? "Restaurar" : "Borrar"}
    </button>
  )

  const setPayment = async (account: Account, action: "paid" | "unpaid") => {
    if (!account.owner_id) return
    if (
      action === "unpaid" &&
      !window.confirm(`¿Marcar "${account.kiosko_name}" como NO pagada? Le va a aparecer el cartel de suscripción vencida.`)
    ) {
      return
    }
    setUpdatingId(account.owner_id)
    const { data, error } = await supabase.rpc("admin_set_subscription", {
      p_owner_id: account.owner_id,
      p_action: action,
    })
    if (error) {
      toast.error("No se pudo registrar el pago", error.message)
    } else {
      const paidUntil = (data as { paid_until: string }).paid_until
      setAccounts((prev) =>
        prev.map((a) =>
          a.owner_id === account.owner_id
            ? { ...a, paid_until: paidUntil, last_payment_at: action === "paid" ? new Date().toISOString() : a.last_payment_at }
            : a,
        ),
      )
      toast.success(
        action === "paid" ? "Pago registrado" : "Marcada como no pagada",
        action === "paid" ? `${account.kiosko_name}: al día hasta ${formatDay(paidUntil)}` : account.kiosko_name,
      )
    }
    setUpdatingId(null)
  }

  const paymentButtons = (a: Account, size: "sm" | "lg") => {
    const disabled = updatingId === a.owner_id || !a.owner_id
    const base =
      size === "lg"
        ? "touch-target inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors disabled:opacity-50"
        : "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-50"
    const icon = size === "lg" ? "h-4 w-4" : "h-3.5 w-3.5"
    return (
      <>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setPayment(a, "paid")}
          className={cn(base, "bg-green-500/15 text-green-500 hover:bg-green-500/25")}
          title="Registra un pago: extiende la suscripción 1 mes"
        >
          <CheckCircle2 className={icon} />
          Pagó (+1 mes)
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setPayment(a, "unpaid")}
          className={cn(base, "bg-muted text-muted-foreground hover:text-foreground")}
          title="Marca la suscripción como vencida desde hoy"
        >
          <XCircle className={icon} />
          No pagó
        </button>
      </>
    )
  }

  if (checking) return null

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div className="flex items-center gap-3">
        <ShieldAlert className="h-6 w-6 text-cyan-400" />
        <div>
          <h1 className="text-xl font-bold text-foreground">Cuentas</h1>
          <p className="text-sm text-muted-foreground">
            Quién usa Atlas One, si pagó la suscripción y si tiene el acceso activo.
          </p>
        </div>
      </div>

      {/* Resumen: cada tarjeta también filtra la lista */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={cn(
              "rounded-xl border bg-card p-4 text-left transition-colors",
              filter === f.key ? "border-cyan-500/60 ring-1 ring-cyan-500/40" : "border-cyan-500/10 hover:border-cyan-500/30",
            )}
          >
            <p className="text-xs text-muted-foreground">{f.label}</p>
            <p className={cn("mt-1 text-2xl font-bold", f.accent)}>{isLoading ? "–" : counts[f.key]}</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{f.hint}</p>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por kiosko, negocio, dueño o mail..."
          className="h-10 w-full rounded-lg border border-cyan-500/20 bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground sm:max-w-sm"
        />
        <div className="flex items-center gap-4">
          {(filter !== "all" || q) && (
            <button
              type="button"
              onClick={() => {
                setFilter("all")
                setQuery("")
              }}
              className="text-xs font-medium text-cyan-500 hover:underline"
            >
              Ver todas ({counts.all})
            </button>
          )}
          {(hiddenCount > 0 || showHidden) && (
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
            >
              {showHidden ? "Volver a la lista" : `Ver borradas (${hiddenCount})`}
            </button>
          )}
        </div>
      </div>

      {/* Mobile: cards */}
      <div className="space-y-3 md:hidden">
        {isLoading ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">Cargando...</p>
        ) : visibleAccounts.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">{showHidden && listed.length === 0 ? "No hay cuentas borradas." : accounts.length === 0 ? "No hay cuentas todavía." : "Ninguna cuenta coincide con el filtro."}</p>
        ) : (
          visibleAccounts.map((a) => {
            const suspended = a.access_status === "suspended"
            return (
              <div key={a.kiosko_id} className="rounded-xl border border-cyan-500/10 bg-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{a.kiosko_name}</p>
                    <p className="truncate text-xs text-muted-foreground">{a.business_name || "—"}</p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium",
                      suspended ? "bg-red-500/15 text-red-400" : "bg-green-500/15 text-green-400",
                    )}
                  >
                    {suspended ? "Suspendida" : "Activa"}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">
                  <p className="truncate">{a.owner_name || "—"}</p>
                  <p className="truncate text-muted-foreground">{a.owner_email || "—"}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <PaymentBadge account={a} />
                  {a.last_payment_at && <span>Último pago: {formatDay(a.last_payment_at)}</span>}
                </div>
                <div className="flex gap-2">{paymentButtons(a, "lg")}</div>
                <button
                  type="button"
                  disabled={updatingId === a.owner_id || !a.owner_id}
                  onClick={() => setStatus(a, suspended ? "approved" : "suspended")}
                  className={cn(
                    "touch-target inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors disabled:opacity-50",
                    suspended
                      ? "bg-green-500/15 text-green-400 hover:bg-green-500/25"
                      : "bg-red-500/15 text-red-400 hover:bg-red-500/25",
                  )}
                >
                  {suspended ? <RotateCcw className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
                  {suspended ? "Reactivar" : "Suspender"}
                </button>
                {hideButton(a, "lg")}
              </div>
            )
          })
        )}
      </div>

      {/* Desktop: tabla */}
      <div className="hidden overflow-x-auto rounded-xl border border-cyan-500/10 bg-card md:block">
        <table className="w-full">
          <thead>
            <tr className="border-b border-cyan-500/10 bg-white/[0.03] text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-3">Kiosko / Negocio</th>
              <th className="px-4 py-3">Dueño</th>
              <th className="px-4 py-3">Suscripción</th>
              <th className="px-4 py-3 text-right">Pago</th>
              <th className="px-4 py-3 text-center">Acceso</th>
              <th className="px-4 py-3 text-right">Acción</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted-foreground">
                  Cargando...
                </td>
              </tr>
            ) : visibleAccounts.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted-foreground">
                  {showHidden && listed.length === 0 ? "No hay cuentas borradas." : accounts.length === 0 ? "No hay cuentas todavía." : "Ninguna cuenta coincide con el filtro."}
                </td>
              </tr>
            ) : (
              visibleAccounts.map((a) => {
                const suspended = a.access_status === "suspended"
                return (
                  <tr key={a.kiosko_id} className="border-b border-cyan-500/5">
                    <td className="max-w-[220px] px-4 py-3">
                      <p className="truncate text-sm font-medium text-foreground">{a.kiosko_name}</p>
                      <p className="truncate text-xs text-muted-foreground">{a.business_name || "—"}</p>
                    </td>
                    <td className="max-w-[220px] px-4 py-3">
                      <p className="truncate text-sm text-muted-foreground">{a.owner_name || "—"}</p>
                      <p className="truncate text-xs text-muted-foreground">{a.owner_email || "—"}</p>
                    </td>
                    <td className="px-4 py-3">
                      <PaymentBadge account={a} />
                      {a.last_payment_at && (
                        <p className="mt-1 text-xs text-muted-foreground">Último pago: {formatDay(a.last_payment_at)}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2 whitespace-nowrap">{paymentButtons(a, "sm")}</div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium",
                          suspended ? "bg-red-500/15 text-red-400" : "bg-green-500/15 text-green-400",
                        )}
                      >
                        {suspended ? "Suspendida" : "Activa"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={updatingId === a.owner_id || !a.owner_id}
                        onClick={() => setStatus(a, suspended ? "approved" : "suspended")}
                        className={cn(
                          "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-50",
                          suspended
                            ? "bg-green-500/15 text-green-400 hover:bg-green-500/25"
                            : "bg-red-500/15 text-red-400 hover:bg-red-500/25",
                        )}
                      >
                        {suspended ? <RotateCcw className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                        {suspended ? "Reactivar" : "Suspender"}
                      </button>
                      {hideButton(a, "sm")}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
