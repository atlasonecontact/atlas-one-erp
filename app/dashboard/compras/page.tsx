"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PurchaseModalNew } from "@/components/purchases/purchase-modal-new"
import { Search, Plus, Eye, Check, Clock, Truck, RefreshCw } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { useToast } from "@/components/ui/toast-provider"
import { ModuleIntro } from "@/components/ui/module-intro"
import { flushQueuedPurchases } from "@/lib/offline/purchases-queue"

interface Purchase {
  id: string
  supplier_name: string
  purchase_number: string
  total_amount: number
  status: string
  created_at: string
}

export default function ComprasPage() {
  const [searchQuery, setSearchQuery] = useState("")
  const [showModal, setShowModal] = useState(false)
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [loading, setLoading] = useState(true)
  const [kioskoId, setKioskoId] = useState<string | null>(null)
  const [stats, setStats] = useState({ monthTotal: 0, pendingCount: 0, pendingTotal: 0, supplierCount: 0 })

  const supabase = createClient()
  const toast = useToast()

  useEffect(() => {
    loadUserAndPurchases()
  }, [])

  // Sincroniza compras cargadas offline (ver PurchaseModalNew) cuando se
  // entra a la pantalla y cuando vuelve la conexión.
  useEffect(() => {
    if (!kioskoId) return

    const trySync = async () => {
      const result = await flushQueuedPurchases(supabase)
      if (result && result.flushed > 0) {
        await loadPurchases(kioskoId)
      }
    }

    trySync()
    window.addEventListener("online", trySync)
    return () => window.removeEventListener("online", trySync)
  }, [kioskoId])

  const loadUserAndPurchases = async () => {
    setLoading(true)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setLoading(false)
      return
    }

    // Check if user is an employee
    const { data: employeeData } = await supabase
      .from("employees")
      .select("kiosko_id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle()

    let targetKioskoId: string | null = null

    if (employeeData) {
      targetKioskoId = employeeData.kiosko_id
    } else {
      const { data: kioscos } = await supabase
        .from("kioscos")
        .select("id")
        .eq("owner_id", user.id)
        .limit(1)

      if (kioscos && kioscos.length > 0) {
        targetKioskoId = kioscos[0].id
      }
    }

    if (targetKioskoId) {
      setKioskoId(targetKioskoId)
      await loadPurchases(targetKioskoId)
    }
    setLoading(false)
  }

  const loadPurchases = async (kiosko_id: string) => {
    const { data, error } = await supabase
      .from("purchases")
      .select("*")
      .eq("kiosko_id", kiosko_id)
      .order("created_at", { ascending: false })

    if (!error && data) {
      setPurchases(data)
      calculateStats(data)
    }
  }

  const calculateStats = (purchaseData: Purchase[]) => {
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    
    const monthPurchases = purchaseData.filter(p => new Date(p.created_at) >= monthStart)
    const monthTotal = monthPurchases.reduce((sum, p) => sum + Number(p.total_amount), 0)
    
    const pending = purchaseData.filter(p => p.status === "pending")
    const pendingTotal = pending.reduce((sum, p) => sum + Number(p.total_amount), 0)
    
    const uniqueSuppliers = new Set(monthPurchases.map(p => p.supplier_name))
    
    setStats({
      monthTotal,
      pendingCount: pending.length,
      pendingTotal,
      supplierCount: uniqueSuppliers.size,
    })
  }

  const filteredPurchases = purchases.filter((p) => 
    p.supplier_name.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("es-AR")
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "completed":
        return <Check className="w-4 h-4" />
      case "pending":
        return <Clock className="w-4 h-4" />
      case "transit":
        return <Truck className="w-4 h-4" />
      default:
        return <Clock className="w-4 h-4" />
    }
  }

  const getStatusStyle = (status: string) => {
    switch (status) {
      case "completed":
        return "bg-green-500/20 text-green-400"
      case "pending":
        return "bg-yellow-500/20 text-yellow-400"
      case "transit":
        return "bg-cyan-500/20 text-cyan-400"
      default:
        return "bg-gray-500/20 text-muted-foreground"
    }
  }

  const handleNewPurchase = async (purchase: { supplier: string; total: number; status: string }) => {
    if (!kioskoId) {
      toast.warning("No hay kiosko seleccionado")
      return
    }

    const purchaseNumber = `C-${Date.now()}`
    const { data, error } = await supabase
      .from("purchases")
      .insert({
        kiosko_id: kioskoId,
        supplier_name: purchase.supplier,
        purchase_number: purchaseNumber,
        total_amount: purchase.total,
        status: purchase.status || "pending",
      })
      .select()
      .single()

    if (!error && data) {
      setPurchases((prev) => [data, ...prev])
      calculateStats([data, ...purchases])
    }
    setShowModal(false)
  }

  return (
    <div className="space-y-6">
      <ModuleIntro id="compras">
        Acá creás y seguís las órdenes de compra a tus proveedores: qué pediste, cuánto cuesta y en qué estado está
        (pendiente, en camino, recibida). Cuando llega la mercadería, se recibe desde Stock → Recepción.
      </ModuleIntro>
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Compras</h1>
          <p className="text-muted-foreground text-sm">Gestiona las órdenes de compra a proveedores</p>
        </div>
        <Button
          onClick={() => setShowModal(true)}
          className="bg-cyan-500 hover:bg-cyan-400 text-black font-semibold gap-2"
        >
          <Plus className="w-4 h-4" />
          Nueva Compra
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-cyan-500/10 bg-card p-5">
          <p className="text-sm text-muted-foreground mb-1">Compras del mes</p>
          <p className="text-2xl font-bold text-foreground">${stats.monthTotal.toLocaleString()}</p>
          <p className="text-xs text-green-400 mt-1">{purchases.filter(p => p.status === "completed").length} órdenes completadas</p>
        </div>
        <div className="rounded-xl border border-cyan-500/10 bg-card p-5">
          <p className="text-sm text-muted-foreground mb-1">Pendientes</p>
          <p className="text-2xl font-bold text-yellow-400">{stats.pendingCount}</p>
          <p className="text-xs text-muted-foreground mt-1">${stats.pendingTotal.toLocaleString()} en espera</p>
        </div>
        <div className="rounded-xl border border-cyan-500/10 bg-card p-5">
          <p className="text-sm text-muted-foreground mb-1">Proveedores activos</p>
          <p className="text-2xl font-bold text-cyan-400">{stats.supplierCount}</p>
          <p className="text-xs text-muted-foreground mt-1">Este mes</p>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          type="text"
          placeholder="Buscar por proveedor..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-10 bg-card border-cyan-500/10 text-foreground placeholder:text-muted-foreground"
        />
      </div>

      {/* Purchases table */}
      <div className="rounded-xl border border-cyan-500/10 bg-card overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-cyan-500/10">
              <th className="hidden sm:table-cell text-left text-sm font-medium text-muted-foreground p-4">ID</th>
              <th className="text-left text-sm font-medium text-muted-foreground p-4">Proveedor</th>
              <th className="hidden sm:table-cell text-left text-sm font-medium text-muted-foreground p-4">Fecha</th>
              <th className="text-left text-sm font-medium text-muted-foreground p-4">Total</th>
              <th className="text-left text-sm font-medium text-muted-foreground p-4">Estado</th>
              <th className="text-right text-sm font-medium text-muted-foreground p-4">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2" />
                  Cargando compras...
                </td>
              </tr>
            ) : filteredPurchases.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">
                  No hay compras registradas
                </td>
              </tr>
            ) : (
              filteredPurchases.map((purchase) => (
                <tr key={purchase.id} className="border-b border-cyan-500/5 hover:bg-muted transition-colors">
                  <td className="hidden sm:table-cell p-4">
                    <span className="text-cyan-400 font-mono">{purchase.purchase_number}</span>
                  </td>
                  <td className="p-4 text-foreground font-medium">{purchase.supplier_name}</td>
                  <td className="hidden sm:table-cell p-4 text-muted-foreground">{formatDate(purchase.created_at)}</td>
                  <td className="p-4 text-foreground">${Number(purchase.total_amount).toLocaleString()}</td>
                  <td className="p-4">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${getStatusStyle(purchase.status)}`}
                    >
                      {getStatusIcon(purchase.status)}
                      {purchase.status === "completed"
                        ? "Completada"
                        : purchase.status === "pending"
                          ? "Pendiente"
                          : "En tránsito"}
                    </span>
                  </td>
                  <td className="p-4 text-right">
                    <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground">
                      <Eye className="w-4 h-4" />
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {kioskoId && (
        <PurchaseModalNew 
          open={showModal} 
          onClose={() => setShowModal(false)} 
          kioskoId={kioskoId}
          onSuccess={() => loadPurchases(kioskoId)}
        />
      )}
    </div>
  )
}
