"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { KPICardV2 } from "@/components/dashboard/kpi-card-v2"
import { AnalyticsChart } from "@/components/dashboard/analytics-chart"
import { CategoryMixChart } from "@/components/dashboard/category-mix-chart"
import { FinancialKPIs, InventoryKPIs, PerformanceKPIs, ControlKPIs } from "@/components/dashboard/financial-kpis"
import { SalesHistory } from "@/components/dashboard/sales-history"
import { SmartInsights } from "@/components/dashboard/smart-insights"
import { RecentActivity } from "@/components/dashboard/recent-activity"
import { Plus, Calendar, TrendingUp, Receipt, Package, DollarSign, RefreshCw, Filter, ShoppingCart, Scan, Truck, Wallet } from "lucide-react"
import Link from "next/link"
import { useDashboardData } from "@/lib/hooks/use-dashboard-data"
import { useTheme } from "@/lib/theme-context"
import { createClient } from "@/lib/supabase/client"
import { ModuleIntro } from "@/components/ui/module-intro"

export default function DashboardPage() {
  const router = useRouter()
  const [period, setPeriod] = useState("30d")
  const [view, setView] = useState<"overview" | "notifications" | "history">("overview")
  const [isAuthorized, setIsAuthorized] = useState(false)
  const [userName, setUserName] = useState("")
  const { data, isLoading, refetch } = useDashboardData(period)
  const { config } = useTheme()

  // Check if user is employee - redirect to ventas
  useEffect(() => {
    const checkAccess = async () => {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()

      if (!user) {
        router.push("/login")
        return
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("role, full_name")
        .eq("id", user.id)
        .single()

      if (profile?.role === "employee") {
        // Employees cannot access general dashboard - redirect to ventas
        router.replace("/dashboard/ventas")
        return
      }

      if (profile?.full_name) setUserName(profile.full_name.split(" ")[0])
      setIsAuthorized(true)
    }

    checkAccess()
  }, [router])

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(
      value,
    )
  }

  // Get current date range for display
  const getDateRange = () => {
    const end = new Date()
    const start = new Date()
    if (period === "7d") start.setDate(end.getDate() - 7)
    else if (period === "30d") start.setDate(end.getDate() - 30)
    else if (period === "90d") start.setDate(end.getDate() - 90)

    const formatDate = (d: Date) => `${d.getDate()} ${d.toLocaleString("es", { month: "short" })}`
    return `${formatDate(start)} - ${formatDate(end)}`
  }

  // Don't render until authorized
  if (!isAuthorized) {
    return (
      <div className="h-[calc(100vh-120px)] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-4 lg:space-y-6">
      <ModuleIntro id="dashboard">
        Tu pantalla de inicio: un resumen de cómo viene el negocio (ventas de hoy, ticket promedio) y accesos
        rápidos a Nueva venta, Caja y Escanear. Las pestañas de arriba te llevan a Notificaciones e Historial.
      </ModuleIntro>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold text-foreground">Dashboard</h1>
          <div className="flex items-center gap-2 lg:gap-4 mt-2 overflow-x-auto">
            <button
              onClick={() => setView("overview")}
              className={`text-xs lg:text-sm whitespace-nowrap ${view === "overview" ? "text-cyan-400 border-b-2 border-cyan-400" : "text-muted-foreground hover:text-foreground"} pb-1`}
            >
              Overview
            </button>
            <button
              onClick={() => setView("notifications")}
              className={`text-xs lg:text-sm whitespace-nowrap ${view === "notifications" ? "text-cyan-400 border-b-2 border-cyan-400" : "text-muted-foreground hover:text-foreground"} pb-1 flex items-center gap-1`}
            >
              Notificaciones
              <span className="w-2 h-2 bg-red-500 rounded-full"></span>
            </button>
            <button
              onClick={() => setView("history")}
              className={`text-xs lg:text-sm whitespace-nowrap ${view === "history" ? "text-cyan-400 border-b-2 border-cyan-400" : "text-muted-foreground hover:text-foreground"} pb-1`}
            >
              Historial
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:gap-3">
          {/* Date Range Picker - hidden on mobile */}
          <div className="hidden md:flex items-center gap-2 px-3 py-2 rounded-lg bg-card border border-cyan-500/20">
            <Calendar className="w-4 h-4 text-muted-foreground" />
            <span className="text-xs lg:text-sm text-foreground">{getDateRange()}</span>
          </div>

          {/* Period Selector - responsive */}
          <div className="flex items-center gap-1 bg-card border border-cyan-500/20 rounded-lg p-1">
            {["7d", "30d", "90d"].map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`px-2 lg:px-3 py-1.5 text-xs lg:text-sm rounded-md transition-colors ${
                  period === p ? "bg-cyan-500/20 text-cyan-400" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {p === "7d" ? "7D" : p === "30d" ? "30D" : "90D"}
              </button>
            ))}
          </div>

          {/* Filter Button - icon only on mobile */}
          <Button variant="outline" size="sm" className="border-cyan-500/20 text-muted-foreground bg-card">
            <Filter className="w-4 h-4 lg:mr-2" />
            <span className="hidden lg:inline">Filtrar</span>
          </Button>

          {/* Refresh */}
          <Button
            variant="ghost"
            size="icon"
            onClick={refetch}
            disabled={isLoading}
            className="text-muted-foreground hover:text-foreground shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
          </Button>

          {/* New Sale - hidden on mobile (use bottom nav instead) */}
          <Link href="/dashboard/ventas" className="hidden lg:block">
            <Button className="font-semibold gap-2 text-black bg-cyan-500 hover:bg-cyan-400">
              <Plus className="w-4 h-4" />
              Nueva Venta
            </Button>
          </Link>
        </div>
      </div>

      {/* Top KPIs Row - Solo en Overview - responsive grid */}
      {view === "overview" && (
        <>
          {/* Mobile home - flujo narrativo: saludo -> ventas de hoy -> mini stats -> acciones rapidas */}
          <div className="lg:hidden space-y-4">
            <div>
              <h2 className="text-xl font-bold text-foreground">
                {userName ? `¡Buenos días, ${userName}!` : "¡Buenos días!"}
              </h2>
              <p className="text-sm text-muted-foreground">Tu negocio en un solo lugar</p>
            </div>

            <div className="rounded-2xl border border-cyan-500/20 bg-gradient-to-br from-cyan-500/15 via-card to-card p-5">
              <p className="text-sm text-muted-foreground mb-1">Ventas de hoy</p>
              {isLoading ? (
                <div className="h-9 w-32 rounded bg-accent animate-pulse" />
              ) : (
                <>
                  <p className="text-2xl sm:text-3xl font-bold text-foreground break-words">{formatCurrency(data.todaySales)}</p>
                  <p
                    className={`text-sm mt-1 flex items-center gap-1 ${data.todaySalesChange >= 0 ? "text-green-400" : "text-red-400"}`}
                  >
                    <TrendingUp className={`w-3.5 h-3.5 ${data.todaySalesChange < 0 ? "rotate-180" : ""}`} />
                    {data.todaySalesChange >= 0 ? "+" : ""}
                    {data.todaySalesChange}% vs. ayer
                  </p>
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-cyan-500/10 bg-card p-4">
                <p className="text-xs text-muted-foreground mb-1">Ventas</p>
                <p className="text-xl font-bold text-foreground">{isLoading ? "–" : data.todaySalesCount}</p>
              </div>
              <div className="rounded-xl border border-cyan-500/10 bg-card p-4">
                <p className="text-xs text-muted-foreground mb-1">Ticket promedio</p>
                <p className="text-xl font-bold text-foreground">{isLoading ? "–" : formatCurrency(data.avgTicket)}</p>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-foreground mb-2">Acciones rápidas</h3>
              <div className="grid grid-cols-2 gap-3">
                <Link
                  href="/dashboard/ventas"
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-cyan-500/10 bg-card p-4 touch-target haptic-tap"
                >
                  <ShoppingCart className="w-5 h-5 text-cyan-400" />
                  <span className="text-xs font-medium text-foreground">Nueva venta</span>
                </Link>
                <Link
                  href="/dashboard/ventas?scanner=1"
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-cyan-500/10 bg-card p-4 touch-target haptic-tap"
                >
                  <Scan className="w-5 h-5 text-cyan-400" />
                  <span className="text-xs font-medium text-foreground">Escanear</span>
                </Link>
                <Link
                  href="/dashboard/stock/recepcion-mercaderia"
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-cyan-500/10 bg-card p-4 touch-target haptic-tap"
                >
                  <Truck className="w-5 h-5 text-cyan-400" />
                  <span className="text-xs font-medium text-foreground">Recepción</span>
                </Link>
                <Link
                  href="/dashboard/caja"
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-cyan-500/10 bg-card p-4 touch-target haptic-tap"
                >
                  <Wallet className="w-5 h-5 text-cyan-400" />
                  <span className="text-xs font-medium text-foreground">Caja</span>
                </Link>
              </div>
            </div>
          </div>

          {/* Desktop/tablet overview - KPIs, graficos, historial */}
          <div className="hidden lg:block space-y-4 lg:space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
            <KPICardV2
              title="Total Facturado"
              value={data.monthSales}
              prefix="$"
              change={data.monthSalesChange}
              changeLabel="Comparado con el mes pasado"
              icon={<DollarSign className="w-5 h-5" />}
              variant="primary"
              isLoading={isLoading}
            />
            <KPICardV2
              title="Unidades Vendidas"
              value={data.unitsSold}
              icon={<Package className="w-5 h-5" />}
              isLoading={isLoading}
            />
            <KPICardV2
              title="Ticket Promedio"
              value={data.avgTicket}
              prefix="$"
              change={data.avgTicketChange}
              changeLabel="Comparado con el mes pasado"
              icon={<Receipt className="w-5 h-5" />}
              isLoading={isLoading}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-6">
            {/* Left column - Category Mix */}
            <div className="space-y-4 lg:space-y-6 relative z-0">
              <CategoryMixChart data={data.categoryMix.map((c, i) => ({ ...c, color: ["#22d3ee", "#3b82f6", "#8b5cf6", "#f59e0b", "#10b981", "#ef4444"][i % 6] }))} isLoading={isLoading} />
              <FinancialKPIs isLoading={isLoading} />
            </div>

            {/* Center column - Analytics Chart + Performance */}
            <div className="md:col-span-1 lg:col-span-2 space-y-4 lg:space-y-6 relative z-0">
              <AnalyticsChart title="Analítica" subtitle="Últimos 12 Meses" isLoading={isLoading} />

              {/* Bottom KPIs Row - responsive */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 lg:gap-4">
                <InventoryKPIs isLoading={isLoading} />
                <PerformanceKPIs isLoading={isLoading} />
                <ControlKPIs isLoading={isLoading} />
              </div>
            </div>
          </div>

          {/* Sales History Table */}
          <div className="relative z-10">
            <SalesHistory isLoading={isLoading} />
          </div>

          {/* Smart Insights + Alerts Row - responsive */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-6">
            <SmartInsights data={data} isLoading={isLoading} />

            {/* Low Stock Alert */}
            <div className="rounded-xl border border-cyan-500/10 bg-card p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <div className="w-10 h-10 rounded-lg bg-yellow-500/20 flex items-center justify-center">
                    <Package className="w-5 h-5 text-yellow-400" />
                  </div>
                  <div>
                    <h3 className="text-sm font-medium text-foreground">Avisos de Stock Bajo</h3>
                    <p className="text-xs text-muted-foreground">Productos que requieren atención</p>
                  </div>
                </div>
                <Link href="/dashboard/stock">
                  <Button variant="ghost" size="sm" className="text-cyan-400 hover:text-cyan-300">
                    Ver todo
                  </Button>
                </Link>
              </div>

              {isLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-14 rounded-lg bg-accent animate-pulse" />
                  ))}
                </div>
              ) : data.lowStockProducts.length > 0 ? (
                <div className="space-y-2">
                  {data.lowStockProducts.slice(0, 4).map((product) => (
                    <div
                      key={product.id}
                      className={`flex items-center justify-between p-3 rounded-lg border ${
                        product.stock <= 5 ? "bg-red-500/10 border-red-500/20" : "bg-yellow-500/10 border-yellow-500/20"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                            product.stock <= 5 ? "bg-red-500/20" : "bg-yellow-500/20"
                          }`}
                        >
                          <Package className={`w-4 h-4 ${product.stock <= 5 ? "text-red-400" : "text-yellow-400"}`} />
                        </div>
                        <span className="text-sm text-foreground">{product.name}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`text-sm font-bold ${product.stock <= 5 ? "text-red-400" : "text-yellow-400"}`}
                        >
                          {product.stock} unid.
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {product.stock <= 5 ? "Crítico" : `${Math.ceil(product.stock / 2)} días`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <div className="w-12 h-12 rounded-full bg-green-500/20 flex items-center justify-center mb-3">
                    <Package className="w-6 h-6 text-green-400" />
                  </div>
                  <p className="text-sm text-muted-foreground">¡Todo en orden!</p>
                  <p className="text-xs text-muted-foreground">No hay productos con stock bajo</p>
                </div>
              )}
            </div>
          </div>
          </div>

          {/* Recent Activity */}
          <RecentActivity />
        </>
      )}

      {/* Notifications View */}
      {view === "notifications" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-cyan-500/10 bg-card p-6">
            <h2 className="text-lg font-semibold text-foreground mb-4">Centro de Notificaciones</h2>
            <p className="text-muted-foreground text-sm mb-6">
              Todas las alertas y notificaciones de tus kioscos en un solo lugar.
            </p>

            {/* Smart Insights como notificaciones */}
            <SmartInsights data={data} isLoading={isLoading} />
          </div>

          {/* Low Stock Alerts expanded */}
          <div className="rounded-xl border border-cyan-500/10 bg-card p-6">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-10 h-10 rounded-lg bg-yellow-500/20 flex items-center justify-center">
                <Package className="w-5 h-5 text-yellow-400" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-foreground">Alertas de Stock</h3>
                <p className="text-xs text-muted-foreground">Productos que requieren reposición</p>
              </div>
            </div>

            {isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-14 rounded-lg bg-accent animate-pulse" />
                ))}
              </div>
            ) : data.lowStockProducts.length > 0 ? (
              <div className="space-y-2">
                {data.lowStockProducts.map((product) => (
                  <div
                    key={product.id}
                    className={`flex items-center justify-between p-3 rounded-lg border ${
                      product.stock <= 5 ? "bg-red-500/10 border-red-500/20" : "bg-yellow-500/10 border-yellow-500/20"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                          product.stock <= 5 ? "bg-red-500/20" : "bg-yellow-500/20"
                        }`}
                      >
                        <Package className={`w-4 h-4 ${product.stock <= 5 ? "text-red-400" : "text-yellow-400"}`} />
                      </div>
                      <span className="text-sm text-foreground">{product.name}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`text-sm font-bold ${product.stock <= 5 ? "text-red-400" : "text-yellow-400"}`}>
                        {product.stock} unid.
                      </span>
                      <span className="text-xs text-muted-foreground">{product.stock <= 5 ? "Crítico" : "Stock bajo"}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <div className="w-12 h-12 rounded-full bg-green-500/20 flex items-center justify-center mb-3">
                  <Package className="w-6 h-6 text-green-400" />
                </div>
                <p className="text-sm text-muted-foreground">¡Todo en orden!</p>
                <p className="text-xs text-muted-foreground">No hay productos con stock bajo</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* History View */}
      {view === "history" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-cyan-500/10 bg-card p-6">
            <h2 className="text-lg font-semibold text-foreground mb-4">Historial de Ventas</h2>
            <p className="text-muted-foreground text-sm mb-6">Registro completo de todas las ventas realizadas.</p>
            <SalesHistory isLoading={isLoading} />
          </div>

          <div className="rounded-xl border border-cyan-500/10 bg-card p-6">
            <h2 className="text-lg font-semibold text-foreground mb-4">Actividad Reciente</h2>
            <RecentActivity />
          </div>
        </div>
      )}
    </div>
  )
}
