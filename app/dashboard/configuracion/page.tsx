"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  MapPin,
  User,
  CreditCard,
  Bell,
  Shield,
  Save,
  MessageCircle,
  Send,
  CheckCircle,
  AlertCircle,
  Trash2,
  Phone,
  Store,
  Loader2,
} from "lucide-react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { createClient } from "@/lib/supabase/client"
import { useRouter } from "next/navigation"
import { useToast } from "@/components/ui/toast-provider"
import { ModuleIntro } from "@/components/ui/module-intro"
import { clampDiscountPct } from "@/lib/employee-consumption"

interface KioskoData {
  id: string
  name: string
  location: string
  city: string
  phone: string
  cuit: string
}

export default function ConfiguracionPage() {
  const [kioskoData, setKioskoData] = useState<KioskoData>({
    id: "",
    name: "",
    location: "",
    city: "",
    phone: "",
    cuit: "",
  })

  // % de descuento del consumo de empleado (script 247). Sólo el dueño entra a esta página
  // y sólo el dueño puede actualizar kioscos (RLS).
  const [employeeDiscount, setEmployeeDiscount] = useState("0")
  const [savedEmployeeDiscount, setSavedEmployeeDiscount] = useState(0)

  const [paymentMethods, setPaymentMethods] = useState({
    cash: true,
    card: true,
    qr: true,
    transfer: false,
  })

  const [notifications, setNotifications] = useState({
    lowStock: true,
    dailySummary: false,
    newSales: true,
  })

  const [whatsappConfig, setWhatsappConfig] = useState({
    enabled: false,
    phoneNumber: "",
    notifyOnSale: true,
    verified: false,
  })

  const [telegramConfig, setTelegramConfig] = useState({
    enabled: false,
    chatId: "",
    notifyOnSale: true,
    verified: false,
  })

  const [user, setUser] = useState({ name: "", email: "", role: "" })
  const [isSaving, setIsSaving] = useState(false)
  const [selectedKiosko, setSelectedKiosko] = useState<string>("")
  const [kioscos, setKioscos] = useState<any[]>([])
  const [notificationConfig, setNotificationConfig] = useState<any | null>(null)
  const [isTestingTelegram, setIsTestingTelegram] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteConfirmation, setDeleteConfirmation] = useState("")
  const [telegramStatus, setTelegramStatus] = useState<any>(null)
  const [isCheckingTelegram, setIsCheckingTelegram] = useState(false)

  const supabase = createClient()
  const router = useRouter()
  const toast = useToast()

  useEffect(() => {
    loadKioscos()
    loadUserProfile()
    loadNotificationPreferences()
  }, [])

  // Las preferencias (que SI frenan o dejan pasar el aviso de venta/stock bajo)
  // son globales por usuario, no por kiosko: se guardan con kiosko_id null.
  const loadNotificationPreferences = async () => {
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser()
    if (!authUser) return

    const { data: prefs } = await supabase
      .from("notification_preferences")
      .select("notify_sales, notify_low_stock, notify_daily_summary")
      .eq("profile_id", authUser.id)
      .is("kiosko_id", null)
      .maybeSingle()

    if (prefs) {
      setNotifications({
        lowStock: prefs.notify_low_stock ?? true,
        dailySummary: prefs.notify_daily_summary ?? false,
        newSales: prefs.notify_sales ?? true,
      })
    }
  }

  useEffect(() => {
    if (selectedKiosko) {
      loadKioskoConfig()
      loadKioskoData()
    }
  }, [selectedKiosko])

  const loadUserProfile = async () => {
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser()
    if (!authUser) return

    const { data: profile } = await supabase.from("profiles").select("full_name, role").eq("id", authUser.id).single()

    setUser({
      name: profile?.full_name || authUser.email?.split("@")[0] || "",
      email: authUser.email || "",
      role: profile?.role || "owner",
    })
  }

  const loadKioskoData = async () => {
    const { data, error } = await supabase
      .from("kioscos")
      .select("id, name, location, city, phone, cuit")
      .eq("id", selectedKiosko)
      .single()

    if (!error && data) {
      setKioskoData({
        id: data.id,
        name: data.name || "",
        location: data.location || "",
        city: data.city || "",
        phone: data.phone || "",
        cuit: data.cuit || "",
      })
    }

    // Aparte y con "*": si todavía no se corrió el script 247, no rompe la carga.
    const { data: extra } = await supabase.from("kioscos").select("*").eq("id", selectedKiosko).maybeSingle()
    const pct = clampDiscountPct(extra?.employee_discount_pct)
    setEmployeeDiscount(String(pct))
    setSavedEmployeeDiscount(pct)
  }

  const loadKioscos = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return

    const { data: kioscosData } = await supabase.from("kioscos").select("id, name").eq("owner_id", user.id)

    if (kioscosData && kioscosData.length > 0) {
      setKioscos(kioscosData)
      setSelectedKiosko(kioscosData[0].id)
    }
  }

  const ensureNotificationConfig = async (kioskoId: string) => {
    const { data: existing, error: selectError } = await supabase
      .from("notification_configs")
      .select("*")
      .eq("kiosko_id", kioskoId)
      .maybeSingle()

    if (selectError) {
      return null
    }

    if (existing) return existing

    const { data: created, error: insertError } = await supabase
      .from("notification_configs")
      .insert({
        kiosko_id: kioskoId,
        whatsapp_enabled: false,
        whatsapp_verified: false,
        telegram_enabled: false,
        telegram_verified: false,
      })
      .select("*")
      .single()

    if (insertError) {
      return null
    }

    return created
  }

  const loadKioskoConfig = async () => {
    const config = await ensureNotificationConfig(selectedKiosko)
    setNotificationConfig(config)

    if (!config) return

    setWhatsappConfig({
      enabled: !!config.whatsapp_enabled,
      phoneNumber: config.whatsapp_phone || "",
      notifyOnSale: true, // This seems to be hardcoded, might need to be fetched if it can be changed per kiosko
      verified: !!config.whatsapp_verified,
    })

    setTelegramConfig({
      enabled: !!config.telegram_enabled,
      chatId: config.telegram_chat_id || "",
      notifyOnSale: true, // This seems to be hardcoded, might need to be fetched if it can be changed per kiosko
      verified: !!config.telegram_verified,
    })
  }

  const handleSave = async () => {
    setIsSaving(true)

    try {
      // 1. Save kiosko data
      const { error: kioskoError } = await supabase
        .from("kioscos")
        .update({
          name: kioskoData.name,
          location: kioskoData.location,
          city: kioskoData.city,
          phone: kioskoData.phone,
          cuit: kioskoData.cuit,
          updated_at: new Date().toISOString(),
        })
        .eq("id", selectedKiosko)

      if (kioskoError) throw kioskoError

      // 1b. % de consumo de empleado (sólo si cambió)
      const newPct = clampDiscountPct(employeeDiscount)
      if (newPct !== savedEmployeeDiscount) {
        const { error: pctError } = await supabase
          .from("kioscos")
          .update({ employee_discount_pct: newPct })
          .eq("id", selectedKiosko)
        if (pctError) {
          toast.warning("No se pudo guardar el descuento de empleados", "Falta actualizar la base de datos (script 247).")
        } else {
          setSavedEmployeeDiscount(newPct)
          setEmployeeDiscount(String(newPct))
        }
      }

      // 2. Save notification config
      const config = notificationConfig || (await ensureNotificationConfig(selectedKiosko))
      if (!config) throw new Error("No se pudo cargar la configuración de notificaciones")

      const whatsappPhoneChanged = (config.whatsapp_phone || "") !== (whatsappConfig.phoneNumber || "")
      const telegramChatChanged = (config.telegram_chat_id || "") !== (telegramConfig.chatId || "")

      const { error } = await supabase
        .from("notification_configs")
        .update({
          whatsapp_enabled: whatsappConfig.enabled,
          whatsapp_phone: whatsappConfig.phoneNumber || null,
          whatsapp_verified: whatsappPhoneChanged ? false : !!config.whatsapp_verified,
          telegram_enabled: telegramConfig.enabled,
          telegram_chat_id: telegramConfig.chatId || null,
          telegram_verified: telegramChatChanged ? false : !!config.telegram_verified,
          updated_at: new Date().toISOString(),
        })
        .eq("kiosko_id", selectedKiosko)

      if (error) throw error

      // 3. TAMBIÉN guardar telegram_chat_id en profiles para vinculación del bot
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (user && telegramConfig.chatId) {
        await supabase
          .from("profiles")
          .update({
            telegram_chat_id: telegramConfig.chatId,
            whatsapp_phone: whatsappConfig.phoneNumber || null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", user.id)
      }

      // 4. Guardar las preferencias (estas SI frenan o dejan pasar el aviso real
      // de venta/stock bajo en /api/notifications/sale — antes los switches de
      // "Notificaciones" no se guardaban en ningun lado).
      if (user) {
        await supabase.from("notification_preferences").upsert(
          {
            profile_id: user.id,
            kiosko_id: null,
            notify_sales: notifications.newSales,
            notify_low_stock: notifications.lowStock,
            notify_daily_summary: notifications.dailySummary,
          },
          { onConflict: "profile_id,kiosko_id" },
        )
      }

      await loadKioskoConfig()
      await loadKioskoData()

      // Update kioscos list with new name
      setKioscos((prev) => prev.map((k) => (k.id === selectedKiosko ? { ...k, name: kioskoData.name } : k)))

      toast.success("Configuración guardada", "Los cambios se aplicaron correctamente")
    } catch (error) {
      console.error("Error saving configuration:", error)
      toast.error("Error al guardar", "No se pudo guardar la configuración")
    } finally {
      setIsSaving(false)
    }
  }

  const handleTestTelegram = async () => {
    if (!telegramConfig.chatId) {
      toast.warning("Falta información", "Ingresá tu Chat ID de Telegram")
      return
    }

    setIsTestingTelegram(true)

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        throw new Error("No se pudo obtener el usuario autenticado")
      }

      const { data: kioskoDataResult, error: kioskoCheckError } = await supabase
        .from("kioscos")
        .select("id, name, owner_id")
        .eq("id", selectedKiosko)
        .single()

      if (kioskoCheckError || !kioskoDataResult) {
        throw new Error("No se pudo verificar el kiosco")
      }

      if (kioskoDataResult.owner_id !== user.id) {
        throw new Error("No tenés permisos para modificar este kiosco")
      }

      // Update profiles with telegram_chat_id
      const { error: profileError } = await supabase
        .from("profiles")
        .update({
          telegram_chat_id: telegramConfig.chatId,
        })
        .eq("id", user.id)

      if (profileError) {
        throw profileError
      }

      // Now update notification_configs for the selected kiosko
      const config = notificationConfig || (await ensureNotificationConfig(selectedKiosko))
      if (!config) {
        throw new Error("No se pudo cargar la configuración de notificaciones")
      }

      const { error: configError } = await supabase
        .from("notification_configs")
        .update({
          telegram_chat_id: telegramConfig.chatId,
          telegram_enabled: true, // Ensure it's enabled if we're testing
          updated_at: new Date().toISOString(),
        })
        .eq("kiosko_id", selectedKiosko)

      if (configError) {
        throw configError
      }

      // Now send the test message
      const response = await fetch("/api/notifications/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId: telegramConfig.chatId,
          message: `✅ <b>¡Test exitoso!</b>\n\n🎉 Tu configuración de Telegram está funcionando correctamente.\n\n📱 Chat ID: <code>${telegramConfig.chatId}</code>\n🏪 Kiosco: ${kioskoDataResult.name || "Mi Kiosco"}\n\nAhora vas a recibir notificaciones de ventas automáticamente.\n\n💡 <b>Próximos pasos:</b>\n1. Presioná "Guardar cambios" abajo\n2. Usá /kioscos en el bot para ver tus kioscos`,
        }),
      })

      if (response.ok) {
        // Mark as verified on success
        await supabase
          .from("notification_configs")
          .update({
            telegram_verified: true,
            updated_at: new Date().toISOString(),
          })
          .eq("kiosko_id", selectedKiosko)

        setTelegramConfig({ ...telegramConfig, verified: true, enabled: true })
        await loadKioskoConfig()
        toast.success("¡Mensaje enviado!", "Revisá tu Telegram y usá /kioscos para verificar")
      } else {
        const errorText = await response.text()
        console.error("Telegram test send error:", errorText)
        toast.error(
          "Error al enviar",
          `Verificá que el Chat ID sea correcto. ${errorText ? `Detalle: ${errorText}` : ""}`,
        )
      }
    } catch (error: any) {
      console.error("Error testing Telegram:", error)
      toast.error("Error de conexión", error.message || "No se pudo enviar el mensaje de prueba")
    } finally {
      setIsTestingTelegram(false)
    }
  }

  // Función para verificar el estado del webhook de Telegram.
  // silent=true se usa en la carga automática al abrir la sección, para no
  // spamear toasts cada vez que alguien activa el switch.
  const checkTelegramStatus = async (silent = false) => {
    setIsCheckingTelegram(true)
    try {
      const response = await fetch("/api/telegram/setup")
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`)
      }
      const data = await response.json()
      setTelegramStatus(data)

      if (silent) return

      if (!data.configured) {
        toast.warning("Telegram no configurado", data.error || "Falta el token del bot o la URL del webhook.")
      } else if (data.webhook?.lastErrorMessage) {
        toast.error("Error en webhook", data.webhook.lastErrorMessage)
      } else {
        toast.success("Telegram OK", `Bot: @${data.bot?.username || "desconocido"}`)
      }
    } catch (error: any) {
      console.error("Error checking Telegram status:", error)
      if (!silent) toast.error("Error", `No se pudo verificar el estado de Telegram: ${error.message}`)
    } finally {
      setIsCheckingTelegram(false)
    }
  }

  // Trae el @username real del bot apenas se activa la seccion, asi el paso a
  // paso no muestra un nombre de bot viejo/equivocado hasta que alguien
  // toque "Verificar" a mano.
  useEffect(() => {
    if (telegramConfig.enabled && !telegramStatus) {
      checkTelegramStatus(true)
    }
  }, [telegramConfig.enabled])

  // Función para configurar el webhook de Telegram
  const setupTelegramWebhook = async () => {
    setIsCheckingTelegram(true)
    try {
      const response = await fetch("/api/telegram/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`)
      }
      const data = await response.json()

      if (data.success) {
        toast.success("Webhook configurado", "El bot de Telegram está listo para recibir mensajes.")
        await checkTelegramStatus() // Refresh status after setup
      } else {
        toast.error("Error", data.error || "No se pudo configurar el webhook. Verificá tu token.")
      }
    } catch (error: any) {
      console.error("Error setting up Telegram webhook:", error)
      toast.error("Error", `No se pudo configurar el webhook: ${error.message}`)
    } finally {
      setIsCheckingTelegram(false)
    }
  }

  const handlePhoneChange = (newPhone: string) => {
    setKioskoData({ ...kioskoData, phone: newPhone })
  }

  const handleDeleteAccount = async () => {
    if (deleteConfirmation !== "ELIMINAR") {
      toast.warning("Confirmación requerida", "Escribí ELIMINAR para confirmar")
      return
    }

    if (!confirm("Esta acción es irreversible. ¿Estás completamente seguro?")) {
      return
    }

    setIsDeleting(true)

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) return

      // Call the delete function (assuming this RPC exists in your Supabase setup)
      const { error: rpcError } = await supabase.rpc("delete_user_account", { user_id: user.id })

      if (rpcError) throw rpcError

      // Sign out
      await supabase.auth.signOut()
      router.push("/")
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "No se pudo eliminar la cuenta"
      console.error("Error deleting account:", error)
      toast.error("Error al eliminar", message)
    } finally {
      setIsDeleting(false)
    }
  }

  if (kioscos.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-foreground">Configuración</h1>
        <div className="border border-cyan-500/20 rounded-xl bg-card/50 p-12 text-center">
          <p className="text-muted-foreground">Primero debes crear un kiosco para configurar notificaciones.</p>
          <Button asChild className="mt-4">
            <a href="/dashboard/kioscos">Crear Kiosco</a>
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">Configuración</h1>
        <p className="text-muted-foreground text-sm">Administra la configuración de tu negocio</p>
      </div>

      <ModuleIntro id="configuracion">
        Acá configurás los datos de tu kiosco, qué métodos de pago aceptás, y cómo querés recibir avisos (por
        ejemplo cada venta por Telegram). Si tenés más de un kiosco, elegí cuál estás editando arriba.
      </ModuleIntro>

      {kioscos.length > 1 && (
        <div className="space-y-2">
          <Label className="text-muted-foreground">Seleccionar Kiosco</Label>
          <Select value={selectedKiosko} onValueChange={setSelectedKiosko}>
            <SelectTrigger className="bg-card border-cyan-500/20 text-foreground">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-card border-cyan-500/20">
              {kioscos.map((kiosko) => (
                <SelectItem key={kiosko.id} value={kiosko.id} className="text-foreground">
                  {kiosko.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <Tabs defaultValue="kiosko" className="w-full">
        <TabsList className="bg-card border border-cyan-500/10">
          <TabsTrigger value="kiosko" className="data-[state=active]:bg-cyan-500/20">
            Mi Kiosco
          </TabsTrigger>
          <TabsTrigger value="general" className="data-[state=active]:bg-cyan-500/20">
            General
          </TabsTrigger>
          <TabsTrigger value="notifications" className="data-[state=active]:bg-cyan-500/20">
            Notificaciones
          </TabsTrigger>
          <TabsTrigger value="danger" className="data-[state=active]:bg-red-500/20">
            Zona Peligrosa
          </TabsTrigger>
        </TabsList>

        {/* Mi Kiosco Tab */}
        <TabsContent value="kiosko" className="space-y-6 mt-6">
          <div className="rounded-xl border border-cyan-500/10 bg-card p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-lg bg-cyan-500/20 flex items-center justify-center">
                <Store className="w-5 h-5 text-cyan-400" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-foreground">Datos del Kiosco</h3>
                <p className="text-sm text-muted-foreground">Información de tu local que aparece en tickets y reportes</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-muted-foreground">Nombre del Kiosco</Label>
                <Input
                  value={kioskoData.name}
                  onChange={(e) => setKioskoData({ ...kioskoData, name: e.target.value })}
                  placeholder="Mi Kiosco Express"
                  className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-muted-foreground">CUIT</Label>
                <Input
                  value={kioskoData.cuit}
                  onChange={(e) => setKioskoData({ ...kioskoData, cuit: e.target.value })}
                  placeholder="20-12345678-9"
                  className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label className="text-muted-foreground">Dirección</Label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    value={kioskoData.location}
                    onChange={(e) => setKioskoData({ ...kioskoData, location: e.target.value })}
                    placeholder="Av. Corrientes 1234"
                    className="pl-10 bg-[#0d1424] border-cyan-500/20 text-foreground"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label className="text-muted-foreground">Ciudad</Label>
                <Input
                  value={kioskoData.city}
                  onChange={(e) => setKioskoData({ ...kioskoData, city: e.target.value })}
                  placeholder="Buenos Aires"
                  className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-muted-foreground">Teléfono del local</Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    value={kioskoData.phone}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    placeholder="+54 11 1234-5678"
                    className="pl-10 bg-[#0d1424] border-cyan-500/20 text-foreground"
                  />
                </div>
                <p className="text-xs text-muted-foreground">📱 Datos de contacto del kiosco (aparece en tickets y reportes).</p>
              </div>
              <div className="space-y-2">
                <Label className="text-muted-foreground">Descuento consumo empleado (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={employeeDiscount}
                  onChange={(e) => setEmployeeDiscount(e.target.value)}
                  placeholder="Ej: 15"
                  className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                />
                <p className="text-xs text-muted-foreground">
                  Se aplica cuando en Ventas marcás &quot;Consumo empleado&quot;. Los empleados no pueden cambiarlo.
                </p>
              </div>
            </div>

            <div className="mt-6 p-4 rounded-lg bg-cyan-500/10 border border-cyan-500/20">
              <p className="text-sm text-cyan-200">
                💡 <strong>Tip:</strong> Estos datos aparecen en los tickets de venta y reportes. Mantenerlos
                actualizados ayuda a identificar tu negocio.
              </p>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="general" className="space-y-6 mt-6">
          {/* User Profile */}
          <div className="rounded-xl border border-cyan-500/10 bg-card p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-lg bg-cyan-500/20 flex items-center justify-center">
                <User className="w-5 h-5 text-cyan-400" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-foreground">Mi Perfil</h3>
                <p className="text-sm text-muted-foreground">Tu información de cuenta</p>
              </div>
            </div>

            <div className="flex items-center gap-6">
              <div className="w-20 h-20 rounded-full bg-cyan-500/20 flex items-center justify-center text-cyan-400 font-bold text-2xl">
                {user.name?.charAt(0) || "U"}
              </div>
              <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-muted-foreground text-xs">Nombre</Label>
                  <p className="text-foreground font-medium">{user.name || "Sin nombre"}</p>
                </div>
                <div>
                  <Label className="text-muted-foreground text-xs">Email</Label>
                  <p className="text-foreground font-medium">{user.email}</p>
                </div>
                <div>
                  <Label className="text-muted-foreground text-xs">Rol</Label>
                  <p className="text-cyan-400 font-medium capitalize">{user.role === "owner" ? "Dueño" : user.role}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Payment Methods */}
          <div className="rounded-xl border border-cyan-500/10 bg-card p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-lg bg-cyan-500/20 flex items-center justify-center">
                <CreditCard className="w-5 h-5 text-cyan-400" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-foreground">Métodos de Pago</h3>
                <p className="text-sm text-muted-foreground">Habilita o deshabilita métodos de pago</p>
              </div>
            </div>

            <div className="space-y-4">
              {[
                { key: "cash", label: "Efectivo", desc: "Pagos en efectivo" },
                { key: "card", label: "Tarjeta", desc: "Débito y crédito" },
                { key: "qr", label: "QR", desc: "Mercado Pago, otros" },
                { key: "transfer", label: "Transferencia", desc: "Transferencia bancaria" },
              ].map((method) => (
                <div key={method.key} className="flex items-center justify-between p-4 rounded-lg bg-accent">
                  <div>
                    <p className="text-slate-900 font-medium">{method.label}</p>
                    <p className="text-sm text-slate-700">{method.desc}</p>
                  </div>
                  <Switch
                    checked={paymentMethods[method.key as keyof typeof paymentMethods]}
                    onCheckedChange={(checked) => setPaymentMethods({ ...paymentMethods, [method.key]: checked })}
                    className="data-[state=checked]:bg-cyan-500"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Security */}
          <div className="rounded-xl border border-cyan-500/10 bg-card p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-lg bg-cyan-500/20 flex items-center justify-center">
                <Shield className="w-5 h-5 text-cyan-400" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-foreground">Seguridad</h3>
                <p className="text-sm text-muted-foreground">Opciones de seguridad de tu cuenta</p>
              </div>
            </div>

            <div className="space-y-4">
              <Button variant="outline" className="border-cyan-500/20 text-muted-foreground hover:text-foreground bg-transparent">
                Cambiar contraseña
              </Button>
              <Button
                variant="outline"
                className="border-cyan-500/20 text-muted-foreground hover:text-foreground bg-transparent ml-3"
              >
                Activar 2FA
              </Button>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="notifications" className="space-y-6 mt-6">
          {/* Telegram Section */}
          <div className="rounded-xl border border-cyan-500/10 bg-card p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-lg bg-blue-500/20 flex items-center justify-center">
                <Send className="w-5 h-5 text-blue-400" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
                  Telegram Bot
                  {telegramConfig.verified && (
                    <span className="flex items-center gap-1 text-xs bg-green-500/20 text-green-400 px-2 py-1 rounded">
                      <CheckCircle className="w-3 h-3" />
                      Verificado
                    </span>
                  )}
                </h3>
                <p className="text-sm text-muted-foreground">
                  Recibí un aviso por cada venta, directo a tu Telegram. Solo vos (el dueño/gerente) lo ves — tus
                  vendedores no reciben estos mensajes.
                </p>
              </div>
              <Switch
                checked={telegramConfig.enabled}
                onCheckedChange={(checked) => setTelegramConfig({ ...telegramConfig, enabled: checked })}
                className="data-[state=checked]:bg-blue-500"
              />
            </div>

            {telegramConfig.enabled && (
              <div className="space-y-4 pt-4 border-t border-cyan-500/10">
                {/* Estado del bot: solo un indicador simple + accion para arreglarlo si hace falta. */}
                {telegramStatus && !telegramStatus.configured && (
                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-between gap-3">
                    <p className="text-xs text-amber-300">El bot todavía no está activado del todo.</p>
                    <Button
                      size="sm"
                      onClick={setupTelegramWebhook}
                      disabled={isCheckingTelegram}
                      className="bg-amber-500 hover:bg-amber-400 text-black text-xs shrink-0"
                    >
                      {isCheckingTelegram ? <Loader2 className="w-3 h-3 animate-spin" /> : "Activar"}
                    </Button>
                  </div>
                )}
                {telegramStatus?.webhook?.lastErrorMessage && (
                  <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20">
                    <p className="text-xs text-red-300">Hubo un problema con el bot: {telegramStatus.webhook.lastErrorMessage}</p>
                  </div>
                )}

                {/* Step by step guide */}
                <div className="p-4 rounded-lg bg-blue-500/10 border border-blue-500/20">
                  <p className="text-sm font-medium text-blue-400 mb-3">
                    📱 Cómo configurar Telegram (3 pasos simples):
                  </p>
                  <ol className="text-sm text-blue-200/90 space-y-3 list-decimal list-inside">
                    <li>
                      <span className="font-medium">Abrí Telegram</span> y buscá nuestro bot:{" "}
                      <span className="font-mono bg-blue-500/20 px-2 py-0.5 rounded">
                        {telegramStatus?.bot?.username ? `@${telegramStatus.bot.username}` : "el bot de Atlas One"}
                      </span>
                    </li>
                    <li>
                      <span className="font-medium">Mandá el mensaje</span>{" "}
                      <span className="font-mono bg-blue-500/20 px-2 py-0.5 rounded">/start</span> al bot
                    </li>
                    <li>
                      <span className="font-medium">El bot te va a responder con tu Chat ID</span> - Copialo y pegalo
                      abajo
                    </li>
                  </ol>
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">Tu Chat ID de Telegram</Label>
                  <div className="flex gap-2">
                    <Input
                      placeholder="Ej: 123456789"
                      value={telegramConfig.chatId}
                      onChange={(e) => setTelegramConfig({ ...telegramConfig, chatId: e.target.value })}
                      className="flex-1 bg-[#0d1424] border-cyan-500/20 text-foreground text-lg font-mono"
                    />
                    <Button
                      onClick={handleTestTelegram}
                      disabled={isTestingTelegram || !telegramConfig.chatId}
                      className="bg-blue-500 hover:bg-blue-400 text-foreground font-semibold px-6"
                    >
                      {isTestingTelegram ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Enviando...
                        </>
                      ) : telegramConfig.verified ? (
                        "✓ Probar de nuevo"
                      ) : (
                        "🧪 Probar"
                      )}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Pegá el Chat ID que te dio el bot y tocá "Probar" para verificar que todo funcione.
                  </p>
                </div>

                {telegramConfig.verified ? (
                  <div className="p-4 rounded-lg bg-green-500/10 border border-green-500/20 flex gap-3">
                    <CheckCircle className="w-5 h-5 text-green-400 flex-shrink-0 mt-0.5" />
                    <div className="text-sm text-green-200">
                      <p className="font-semibold mb-1">✅ Telegram configurado correctamente</p>
                      <p className="text-green-300/80">
                        Vas a recibir notificaciones de ventas automáticamente en este chat.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/20 flex gap-3">
                    <AlertCircle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
                    <div className="text-sm text-amber-200">
                      <p className="font-semibold mb-1">⚠️ Verificación pendiente</p>
                      <p className="text-amber-300/80">
                        Ingresá tu Chat ID y tocá "Probar" para verificar que todo funcione.
                      </p>
                    </div>
                  </div>
                )}

                <div className="p-4 rounded-lg bg-cyan-500/10 border border-cyan-500/20">
                  <p className="text-sm font-medium text-cyan-400 mb-3">🤖 ¿Qué podés hacer desde Telegram?</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div className="p-2 rounded bg-cyan-500/10">
                      <span className="font-mono text-cyan-300">/ventas</span>
                      <p className="text-muted-foreground text-xs mt-1">Ver ventas de hoy</p>
                    </div>
                    <div className="p-2 rounded bg-cyan-500/10">
                      <span className="font-mono text-cyan-300">/mes</span>
                      <p className="text-muted-foreground text-xs mt-1">Resumen del mes</p>
                    </div>
                    <div className="p-2 rounded bg-cyan-500/10">
                      <span className="font-mono text-cyan-300">/stock</span>
                      <p className="text-muted-foreground text-xs mt-1">Productos con poco stock</p>
                    </div>
                    <div className="p-2 rounded bg-cyan-500/10">
                      <span className="font-mono text-cyan-300">/ayuda</span>
                      <p className="text-muted-foreground text-xs mt-1">Ver todos los comandos</p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* WhatsApp Section - Marked as "Coming Soon" */}
          <div className="rounded-xl border border-cyan-500/10 bg-card p-6 relative overflow-hidden">
            {/* Coming Soon Overlay */}
            <div className="absolute inset-0 bg-card/80 backdrop-blur-sm z-10 flex flex-col items-center justify-center">
              <div className="bg-gradient-to-r from-green-500/20 to-emerald-500/20 px-6 py-3 rounded-full border border-green-500/30 mb-3">
                <span className="text-green-400 font-semibold text-lg">Proximamente</span>
              </div>
              <p className="text-muted-foreground text-sm text-center max-w-xs">
                La integracion con WhatsApp Business estara disponible pronto
              </p>
            </div>

            <div className="flex items-center justify-between mb-6 opacity-50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-green-500/20 flex items-center justify-center">
                  <MessageCircle className="w-5 h-5 text-green-400" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">WhatsApp Business</h3>
                  <p className="text-sm text-muted-foreground">Recibe notificaciones y consulta estadisticas por WhatsApp</p>
                </div>
              </div>
              <Switch checked={false} disabled className="data-[state=checked]:bg-green-500 opacity-50" />
            </div>

            <div className="space-y-4 pt-4 border-t border-cyan-500/10 opacity-50">
              <div className="p-4 rounded-lg bg-green-500/10 border border-green-500/20">
                <p className="text-sm font-medium text-green-400 mb-3">Funcionalidades planeadas:</p>
                <ul className="text-sm text-green-200/90 space-y-2 list-disc list-inside">
                  <li>Notificaciones de ventas en tiempo real</li>
                  <li>Consultar ventas del dia con un mensaje</li>
                  <li>Alertas de stock bajo automaticas</li>
                  <li>Resumen diario/semanal/mensual</li>
                </ul>
              </div>
            </div>
          </div>

          {/* Notifications */}
          <div className="rounded-xl border border-cyan-500/10 bg-card p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-lg bg-cyan-500/20 flex items-center justify-center">
                <Bell className="w-5 h-5 text-cyan-400" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-foreground">Notificaciones</h3>
                <p className="text-sm text-muted-foreground">Configura tus alertas</p>
              </div>
            </div>

            <div className="space-y-4">
              {[
                { key: "lowStock", label: "Stock bajo", desc: "Alerta cuando un producto tenga poco stock" },
                { key: "dailySummary", label: "Resumen diario", desc: "Recibe un resumen al final del día" },
                { key: "newSales", label: "Nuevas ventas", desc: "Notificación por cada venta" },
              ].map((notif) => (
                <div key={notif.key} className="flex items-center justify-between p-4 rounded-lg bg-accent">
                  <div>
                    <p className="text-slate-900 font-medium">{notif.label}</p>
                    <p className="text-sm text-slate-700">{notif.desc}</p>
                  </div>
                  <Switch
                    checked={notifications[notif.key as keyof typeof notifications]}
                    onCheckedChange={(checked) => setNotifications({ ...notifications, [notif.key]: checked })}
                    className="data-[state=checked]:bg-cyan-500"
                  />
                </div>
              ))}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="danger" className="space-y-6 mt-6">
          <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-6">
            <div className="flex items-start gap-3 mb-6">
              <div className="w-10 h-10 rounded-lg bg-red-500/20 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-red-400" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-semibold text-foreground mb-2">Eliminar Cuenta</h3>
                <p className="text-sm text-muted-foreground mb-4">
                  Esta acción eliminará permanentemente tu cuenta, todos tus kioscos, empleados, productos, ventas y
                  configuraciones. Esta acción no se puede deshacer.
                </p>

                <div className="space-y-4">
                  <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/20">
                    <p className="text-sm text-red-200 font-semibold mb-2">¿Qué se eliminará?</p>
                    <ul className="text-sm text-red-300/80 space-y-1 list-disc list-inside">
                      <li>Tu cuenta de usuario y perfil</li>
                      <li>Todos los kioscos de tu cadena</li>
                      <li>Todos los empleados y sus accesos</li>
                      <li>Todo el historial de ventas y productos</li>
                      <li>Todas las configuraciones y datos</li>
                    </ul>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-muted-foreground">
                      Para confirmar, escribe <span className="font-bold text-red-400">ELIMINAR</span>
                    </Label>
                    <Input
                      value={deleteConfirmation}
                      onChange={(e) => setDeleteConfirmation(e.target.value)}
                      placeholder="ELIMINAR"
                      className="bg-[#0d1424] border-red-500/30 text-foreground"
                    />
                  </div>

                  <Button
                    onClick={handleDeleteAccount}
                    disabled={isDeleting || deleteConfirmation !== "ELIMINAR"}
                    className="w-full bg-red-500 hover:bg-red-600 text-foreground"
                  >
                    {isDeleting ? "Eliminando cuenta..." : "Eliminar mi cuenta permanentemente"}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Save button */}
      <Button
        onClick={handleSave}
        disabled={isSaving}
        className="bg-cyan-500 hover:bg-cyan-400 text-black font-semibold gap-2"
      >
        <Save className="w-4 h-4" />
        {isSaving ? "Guardando..." : "Guardar Cambios"}
      </Button>
    </div>
  )
}
