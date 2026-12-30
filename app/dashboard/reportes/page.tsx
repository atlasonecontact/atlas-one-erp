"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area } from "recharts"
import {
  ChartCard,
  chartDefs,
  ChartTooltip,
  DonutChart,
  PALETTE,
  ANIMATION,
  areaFill,
  axisProps,
  barFill,
  barFillH,
  cursorBar,
  cursorLine,
  gridProps,
} from "@/components/charts/chart-theme"
import {
  Download,
  FileText,
  TableIcon,
  TrendingUp,
  DollarSign,
  ShoppingCart,
  Users,
  Package,
  Clock,
  AlertTriangle,
} from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { fetchAllRows } from "@/lib/supabase/fetch-all"
import { displayName, withDisplayName } from "@/lib/products/variants"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ModuleIntro } from "@/components/ui/module-intro"

interface SalesMetrics {
  totalSales: number
  totalRevenue: number
  averageTicket: number
  totalUnits: number
  conversionRate: number
  topEmployee: string
  topEmployeeSales: number
  lowStockItems: number
  outOfStockItems: number
  inventoryValue: number
  stockRotation: number
}

export default function ReportesPage() {
  const [selectedPeriod, setSelectedPeriod] = useState("week")
  const [selectedKiosko, setSelectedKiosko] = useState<string>("")
  const [selectedEmployee, setSelectedEmployee] = useState<string>("all")
  const [metrics, setMetrics] = useState<SalesMetrics | null>(null)
  const [salesByDay, setSalesByDay] = useState<any[]>([])
  const [salesByCategory, setSalesByCategory] = useState<any[]>([])
  const [topProducts, setTopProducts] = useState<any[]>([])
  const [employeePerformance, setEmployeePerformance] = useState<any[]>([])
  const [lowStockProducts, setLowStockProducts] = useState<any[]>([])
  const [hourlyData, setHourlyData] = useState<any[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [kioscos, setKioscos] = useState<any[]>([])
  const [employees, setEmployees] = useState<any[]>([])
  const [dateRange, setDateRange] = useState({ start: "", end: "" })

  const supabase = createClient()

  useEffect(() => {
    loadUserAndKioscos()
  }, [])

  useEffect(() => {
    if (selectedKiosko) {
      loadDashboardData()
      loadEmployees()
    }
  }, [selectedKiosko, selectedPeriod, selectedEmployee, dateRange])

  const loadUserAndKioscos = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return

    const { data: employeeData } = await supabase
      .from("employees")
      .select("kiosko_id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle()

    if (employeeData) {
      setSelectedKiosko(employeeData.kiosko_id)
      const { data: kioscoData } = await supabase.from("kioscos").select("*").eq("id", employeeData.kiosko_id).single()
      if (kioscoData) setKioscos([kioscoData])
    } else {
      // Owner - load all kioscos
      const { data: kioskosData } = await supabase.from("kioscos").select("*").eq("owner_id", user.id).order("name")
      if (kioskosData && kioskosData.length > 0) {
        setKioscos(kioskosData)
        setSelectedKiosko(kioskosData[0].id)
      }
    }
  }

  const loadEmployees = async () => {
    const { data } = await supabase
      .from("employees")
      .select("id, name")
      .eq("kiosko_id", selectedKiosko)
      .eq("status", "active")
      .order("name")

    if (data) setEmployees(data)
  }

  const getDateRange = () => {
    const end = new Date()
    const start = new Date()

    if (dateRange.start && dateRange.end) {
      return { start: new Date(dateRange.start), end: new Date(dateRange.end) }
    }

    switch (selectedPeriod) {
      case "week":
        start.setDate(start.getDate() - 7)
        break
      case "month":
        start.setMonth(start.getMonth() - 1)
        break
      case "year":
        start.setFullYear(start.getFullYear() - 1)
        break
    }

    return { start, end }
  }

  const loadDashboardData = async () => {
    setIsLoading(true)
    const { start, end } = getDateRange()

    let salesQuery = supabase
      .from("sales")
      .select(
        `
        *,
        sale_items (
          quantity,
          unit_price,
          subtotal,
          product_id,
          products (name, category, size, color)
        ),
        employees (name)
      `,
      )
      .eq("kiosko_id", selectedKiosko)
      .eq("payment_status", "completed")
      .gte("created_at", start.toISOString())
      .lte("created_at", end.toISOString())

    if (selectedEmployee !== "all") {
      salesQuery = salesQuery.eq("employee_id", selectedEmployee)
    }

    const { data: salesData } = await salesQuery

    if (!salesData) {
      setIsLoading(false)
      return
    }

    const totalRevenue = salesData.reduce((acc, sale) => acc + Number(sale.total_amount), 0)
    const totalSales = salesData.length
    const totalUnits = salesData.reduce(
      (acc, sale) => acc + sale.sale_items.reduce((sum: number, item: any) => sum + item.quantity, 0),
      0,
    )
    const averageTicket = totalSales > 0 ? totalRevenue / totalSales : 0

    const employeeStats: any = {}
    salesData.forEach((sale) => {
      const empName = sale.employees?.name || "Sin asignar"
      if (!employeeStats[empName]) {
        employeeStats[empName] = { name: empName, sales: 0, revenue: 0, units: 0 }
      }
      employeeStats[empName].sales += 1
      employeeStats[empName].revenue += Number(sale.total_amount)
      employeeStats[empName].units += sale.sale_items.reduce((sum: number, item: any) => sum + item.quantity, 0)
    })

    const employeePerf = Object.values(employeeStats)
      .sort((a: any, b: any) => b.revenue - a.revenue)
      .slice(0, 5)
    setEmployeePerformance(employeePerf as any)

    const topEmp = employeePerf[0] as any
    const topEmployee = topEmp?.name || "N/A"
    const topEmployeeSales = topEmp?.sales || 0

    const dayStats: any = {}
    salesData.forEach((sale) => {
      const day = new Date(sale.created_at).toLocaleDateString("es-AR", { weekday: "short" })
      if (!dayStats[day]) dayStats[day] = 0
      dayStats[day] += Number(sale.total_amount)
    })
    setSalesByDay(Object.entries(dayStats).map(([day, sales]) => ({ day, sales })))

    const categoryStats: any = {}
    let totalCategoryRevenue = 0
    salesData.forEach((sale) => {
      sale.sale_items.forEach((item: any) => {
        const category = item.products?.category || "Sin categoría"
        const subtotal = Number(item.subtotal)
        if (!categoryStats[category]) categoryStats[category] = 0
        categoryStats[category] += subtotal
        totalCategoryRevenue += subtotal
      })
    })

    const categoryData = Object.entries(categoryStats).map(([name, value]: any) => ({
      name,
      value: ((value / totalCategoryRevenue) * 100).toFixed(1),
      amount: value,
    }))
    setSalesByCategory(categoryData)

    const productStats: any = {}
    salesData.forEach((sale) => {
      sale.sale_items.forEach((item: any) => {
        const productName = displayName(item.products) || "Producto eliminado"
        if (!productStats[productName]) {
          productStats[productName] = { name: productName, units: 0, revenue: 0 }
        }
        productStats[productName].units += item.quantity
        productStats[productName].revenue += Number(item.subtotal)
      })
    })

    const topProds = Object.values(productStats)
      .sort((a: any, b: any) => b.revenue - a.revenue)
      .slice(0, 10)
      .map((p: any, i: number, arr: any[]) => ({
        ...p,
        percentage: arr[0].revenue > 0 ? (p.revenue / arr[0].revenue) * 100 : 0,
      }))
    setTopProducts(topProds)

    const hourlyStats: any = {}
    for (let i = 0; i < 24; i++) {
      hourlyStats[i] = 0
    }
    salesData.forEach((sale) => {
      const hour = new Date(sale.created_at).getHours()
      hourlyStats[hour] += Number(sale.total_amount)
    })
    setHourlyData(
      Object.entries(hourlyStats).map(([hour, sales]) => ({
        hour: `${hour}:00`,
        sales,
      })),
    )

    const { data: productsData } = await fetchAllRows((from, to) =>
      supabase.from("products").select("*").eq("kiosko_id", selectedKiosko).order("id").range(from, to),
    )

    let lowStockItems = 0
    let outOfStockItems = 0
    let inventoryValue = 0
    const lowStockProds: any[] = []

    if (productsData) {
      productsData.forEach((p) => {
        const stock = p.stock_quantity || 0
        const minStock = p.min_stock_level || 10
        inventoryValue += stock * (p.cost || p.price || 0)

        if (stock === 0) {
          outOfStockItems++
          lowStockProds.push({ ...withDisplayName(p), status: "out" })
        } else if (stock <= minStock) {
          lowStockItems++
          lowStockProds.push({ ...withDisplayName(p), status: "low" })
        }
      })
    }

    setLowStockProducts(lowStockProds.slice(0, 10))

    const avgInventory = productsData ? productsData.reduce((acc, p) => acc + (p.stock_quantity || 0), 0) : 1
    const stockRotation = avgInventory > 0 ? totalUnits / avgInventory : 0

    setMetrics({
      totalSales,
      totalRevenue,
      averageTicket,
      totalUnits,
      conversionRate: 0, // Would need traffic data
      topEmployee,
      topEmployeeSales,
      lowStockItems,
      outOfStockItems,
      inventoryValue,
      stockRotation,
    })

    setIsLoading(false)
  }

  const COLORS = ["#22d3ee", "#06b6d4", "#0891b2", "#0e7490", "#155e75", "#164e63"]

  if (isLoading) {
    return (
      <div className="h-[calc(100vh-120px)] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <ModuleIntro id="reportes">
        Acá tenés un reporte completo de rendimiento comercial: ventas, facturación, empleados y más, todo en una
        sola pantalla para exportar o revisar de un vistazo.
      </ModuleIntro>
      {/* Header with filters */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Dashboard de Ventas & Facturación</h1>
          <p className="text-muted-foreground text-sm">Análisis completo de rendimiento comercial</p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {kioscos.length > 1 && (
            <Select value={selectedKiosko} onValueChange={setSelectedKiosko}>
              <SelectTrigger className="w-[180px] bg-card border-cyan-500/10">
                <SelectValue placeholder="Seleccionar kiosco" />
              </SelectTrigger>
              <SelectContent>
                {kioscos.map((k) => (
                  <SelectItem key={k.id} value={k.id}>
                    {k.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Select value={selectedEmployee} onValueChange={setSelectedEmployee}>
            <SelectTrigger className="w-[180px] bg-card border-cyan-500/10">
              <SelectValue placeholder="Todos los empleados" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los empleados</SelectItem>
              {employees.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex items-center gap-1 bg-card border border-cyan-500/10 rounded-lg p-1">
            {["week", "month", "year"].map((p) => (
              <button
                key={p}
                onClick={() => {
                  setSelectedPeriod(p)
                  setDateRange({ start: "", end: "" })
                }}
                className={`px-3 py-1.5 text-sm rounded-md transition-colors ${
                  selectedPeriod === p ? "bg-cyan-500/20 text-cyan-400" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {p === "week" ? "Semana" : p === "month" ? "Mes" : "Año"}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Revenue */}
        <Card className="bg-card border-cyan-500/10">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Facturación Total</CardTitle>
            <DollarSign className="h-4 w-4 text-cyan-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">${metrics?.totalRevenue.toLocaleString()}</div>
            <p className="text-xs text-muted-foreground mt-1">
              En {selectedPeriod === "week" ? "7 días" : selectedPeriod === "month" ? "30 días" : "12 meses"}
            </p>
          </CardContent>
        </Card>

        {/* Total Sales */}
        <Card className="bg-card border-cyan-500/10">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Ventas Realizadas</CardTitle>
            <ShoppingCart className="h-4 w-4 text-cyan-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">{metrics?.totalSales}</div>
            <p className="text-xs text-muted-foreground mt-1">{metrics?.totalUnits} unidades vendidas</p>
          </CardContent>
        </Card>

        {/* Average Ticket */}
        <Card className="bg-card border-cyan-500/10">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Ticket Promedio</CardTitle>
            <TrendingUp className="h-4 w-4 text-cyan-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">${metrics?.averageTicket.toFixed(2)}</div>
            <p className="text-xs text-muted-foreground mt-1">Por transacción</p>
          </CardContent>
        </Card>

        {/* Top Employee */}
        <Card className="bg-card border-cyan-500/10">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Mejor Vendedor</CardTitle>
            <Users className="h-4 w-4 text-cyan-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground truncate">{metrics?.topEmployee}</div>
            <p className="text-xs text-muted-foreground mt-1">{metrics?.topEmployeeSales} ventas</p>
          </CardContent>
        </Card>

        {/* Stock Rotation */}
        <Card className="bg-card border-cyan-500/10">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Rotación de Stock</CardTitle>
            <Package className="h-4 w-4 text-cyan-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">{metrics?.stockRotation.toFixed(2)}x</div>
            <p className="text-xs text-muted-foreground mt-1">Veces por período</p>
          </CardContent>
        </Card>

        {/* Inventory Value */}
        <Card className="bg-card border-cyan-500/10">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Valor de Inventario</CardTitle>
            <DollarSign className="h-4 w-4 text-cyan-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">${metrics?.inventoryValue.toLocaleString()}</div>
            <p className="text-xs text-muted-foreground mt-1">Costo total del stock</p>
          </CardContent>
        </Card>

        {/* Low Stock Alerts */}
        <Card className="bg-card border-cyan-500/10">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Alertas de Stock</CardTitle>
            <AlertTriangle className="h-4 w-4 text-yellow-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">{metrics?.lowStockItems}</div>
            <p className="text-xs text-muted-foreground mt-1">{metrics?.outOfStockItems} sin stock</p>
          </CardContent>
        </Card>

        {/* Units per Sale */}
        <Card className="bg-card border-cyan-500/10">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Unidades por Venta</CardTitle>
            <Clock className="h-4 w-4 text-cyan-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">
              {metrics?.totalSales ? (metrics.totalUnits / metrics.totalSales).toFixed(1) : 0}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Promedio de items</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Ventas por Día" subtitle="Facturación de cada día del período">
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={salesByDay} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                {chartDefs()}
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="day" {...axisProps} dy={6} />
                <YAxis {...axisProps} tickFormatter={(value) => `$${(value / 1000).toFixed(0)}k`} width={52} />
                <Tooltip cursor={cursorBar} content={<ChartTooltip valueFormatter={(v) => `$${Math.round(v).toLocaleString("es-AR")}`} />} />
                <Bar dataKey="sales" name="Ventas" fill={barFill("cyan")} radius={[8, 8, 0, 0]} maxBarSize={38} {...ANIMATION} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Ventas por Categoría" subtitle="Participación en la facturación">
          <DonutChart
            data={salesByCategory.map((c: any) => ({ name: c.name, value: Number(c.amount ?? c.value) || 0 }))}
            valueFormatter={(v) => `$${Math.round(v).toLocaleString("es-AR")}`}
            centerLabel="Facturado"
          />
        </ChartCard>

        <ChartCard title="Patrón de Ventas por Hora" subtitle="Cómo evoluciona el día">
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={hourlyData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                {chartDefs()}
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="hour" {...axisProps} dy={8} interval={2} />
                <YAxis {...axisProps} tickFormatter={(value) => `$${(value / 1000).toFixed(0)}k`} width={52} />
                <Tooltip cursor={cursorLine} content={<ChartTooltip valueFormatter={(v) => `$${Math.round(v).toLocaleString("es-AR")}`} />} />
                <Area
                  type="monotone"
                  dataKey="sales"
                  name="Ventas"
                  stroke={PALETTE.violet}
                  strokeWidth={2.5}
                  fill={areaFill("violet")}
                  dot={false}
                  activeDot={{ r: 6, fill: PALETTE.violet, stroke: "var(--card)", strokeWidth: 3 }}
                  {...ANIMATION}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Rendimiento de Empleados" subtitle="Facturación por vendedor">
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={employeePerformance} layout="vertical" margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                {chartDefs()}
                <CartesianGrid {...gridProps} horizontal={false} vertical />
                <XAxis type="number" {...axisProps} tickFormatter={(value) => `$${(value / 1000).toFixed(0)}k`} />
                <YAxis type="category" dataKey="name" {...axisProps} width={100} />
                <Tooltip
                  cursor={cursorBar}
                  content={
                    <ChartTooltip
                      valueFormatter={(v) => `$${Math.round(v).toLocaleString("es-AR")}`}
                    />
                  }
                />
                <Bar dataKey="revenue" name="Facturación" fill={barFillH("emerald")} radius={[0, 8, 8, 0]} maxBarSize={28} {...ANIMATION} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Products Table */}
        <Card className="bg-card border-cyan-500/10">
          <CardHeader>
            <CardTitle className="text-foreground">Top 10 Productos</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {topProducts.map((product, i) => (
                <div key={i} className="flex items-center gap-4">
                  <span className="text-xl font-bold text-cyan-400 w-8">#{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-2 gap-2">
                      <span className="text-foreground font-medium truncate">{product.name}</span>
                      <div className="flex items-center gap-3 text-sm whitespace-nowrap">
                        <span className="text-muted-foreground">{product.units} uds</span>
                        <span className="text-cyan-400 font-medium">${product.revenue.toLocaleString()}</span>
                      </div>
                    </div>
                    <div className="h-2 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-cyan-400"
                        style={{ width: `${product.percentage}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="bg-card border-cyan-500/10">
          <CardHeader>
            <CardTitle className="text-foreground">Alertas de Inventario</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {lowStockProducts.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">No hay alertas de stock</p>
              ) : (
                lowStockProducts.map((product, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between p-3 rounded-lg bg-muted border border-cyan-500/10"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-foreground truncate">{product.name}</div>
                      <div className="text-sm text-muted-foreground">{product.category || "Sin categoría"}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="text-sm font-medium text-foreground">{product.stock_quantity || 0} uds</div>
                        <div className="text-xs text-muted-foreground">Mín: {product.min_stock_level || 10}</div>
                      </div>
                      <div
                        className={`px-2 py-1 rounded text-xs font-medium ${
                          product.status === "out" ? "bg-red-500/20 text-red-400" : "bg-yellow-500/20 text-yellow-400"
                        }`}
                      >
                        {product.status === "out" ? "Sin stock" : "Bajo"}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex items-center gap-3">
        <Button variant="outline" className="border-cyan-500/20 text-muted-foreground hover:text-foreground bg-transparent gap-2">
          <FileText className="w-4 h-4" />
          Exportar PDF
        </Button>
        <Button variant="outline" className="border-cyan-500/20 text-muted-foreground hover:text-foreground bg-transparent gap-2">
          <TableIcon className="w-4 h-4" />
          Exportar Excel
        </Button>
        <Button variant="outline" className="border-cyan-500/20 text-muted-foreground hover:text-foreground bg-transparent gap-2">
          <Download className="w-4 h-4" />
          Descargar Reporte Completo
        </Button>
      </div>
    </div>
  )
}
