"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { StockHeatmap } from "@/components/stock/stock-heatmap"
import { StockMovementModal } from "@/components/stock/stock-movement-modal"
import {
  InventoryRotationChart,
  StockBreakdownChart,
  InventoryKPICards,
  OutOfStockList,
} from "@/components/stock/inventory-charts"
import {
  Search,
  Download,
  Package,
  AlertTriangle,
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
  Plus,
  RefreshCw,
  Filter,
  Calendar,
  Warehouse,
  Building2,
  Check,
} from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { displayName } from "@/lib/products/variants"
import { ModuleIntro } from "@/components/ui/module-intro"
import { flushQueuedStockMovements } from "@/lib/offline/stock-queue"
import { fetchBusinessType, sortSizes, variantLabel, type BusinessType } from "@/lib/business-type"

interface Product {
  id: string
  name: string
  category: string
  stock_quantity: number
  min_stock_level: number
  stock_location?: string
  kiosko_name?: string
  // Tiendas de ropa
  size?: string | null
  color?: string | null
  brand?: string | null
}

interface StockMovement {
  id: string
  product_id: string
  product_name?: string
  movement_type: string
  quantity: number
  reason: string
  created_at: string
}

interface CategoryStock {
  category: string
  stock: number
  rotation: "Rápido" | "Normal" | "Lento"
}

export default function StockPage() {
  const [searchQuery, setSearchQuery] = useState("")
  const [products, setProducts] = useState<Product[]>([])
  const [movements, setMovements] = useState<StockMovement[]>([])
  const [categoryStats, setCategoryStats] = useState<CategoryStock[]>([])
  const [loading, setLoading] = useState(true)
  const [kioskoId, setKioskoId] = useState<string | null>(null)
  const [businessType, setBusinessType] = useState<BusinessType>("kiosco")
  const isApparel = businessType === "indumentaria"
  const [invCategory, setInvCategory] = useState("all")
  const [invSize, setInvSize] = useState("all")
  const [showMovementModal, setShowMovementModal] = useState(false)

  const supabase = createClient()

  useEffect(() => {
    loadUserAndData()
  }, [])

  // Sincroniza movimientos de stock cargados offline (ver StockMovementModal)
  // cuando se entra a la pantalla y cuando vuelve la conexión.
  useEffect(() => {
    if (!kioskoId) return

    const trySync = async () => {
      const result = await flushQueuedStockMovements(supabase)
      if (result && result.flushed > 0) {
        await Promise.all([loadProducts(kioskoId), loadMovements(kioskoId)])
      }
    }

    trySync()
    window.addEventListener("online", trySync)
    return () => window.removeEventListener("online", trySync)
  }, [kioskoId])

  const loadUserAndData = async () => {
    setLoading(true)
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      setLoading(false)
      return
    }

    // Check if user is an employee
    const { data: employeeData } = await supabase
      .from("employees")
      .select("id, kiosko_id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle()

    let targetKioskoId: string | null = null

    if (employeeData) {
      targetKioskoId = employeeData.kiosko_id
    } else {
      // User is owner
      const { data: kioscos } = await supabase.from("kioscos").select("id").eq("owner_id", user.id).limit(1)

      if (kioscos && kioscos.length > 0) {
        targetKioskoId = kioscos[0].id
      }
    }

    if (targetKioskoId) {
      setKioskoId(targetKioskoId)
      const bt = await fetchBusinessType(supabase, targetKioskoId)
      setBusinessType(bt)
      await Promise.all([loadProducts(targetKioskoId, bt), loadMovements(targetKioskoId)])
    }
    setLoading(false)
  }

  const loadProducts = async (kiosko_id: string, bt: BusinessType = businessType) => {
    // Talle/color/marca sólo se piden en locales de ropa.
    const apparelCols = bt === "indumentaria" ? "size, color, brand," : ""
    // Load ALL products - Supabase limits to 1000 by default, use range to get more
    let allProducts: any[] = []
    let from = 0
    const pageSize = 1000
    let hasMore = true

    while (hasMore) {
      const { data, error } = await supabase
        .from("products")
        .select(`
          id, 
          name, 
          category, 
          stock_quantity, 
          min_stock_level,
          ${apparelCols}
          kioscos(name)
        `)
        .eq("kiosko_id", kiosko_id)
        .order("name")
        .order("id")
        .range(from, from + pageSize - 1)

      if (error) {
        console.error("Error fetching products:", error)
        break
      }

      if (data && data.length > 0) {
        const mappedProducts = data.map((p: any) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          stock_quantity: p.stock_quantity,
          min_stock_level: p.min_stock_level,
          kiosko_name: p.kioscos?.name || "Stock Central",
          stock_location: p.kioscos?.name ? "Sucursal" : "Stock Central",
          size: p.size ?? null,
          color: p.color ?? null,
          brand: p.brand ?? null,
        }))
        allProducts = [...allProducts, ...mappedProducts]
        from += pageSize
        hasMore = data.length === pageSize
      } else {
        hasMore = false
      }
    }

    setProducts(allProducts)
    calculateCategoryStats(allProducts)
  }

  const loadMovements = async (kiosko_id: string) => {
    const { data, error } = await supabase
      .from("stock_movements")
      .select(`
        id,
        product_id,
        movement_type,
        quantity,
        reason,
        created_at,
        products(name, size, color)
      `)
      .eq("kiosko_id", kiosko_id)
      .order("created_at", { ascending: false })
      .limit(50)

    if (!error && data) {
      const mappedMovements = data.map((m: any) => ({
        id: m.id,
        product_id: m.product_id,
        product_name: displayName(m.products) || "Producto desconocido",
        movement_type: m.movement_type,
        quantity: m.quantity,
        reason: m.reason || "",
        created_at: m.created_at,
      }))
      setMovements(mappedMovements)
    }
  }

  const calculateCategoryStats = (prods: Product[]) => {
    const categoryMap = new Map<string, { stock: number; count: number }>()

    prods.forEach((p) => {
      const cat = p.category || "Sin categoría"
      const existing = categoryMap.get(cat) || { stock: 0, count: 0 }
      categoryMap.set(cat, {
        stock: existing.stock + p.stock_quantity,
        count: existing.count + 1,
      })
    })

    const stats: CategoryStock[] = Array.from(categoryMap.entries()).map(([category, data]) => ({
      category,
      stock: data.stock,
      rotation: data.stock > 100 ? "Rápido" : data.stock > 50 ? "Normal" : "Lento",
    }))

    setCategoryStats(stats)
  }

  const totalStock = products.reduce((acc, p) => acc + p.stock_quantity, 0)
  const lowStockCount = products.filter((p) => p.stock_quantity <= (p.min_stock_level || 10)).length
  const criticalStockCount = products.filter((p) => p.stock_quantity <= 5).length

  const filteredMovements = movements.filter(
    (m) =>
      (m.product_name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (m.reason || "").toLowerCase().includes(searchQuery.toLowerCase()),
  )

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" })
  }

  return (
    <div className="space-y-6">
      <ModuleIntro id="stock">
        Acá ves el stock de todos tus productos: cuánto tenés de cada uno, cuáles están por agotarse (en
        amarillo/rojo) y en qué sucursal está cada cosa. Si el conteo real no coincide con lo que dice el
        sistema, podés ajustarlo a mano desde cada producto.
      </ModuleIntro>
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Control de Stock</h1>
          <div className="flex items-center gap-4 mt-1">
            <button className="text-sm text-cyan-400 border-b-2 border-cyan-400 pb-1">Inventario</button>
            <button className="text-sm text-muted-foreground hover:text-foreground pb-1">Movimientos</button>
            <button className="text-sm text-muted-foreground hover:text-foreground pb-1">Alertas</button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {/* Date Range - solo escritorio, en mobile ocupa demasiado lugar */}
          <div className="hidden lg:flex items-center gap-2 px-3 py-2 rounded-lg bg-card border border-cyan-500/20">
            <Calendar className="w-4 h-4 text-muted-foreground" />
            <span className="text-sm text-foreground">Últimos 30 días</span>
          </div>

          <Button variant="outline" size="sm" className="hidden lg:flex border-cyan-500/20 text-muted-foreground bg-card">
            <Filter className="w-4 h-4 mr-2" />
            Filtrar
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={loadUserAndData}
            disabled={loading}
            className="text-muted-foreground hover:text-foreground"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </Button>

          <Button variant="outline" className="hidden lg:flex border-cyan-500/20 text-muted-foreground hover:text-foreground bg-transparent gap-2">
            <Download className="w-4 h-4" />
            Exportar
          </Button>
          <Button
            onClick={() => setShowMovementModal(true)}
            className="bg-cyan-500 hover:bg-cyan-400 text-black font-semibold gap-2"
          >
            <Plus className="w-4 h-4" />
            Movimiento
          </Button>
        </div>
      </div>

      {/* Top KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="rounded-xl border border-cyan-500/10 bg-gradient-to-br from-cyan-500/10 to-cyan-500/5 p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-muted-foreground">Stock Total</span>
            <div className="w-10 h-10 rounded-lg bg-cyan-500/20 flex items-center justify-center">
              <Package className="w-5 h-5 text-cyan-400" />
            </div>
          </div>
          <p className="text-3xl font-bold text-foreground">{totalStock.toLocaleString()}</p>
          <div className="flex items-center gap-2 mt-2">
            <span className="text-xs text-green-400 flex items-center">
              <ArrowUpRight className="w-3 h-3" />
              +5.2%
            </span>
            <span className="text-xs text-muted-foreground">{products.length} productos</span>
          </div>
        </div>

        <div className="rounded-xl border border-cyan-500/10 bg-gradient-to-br from-yellow-500/10 to-yellow-500/5 p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-muted-foreground">Stock Bajo</span>
            <div className="w-10 h-10 rounded-lg bg-yellow-500/20 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5 text-yellow-400" />
            </div>
          </div>
          <p className="text-3xl font-bold text-yellow-400">{lowStockCount}</p>
          <div className="flex items-center gap-2 mt-2">
            <span className="text-xs text-muted-foreground">Bajo nivel mínimo</span>
          </div>
        </div>

        <div className="rounded-xl border border-cyan-500/10 bg-gradient-to-br from-red-500/10 to-red-500/5 p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-muted-foreground">Stock Crítico</span>
            <div className="w-10 h-10 rounded-lg bg-red-500/20 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5 text-red-400" />
            </div>
          </div>
          <p className="text-3xl font-bold text-red-400">{criticalStockCount}</p>
          <div className="flex items-center gap-2 mt-2">
            <span className="text-xs text-red-400">Requiere acción</span>
          </div>
        </div>

        <div className="rounded-xl border border-cyan-500/10 bg-gradient-to-br from-green-500/10 to-green-500/5 p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-muted-foreground">Movimientos Hoy</span>
            <div className="w-10 h-10 rounded-lg bg-green-500/20 flex items-center justify-center">
              <TrendingUp className="w-5 h-5 text-green-400" />
            </div>
          </div>
          <p className="text-3xl font-bold text-foreground">
            {
              movements.filter((m) => {
                const movDate = new Date(m.created_at).toDateString()
                const today = new Date().toDateString()
                return movDate === today
              }).length
            }
          </p>
          <div className="flex items-center gap-2 mt-2">
            <span className="text-xs text-muted-foreground">Últimas 24 horas</span>
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <InventoryKPICards isLoading={loading} />
        <InventoryRotationChart isLoading={loading} />
        <StockBreakdownChart isLoading={loading} />
      </div>

      {/* Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Stock insights */}
        <div className="rounded-xl border border-cyan-500/10 bg-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-semibold text-foreground">Stock Insights</h3>
              <p className="text-xs text-muted-foreground">Predicciones y alertas</p>
            </div>
          </div>
          <div className="space-y-3">
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                <p className="text-sm text-foreground font-medium">Cigarrillos caerán a crítico</p>
              </div>
              <p className="text-xs text-red-400 ml-4">en 45 horas</p>
            </div>
            <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/20">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-2 h-2 rounded-full bg-green-500" />
                <p className="text-sm text-foreground font-medium">Energizantes ↑ ventas</p>
              </div>
              <p className="text-xs text-green-400 ml-4">+32% esta semana</p>
            </div>
            <div className="p-3 rounded-lg bg-yellow-500/10 border border-yellow-500/20">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-2 h-2 rounded-full bg-yellow-500" />
                <p className="text-sm text-foreground font-medium">Golosinas: stock envejecido</p>
              </div>
              <p className="text-xs text-yellow-400 ml-4">rotación lenta</p>
            </div>
            <div className="p-3 rounded-lg bg-orange-500/10 border border-orange-500/20">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-2 h-2 rounded-full bg-orange-500" />
                <p className="text-sm text-foreground font-medium">Snacks riesgo de quiebre</p>
              </div>
              <p className="text-xs text-orange-400 ml-4">el sábado</p>
            </div>
          </div>
        </div>

        {/* Rotation by category */}
        <div className="rounded-xl border border-cyan-500/10 bg-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-semibold text-foreground">Rotación por Categoría</h3>
              <p className="text-xs text-muted-foreground">Velocidad de venta</p>
            </div>
          </div>
          <div className="space-y-4">
            {categoryStats.length === 0 ? (
              <p className="text-muted-foreground text-sm">No hay productos cargados</p>
            ) : (
              categoryStats.slice(0, 5).map((cat, i) => (
                <div key={i} className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{cat.category}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">{cat.stock} unid.</span>
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full ${
                          cat.rotation === "Rápido"
                            ? "bg-green-500/20 text-green-400"
                            : cat.rotation === "Normal"
                              ? "bg-cyan-500/20 text-cyan-400"
                              : "bg-yellow-500/20 text-yellow-400"
                        }`}
                      >
                        {cat.rotation}
                      </span>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-accent overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        cat.rotation === "Rápido"
                          ? "bg-gradient-to-r from-green-500 to-green-400"
                          : cat.rotation === "Normal"
                            ? "bg-gradient-to-r from-cyan-500 to-cyan-400"
                            : "bg-gradient-to-r from-yellow-500 to-yellow-400"
                      }`}
                      style={{ width: `${Math.min((cat.stock / 300) * 100, 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Products out of stock */}
        <OutOfStockList isLoading={loading} />
      </div>

      {/* Stock Heatmap */}
      <StockHeatmap />

      {/* Movements table */}
      <div className="rounded-xl border border-cyan-500/10 bg-card overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-cyan-500/10">
          <h3 className="text-lg font-semibold text-foreground">Movimientos de Inventario</h3>
          <div className="relative w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Buscar movimientos..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 bg-card border-cyan-500/10 text-foreground placeholder:text-muted-foreground"
            />
          </div>
        </div>
        {/* Celulares: tarjetas */}
        <div className="md:hidden divide-y divide-cyan-500/5">
          {filteredMovements.length === 0 ? (
            <p className="p-8 text-center text-muted-foreground">
              {loading ? "Cargando movimientos..." : "No hay movimientos de inventario"}
            </p>
          ) : (
            filteredMovements.map((movement) => {
              const isIn = movement.movement_type === "in" || movement.movement_type === "purchase"
              return (
                <div key={movement.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-foreground font-medium break-words">{movement.product_name}</p>
                    <span className={`flex items-center gap-1 shrink-0 font-semibold ${isIn ? "text-green-400" : "text-red-400"}`}>
                      {isIn ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
                      {isIn ? "+" : "-"}
                      {movement.quantity}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className={isIn ? "text-green-400" : "text-red-400"}>{isIn ? "Entrada" : "Salida"}</span>
                    <span>{formatDate(movement.created_at)}</span>
                  </div>
                  {movement.reason && <p className="text-xs text-muted-foreground">{movement.reason}</p>}
                </div>
              )
            })
          )}
        </div>

        {/* Tablet y computadora: tabla */}
        <table className="hidden md:table w-full">
          <thead>
            <tr className="border-b border-cyan-500/10">
              <th className="text-left text-sm font-medium text-muted-foreground p-4">Fecha</th>
              <th className="text-left text-sm font-medium text-muted-foreground p-4">Producto</th>
              <th className="text-left text-sm font-medium text-muted-foreground p-4">Tipo</th>
              <th className="text-left text-sm font-medium text-muted-foreground p-4">Cantidad</th>
              <th className="text-left text-sm font-medium text-muted-foreground p-4">Razón</th>
            </tr>
          </thead>
          <tbody>
            {filteredMovements.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-muted-foreground">
                  {loading ? "Cargando movimientos..." : "No hay movimientos de inventario"}
                </td>
              </tr>
            ) : (
              filteredMovements.map((movement) => (
                <tr key={movement.id} className="border-b border-cyan-500/5 hover:bg-accent transition-colors">
                  <td className="p-4 text-muted-foreground">{formatDate(movement.created_at)}</td>
                  <td className="p-4 text-foreground">{movement.product_name}</td>
                  <td className="p-4">
                    <div className="flex items-center gap-2">
                      {movement.movement_type === "in" || movement.movement_type === "purchase" ? (
                        <ArrowUpRight className="w-4 h-4 text-green-400" />
                      ) : (
                        <ArrowDownRight className="w-4 h-4 text-red-400" />
                      )}
                      <span
                        className={
                          movement.movement_type === "in" || movement.movement_type === "purchase"
                            ? "text-green-400"
                            : "text-red-400"
                        }
                      >
                        {movement.movement_type === "in" || movement.movement_type === "purchase"
                          ? "Entrada"
                          : "Salida"}
                      </span>
                    </div>
                  </td>
                  <td className="p-4">
                    <span
                      className={
                        movement.movement_type === "in" || movement.movement_type === "purchase"
                          ? "text-green-400"
                          : "text-red-400"
                      }
                    >
                      {movement.movement_type === "in" || movement.movement_type === "purchase" ? "+" : "-"}
                      {movement.quantity}
                    </span>
                  </td>
                  <td className="p-4 text-muted-foreground">{movement.reason || "-"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Inventory by Location Table */}
      <div className="rounded-xl border border-cyan-500/10 bg-card overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-cyan-500/10">
          <h3 className="text-lg font-semibold text-foreground">Inventario por Ubicación</h3>
          <div className="relative w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Buscar productos..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 bg-card border-cyan-500/10 text-foreground placeholder:text-muted-foreground"
            />
          </div>
        </div>
        {(() => {
          const q = searchQuery.toLowerCase()
          const filteredInventory = products.filter((p) => {
            const matchesSearch =
              p.name.toLowerCase().includes(q) ||
              (p.category || "").toLowerCase().includes(q) ||
              (isApparel && [p.brand, p.color, p.size].some((v) => v && v.toLowerCase().includes(q)))
            if (!isApparel) return matchesSearch
            const matchesCategory = invCategory === "all" || (p.category || "Sin categoría") === invCategory
            const matchesSize = invSize === "all" || (p.size || "") === invSize
            return matchesSearch && matchesCategory && matchesSize
          })
          const invCategories = Array.from(new Set(products.map((p) => p.category || "Sin categoría"))).sort()
          const invSizes = sortSizes(Array.from(new Set(products.map((p) => p.size).filter((v): v is string => !!v))))
          const chip = (active: boolean) =>
            `shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              active
                ? "border-cyan-400 bg-cyan-500/15 text-cyan-400"
                : "border-cyan-500/15 text-muted-foreground hover:text-foreground"
            }`
          const EstadoBadge = ({ isCritical, isLowStock }: { isCritical: boolean; isLowStock: boolean }) =>
            isCritical ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-red-500/20 text-red-400">
                <AlertTriangle className="w-3 h-3" />
                Crítico
              </span>
            ) : isLowStock ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-yellow-500/20 text-yellow-400">
                <AlertTriangle className="w-3 h-3" />
                Bajo
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-green-500/20 text-green-400">
                <Check className="w-3 h-3" />
                Normal
              </span>
            )

          return (
            <>
              {isApparel && (
                <div className="space-y-2 border-b border-cyan-500/10 p-4">
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    <button type="button" className={chip(invCategory === "all")} onClick={() => setInvCategory("all")}>
                      Todas las categorías
                    </button>
                    {invCategories.map((c) => (
                      <button key={c} type="button" className={chip(invCategory === c)} onClick={() => setInvCategory(c)}>
                        {c}
                      </button>
                    ))}
                  </div>
                  {invSizes.length > 0 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      <span className="shrink-0 text-xs text-muted-foreground">Talle:</span>
                      <button type="button" className={chip(invSize === "all")} onClick={() => setInvSize("all")}>
                        Todos
                      </button>
                      {invSizes.map((sz) => (
                        <button key={sz} type="button" className={chip(invSize === sz)} onClick={() => setInvSize(sz)}>
                          {sz}
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {filteredInventory.length} variantes ·{" "}
                    {filteredInventory.reduce((sum, p) => sum + (p.stock_quantity || 0), 0)} unidades
                  </p>
                </div>
              )}

              {/* Celulares: tarjetas */}
              <div className="md:hidden divide-y divide-cyan-500/5">
                {loading ? (
                  <div className="p-8 text-center text-muted-foreground">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2" />
                    Cargando inventario...
                  </div>
                ) : filteredInventory.length === 0 ? (
                  <p className="p-8 text-center text-muted-foreground">No se encontraron productos</p>
                ) : (
                  filteredInventory.slice(0, 50).map((product) => {
                    const isLowStock = product.stock_quantity <= (product.min_stock_level || 10)
                    const isCritical = product.stock_quantity <= 5
                    return (
                      <div key={product.id} className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-foreground font-medium break-words">{product.name}</p>
                            {isApparel && variantLabel(product) && (
                              <p className="text-xs text-cyan-400">{variantLabel(product)}</p>
                            )}
                          </div>
                          <EstadoBadge isCritical={isCritical} isLowStock={isLowStock} />
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          {product.stock_location === "Stock Central" ? (
                            <Warehouse className="w-3.5 h-3.5 text-cyan-400" />
                          ) : (
                            <Building2 className="w-3.5 h-3.5 text-purple-400" />
                          )}
                          <span>{product.kiosko_name}</span>
                          {product.category && <span>· {product.category}</span>}
                        </div>
                        <div className="flex items-center gap-4 text-sm">
                          <span>
                            Stock:{" "}
                            <span
                              className={
                                isCritical
                                  ? "text-red-400 font-semibold"
                                  : isLowStock
                                    ? "text-yellow-400 font-semibold"
                                    : "text-foreground"
                              }
                            >
                              {product.stock_quantity}
                            </span>
                          </span>
                          <span className="text-muted-foreground">Mín: {product.min_stock_level || 10}</span>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>

              {/* Tablet y computadora: tabla */}
              <table className="hidden md:table w-full">
                <thead>
                  <tr className="border-b border-cyan-500/10">
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Producto</th>
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Categoría</th>
                    {isApparel && (
                      <>
                        <th className="text-left text-sm font-medium text-muted-foreground p-4">Talle</th>
                        <th className="text-left text-sm font-medium text-muted-foreground p-4">Color</th>
                      </>
                    )}
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Ubicación</th>
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Stock</th>
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Nivel Mín.</th>
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={isApparel ? 8 : 6} className="p-8 text-center text-muted-foreground">
                        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2" />
                        Cargando inventario...
                      </td>
                    </tr>
                  ) : filteredInventory.length === 0 ? (
                    <tr>
                      <td colSpan={isApparel ? 8 : 6} className="p-8 text-center text-muted-foreground">
                        No se encontraron productos
                      </td>
                    </tr>
                  ) : (
                    filteredInventory.slice(0, 50).map((product) => {
                      const isLowStock = product.stock_quantity <= (product.min_stock_level || 10)
                      const isCritical = product.stock_quantity <= 5

                      return (
                        <tr key={product.id} className="border-b border-cyan-500/5 hover:bg-accent transition-colors">
                          <td className="p-4 text-foreground font-medium">{product.name}</td>
                          <td className="p-4 text-muted-foreground">{product.category || "-"}</td>
                          {isApparel && (
                            <>
                              <td className="p-4 text-foreground">{product.size || "-"}</td>
                              <td className="p-4 text-muted-foreground">{product.color || "-"}</td>
                            </>
                          )}
                          <td className="p-4">
                            <div className="flex items-center gap-2">
                              {product.stock_location === "Stock Central" ? (
                                <Warehouse className="w-4 h-4 text-cyan-400" />
                              ) : (
                                <Building2 className="w-4 h-4 text-purple-400" />
                              )}
                              <span className="text-muted-foreground text-sm">{product.kiosko_name}</span>
                            </div>
                          </td>
                          <td className="p-4">
                            <span
                              className={
                                isCritical
                                  ? "text-red-400 font-semibold"
                                  : isLowStock
                                    ? "text-yellow-400 font-semibold"
                                    : "text-foreground"
                              }
                            >
                              {product.stock_quantity}
                            </span>
                          </td>
                          <td className="p-4 text-muted-foreground">{product.min_stock_level || 10}</td>
                          <td className="p-4">
                            <EstadoBadge isCritical={isCritical} isLowStock={isLowStock} />
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </>
          )
        })()}
      </div>

      {/* Stock Movement Modal */}
      {kioskoId && (
        <StockMovementModal
          open={showMovementModal}
          onClose={() => setShowMovementModal(false)}
          kioskoId={kioskoId}
          onSuccess={() => {
            loadProducts(kioskoId)
            loadMovements(kioskoId)
          }}
        />
      )}
    </div>
  )
}
