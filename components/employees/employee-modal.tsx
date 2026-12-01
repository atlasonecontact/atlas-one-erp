"use client"

import type React from "react"
import { useState, useEffect } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { createClient } from "@/lib/supabase/client"
import {
  Copy,
  Check,
  User,
  Clock,
  Shield,
  Eye,
  EyeOff,
  RefreshCw,
  Calendar,
  Phone,
  MapPin,
  FileText,
  AlertCircle,
} from "lucide-react"
import { useFormValidation, FieldError } from "@/lib/hooks/use-form-validation"
import { useToast } from "@/components/ui/toast-provider"
import { DEFAULT_EMPLOYEE_PERMISSIONS, type EmployeePermissions } from "@/lib/hooks/use-employee-permissions"

// Types
type Shift = {
  id?: string
  day_of_week: number
  start_time: string
  end_time: string
  break_start?: string
  break_end?: string
  is_active: boolean
}

type Employee = {
  id: string
  name: string
  username: string
  email?: string
  phone?: string
  document_id?: string
  address?: string
  birth_date?: string
  emergency_contact?: string
  emergency_phone?: string
  position?: string
  custom_role: string | null
  salary?: number
  hourly_rate?: number
  hire_date?: string
  notes?: string
  permissions: EmployeePermissions
  status: string
  role_preset?: string | null
}

const DEFAULT_PERMISSIONS = DEFAULT_EMPLOYEE_PERMISSIONS

const ROLE_PRESETS: Record<string, { label: string; emoji: string; permissions: EmployeePermissions }> = {
  cajero: {
    label: "Cajero",
    emoji: "🛒",
    permissions: {
      ...DEFAULT_PERMISSIONS,
      can_sell: true,
      can_open_register: true,
      can_close_register: true,
      can_collect_payments: true,
      can_view_stock: true,
      can_view_products: true,
      can_process_returns: false,
      can_manage_inventory: false,
      can_receive_merchandise: false,
      can_stock_entry: false,
      can_create_internal_order: false,
      can_view_internal_orders: false,
      can_view_reports: false,
      can_manage_employees: false,
    },
  },
  stock: {
    label: "Operador de Stock",
    emoji: "📦",
    permissions: {
      ...DEFAULT_PERMISSIONS,
      can_sell: false,
      can_open_register: false,
      can_close_register: false,
      can_collect_payments: false,
      can_view_stock: true,
      can_view_products: true,
      can_manage_inventory: true,
      can_receive_merchandise: true,
      can_stock_entry: true,
      can_create_internal_order: true,
      can_view_internal_orders: true,
      can_approve_internal_orders: false,
      can_process_returns: false,
      can_view_reports: false,
      can_manage_employees: false,
    },
  },
  encargado: {
    label: "Encargado",
    emoji: "👔",
    permissions: {
      ...DEFAULT_PERMISSIONS,
      can_sell: true,
      can_open_register: true,
      can_close_register: true,
      can_collect_payments: true,
      can_process_returns: true,
      can_view_stock: true,
      can_manage_inventory: true,
      can_receive_merchandise: true,
      can_stock_entry: true,
      can_create_internal_order: true,
      can_view_internal_orders: true,
      can_approve_internal_orders: true,
      can_view_products: true,
      can_view_reports: true,
      can_manage_employees: true,
      can_export_catalog: true,
      can_manage_export_pricing: false,
    },
  },
  administrador: {
    label: "Administrador",
    emoji: "⚙️",
    permissions: Object.fromEntries(
      Object.keys(DEFAULT_PERMISSIONS).map((key) => [key, true]),
    ) as EmployeePermissions,
  },
}

const PERMISSION_GROUPS: { label: string; keys: (keyof EmployeePermissions)[] }[] = [
  { label: "Ventas", keys: ["can_sell", "can_collect_payments", "can_process_returns"] },
  { label: "Caja", keys: ["can_open_register", "can_close_register"] },
  { label: "Productos", keys: ["can_view_products", "can_manage_inventory"] },
  { label: "Stock", keys: ["can_view_stock", "can_receive_merchandise", "can_stock_entry"] },
  {
    label: "Pedidos internos",
    keys: ["can_create_internal_order", "can_view_internal_orders", "can_approve_internal_orders"],
  },
  { label: "Reportes", keys: ["can_view_reports"] },
  { label: "Empleados", keys: ["can_manage_employees"] },
  { label: "Exportar catálogo", keys: ["can_export_catalog", "can_manage_export_pricing"] },
]

type EmployeeModalProps = {
  open: boolean
  onClose: () => void
  employee: Employee | null
  onSuccess: () => void
  kioskoId: string
}

const DAYS = [
  { value: 1, label: "Lunes", short: "Lun" },
  { value: 2, label: "Martes", short: "Mar" },
  { value: 3, label: "Miércoles", short: "Mié" },
  { value: 4, label: "Jueves", short: "Jue" },
  { value: 5, label: "Viernes", short: "Vie" },
  { value: 6, label: "Sábado", short: "Sáb" },
  { value: 0, label: "Domingo", short: "Dom" },
]

export function EmployeeModal({ open, onClose, employee, onSuccess, kioskoId }: EmployeeModalProps) {
  const [activeTab, setActiveTab] = useState<"info" | "shifts" | "permissions">("info")
  const [isLoading, setIsLoading] = useState(false)
  const [showCredentials, setShowCredentials] = useState(false)
  const [copied, setCopied] = useState(false)
  const [shifts, setShifts] = useState<Shift[]>([])
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null)
  const [generatedCredentials, setGeneratedCredentials] = useState<{
    username: string
    email: string
    password: string
  } | null>(null)

  const MAX_MONEY = 9999999999.99

  const normalizeMoneyInput = (raw: string) => {
    // Allow only digits and one decimal separator
    const cleaned = raw.replace(/[^0-9.,]/g, "")
    const normalized = cleaned.replace(/,/g, ".")
    const parts = normalized.split(".")
    const integerPart = parts[0] || ""
    const decimalPart = parts[1] ? parts[1].slice(0, 2) : ""
    const next = decimalPart ? `${integerPart}.${decimalPart}` : integerPart

    if (!next) return ""
    const num = Number.parseFloat(next)
    if (Number.isNaN(num)) return ""

    if (num > MAX_MONEY) {
      return MAX_MONEY.toFixed(2)
    }
    return next
  }

  const supabase = createClient()
  const toast = useToast()

  // Form validation
  const { errors, validateForm, validateField, setFieldTouched, getFieldError, clearErrors } = useFormValidation<
    typeof formData
  >({
    name: {
      required: "El nombre es obligatorio",
      minLength: { value: 2, message: "Mínimo 2 caracteres" },
      maxLength: { value: 100, message: "Máximo 100 caracteres" },
    },
    email: {
      email: "Email inválido",
    },
    phone: {
      phone: "Teléfono inválido",
    },
    salary: {
      min: { value: 0, message: "El salario no puede ser negativo" },
      max: { value: MAX_MONEY, message: `Máximo permitido: ${MAX_MONEY.toLocaleString("es-AR")}` },
    },
    hourly_rate: {
      min: { value: 0, message: "El valor por hora no puede ser negativo" },
      max: { value: MAX_MONEY, message: `Máximo permitido: ${MAX_MONEY.toLocaleString("es-AR")}` },
    },
  })

  // Generate secure random password (12+ chars with mixed case, numbers, symbols)
  const generatePassword = () => {
    const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    const lower = "abcdefghjkmnpqrstuvwxyz"
    const numbers = "23456789"
    const symbols = "!@#$%&*"
    const allChars = upper + lower + numbers + symbols

    // Ensure at least one of each type
    let password = ""
    password += upper.charAt(Math.floor(Math.random() * upper.length))
    password += lower.charAt(Math.floor(Math.random() * lower.length))
    password += numbers.charAt(Math.floor(Math.random() * numbers.length))
    password += symbols.charAt(Math.floor(Math.random() * symbols.length))

    // Fill rest randomly (12 chars total)
    for (let i = 0; i < 8; i++) {
      password += allChars.charAt(Math.floor(Math.random() * allChars.length))
    }

    // Shuffle the password
    return password
      .split("")
      .sort(() => Math.random() - 0.5)
      .join("")
  }

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    document_id: "",
    address: "",
    birth_date: "",
    emergency_contact: "",
    emergency_phone: "",
    position: "",
    custom_role: "",
    salary: "",
    hourly_rate: "",
    hire_date: "",
    notes: "",
    permissions: { ...DEFAULT_PERMISSIONS },
    status: "active",
  })

  // Load employee data and shifts
  useEffect(() => {
    if (employee) {
      setFormData({
        name: employee.name || "",
        email: employee.email || "",
        phone: employee.phone || "",
        document_id: employee.document_id || "",
        address: employee.address || "",
        birth_date: employee.birth_date || "",
        emergency_contact: employee.emergency_contact || "",
        emergency_phone: employee.emergency_phone || "",
        position: employee.position || "",
        custom_role: employee.custom_role || "",
        salary: employee.salary?.toString() || "",
        hourly_rate: employee.hourly_rate?.toString() || "",
        hire_date: employee.hire_date || "",
        notes: employee.notes || "",
        permissions: { ...DEFAULT_PERMISSIONS, ...(employee.permissions || {}) },
        status: employee.status || "active",
      })
      setSelectedPreset(employee.role_preset || null)
      loadShifts(employee.id)
    } else {
      resetForm()
      setSelectedPreset(null)
    }
    setGeneratedCredentials(null)
    setShowCredentials(false)
    setActiveTab("info")
  }, [employee, open])

  const resetForm = () => {
    setFormData({
      name: "",
      email: "",
      phone: "",
      document_id: "",
      address: "",
      birth_date: "",
      emergency_contact: "",
      emergency_phone: "",
      position: "",
      custom_role: "",
      salary: "",
      hourly_rate: "",
      hire_date: "",
      notes: "",
      permissions: { ...DEFAULT_PERMISSIONS },
      status: "active",
    })
    setShifts([])
  }

  const loadShifts = async (employeeId: string) => {
    const { data } = await supabase
      .from("employee_shifts")
      .select("*")
      .eq("employee_id", employeeId)
      .order("day_of_week")

    if (data) {
      setShifts(
        data.map((s) => ({
          id: s.id,
          day_of_week: s.day_of_week,
          start_time: s.start_time,
          end_time: s.end_time,
          break_start: s.break_start,
          break_end: s.break_end,
          is_active: s.is_active,
        })),
      )
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    // Validate form
    if (!validateForm(formData)) {
      toast.warning("Revisa los campos", "Hay errores en el formulario")
      return
    }

    setIsLoading(true)

    try {
      if (employee) {
        // Update existing employee
        const { error } = await supabase
          .from("employees")
          .update({
            name: formData.name.trim(),
            phone: formData.phone || null,
            document_id: formData.document_id || null,
            address: formData.address || null,
            birth_date: formData.birth_date || null,
            emergency_contact: formData.emergency_contact || null,
            emergency_phone: formData.emergency_phone || null,
            position: formData.position || null,
            custom_role: formData.custom_role || null,
            salary: formData.salary ? Number.parseFloat(formData.salary) : null,
            hourly_rate: formData.hourly_rate ? Number.parseFloat(formData.hourly_rate) : null,
            notes: formData.notes || null,
            permissions: formData.permissions,
            status: formData.status,
            role_preset: selectedPreset,
            updated_at: new Date().toISOString(),
          })
          .eq("id", employee.id)

        if (error) throw error

        // Save shifts
        await saveShifts(employee.id)

        toast.success("Empleado actualizado", `${formData.name} fue actualizado correctamente`)
        onSuccess()
        onClose()
      } else {
        // Create new employee
        const username = formData.name
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]/g, "")
          .substring(0, 20)

        const uniqueUsername = `${username}_${Date.now().toString(36)}`
        const password = generatePassword()

        // Generate email for the employee (use provided or generate one)
        const employeeEmail = formData.email || `${uniqueUsername}@empleado.atlasone.app`

        let authUserId: string | null = null

        // Create auth user server-side (doesn't switch the current session)
        const createAuthRes = await fetch("/api/employees/create-user", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kioskoId,
            email: employeeEmail,
            password,
            fullName: formData.name.trim(),
          }),
        })

        const createAuthJson = await createAuthRes.json().catch(() => ({}))
        if (!createAuthRes.ok) {
          throw new Error(createAuthJson?.error || "No se pudo crear el usuario del empleado")
        }

        authUserId = createAuthJson.userId

        const { data: newEmployee, error: insertError } = await supabase
          .from("employees")
          .insert({
            kiosko_id: kioskoId,
            user_id: authUserId,
            name: formData.name.trim(),
            username: uniqueUsername,
            email: employeeEmail,
            temp_password: password, // Store temp password for owner reference
            phone: formData.phone || null,
            document_id: formData.document_id || null,
            address: formData.address || null,
            birth_date: formData.birth_date || null,
            emergency_contact: formData.emergency_contact || null,
            emergency_phone: formData.emergency_phone || null,
            position: formData.position || null,
            custom_role: formData.custom_role || null,
            salary: formData.salary ? Number.parseFloat(formData.salary) : null,
            hourly_rate: formData.hourly_rate ? Number.parseFloat(formData.hourly_rate) : null,
            hire_date: formData.hire_date || new Date().toISOString().split("T")[0],
            notes: formData.notes || null,
            permissions: formData.permissions,
            status: formData.status,
            role_preset: selectedPreset,
            must_change_password: true,
          })
          .select()
          .single()

        if (insertError) throw insertError

        // Save shifts for new employee
        if (newEmployee && shifts.length > 0) {
          await saveShifts(newEmployee.id)
        }

        setGeneratedCredentials({
          username: uniqueUsername,
          email: employeeEmail,
          password: password,
        })
        setShowCredentials(true)
        toast.success("Empleado creado", `${formData.name} fue agregado correctamente`)
        onSuccess()
      }
    } catch (error: any) {
      console.error("Error:", error)
      // Better error messages
      let errorMessage = error.message || "Error desconocido"

      if (errorMessage.includes("duplicate") || errorMessage.includes("unique")) {
        errorMessage = "Ya existe un empleado con ese email o usuario"
      } else if (errorMessage.includes("permission") || errorMessage.includes("policy")) {
        errorMessage = "No tenés permisos para crear empleados en este kiosco"
      } else if (errorMessage.includes("foreign key")) {
        errorMessage = "Error de configuración. Verificá que el kiosco exista"
      } else if (errorMessage.includes("network") || errorMessage.includes("fetch")) {
        errorMessage = "Error de conexión. Verificá tu internet e intentá de nuevo"
      }

      toast.error("Error al guardar empleado", errorMessage)
    } finally {
      setIsLoading(false)
    }
  }

  const saveShifts = async (employeeId: string) => {
    // Delete existing shifts
    await supabase.from("employee_shifts").delete().eq("employee_id", employeeId)

    // Insert new shifts
    const shiftsToInsert = shifts
      .filter((s) => s.start_time && s.end_time)
      .map((s) => ({
        employee_id: employeeId,
        kiosko_id: kioskoId,
        day_of_week: s.day_of_week,
        start_time: s.start_time,
        end_time: s.end_time,
        break_start: s.break_start || null,
        break_end: s.break_end || null,
        is_active: s.is_active,
      }))

    if (shiftsToInsert.length > 0) {
      await supabase.from("employee_shifts").insert(shiftsToInsert)
    }
  }

  const toggleShiftDay = (dayValue: number) => {
    const existingShift = shifts.find((s) => s.day_of_week === dayValue)
    if (existingShift) {
      setShifts(shifts.filter((s) => s.day_of_week !== dayValue))
    } else {
      setShifts([
        ...shifts,
        {
          day_of_week: dayValue,
          start_time: "08:00",
          end_time: "16:00",
          is_active: true,
        },
      ])
    }
  }

  const updateShift = (dayValue: number, field: keyof Shift, value: string | boolean) => {
    setShifts(shifts.map((s) => (s.day_of_week === dayValue ? { ...s, [field]: value } : s)))
  }

  const copyCredentials = async () => {
    if (!generatedCredentials) return
    const text = `Empleado: ${formData.name}\nEmail: ${generatedCredentials.email}\nContraseña: ${generatedCredentials.password}\nUsuario: ${generatedCredentials.username}`
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  // Credentials screen after creation
  if (showCredentials && generatedCredentials) {
    return (
      <Dialog open={open} onOpenChange={onClose}>
        <DialogContent className="sm:max-w-[550px] bg-card border-cyan-500/20">
          <DialogHeader>
            <DialogTitle className="text-foreground">Empleado Creado Exitosamente</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="bg-green-500/10 border border-green-500/20 rounded-lg p-4">
              <div className="flex gap-3">
                <Check className="w-5 h-5 text-green-400 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-green-200">
                  <p className="font-semibold mb-1">Empleado registrado</p>
                  <p className="text-green-300/80">
                    <span className="font-medium">{formData.name}</span> fue agregado correctamente.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-2">
                <Label className="text-muted-foreground">Nombre</Label>
                <Input value={formData.name} readOnly className="bg-popover border-cyan-500/20 text-foreground" />
              </div>

              {/* Login credentials */}
              <div className="bg-cyan-500/5 border border-cyan-500/20 rounded-lg p-4 space-y-3">
                <p className="text-sm font-medium text-cyan-400">Credenciales de Acceso al Sistema</p>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">Email</Label>
                  <Input
                    value={generatedCredentials.email}
                    readOnly
                    className="bg-popover border-cyan-500/20 text-foreground font-mono text-sm"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">Contraseña</Label>
                  <Input
                    value={generatedCredentials.password}
                    readOnly
                    className="bg-popover border-cyan-500/20 text-foreground font-mono text-lg tracking-wider"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label className="text-muted-foreground">Usuario</Label>
                  <Input
                    value={generatedCredentials.username}
                    readOnly
                    className="bg-popover border-cyan-500/20 text-foreground font-mono text-sm"
                  />
                </div>
              </div>

              <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-3 text-xs text-amber-200">
                ⚠️ Guardá estas credenciales, no se van a volver a mostrar. En su primer ingreso, {formData.name || "el empleado"}{" "}
                va a tener que crear su propia contraseña.
              </div>
            </div>

            <div className="bg-yellow-500/10 border border-yellow-500/20 rounded-lg p-3">
              <div className="flex gap-2 text-yellow-400 text-sm">
                <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <div>
                  <p className="font-medium">¡IMPORTANTE! Guarda estas credenciales.</p>
                  <p className="text-yellow-300/80 mt-1">
                    El empleado usará el email y contraseña para iniciar sesión.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex gap-3 pt-4">
              <Button
                variant="outline"
                onClick={copyCredentials}
                className="flex-1 border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10 bg-transparent"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 mr-2" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 mr-2" />
                    Copiar Todo
                  </>
                )}
              </Button>
              <Button onClick={onClose} className="flex-1 bg-cyan-500 hover:bg-cyan-400 text-black">
                Cerrar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  // Main form
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[600px] bg-card border-cyan-500/20 max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-foreground">{employee ? "Editar Empleado" : "Agregar Nuevo Empleado"}</DialogTitle>
        </DialogHeader>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-cyan-500/10 pb-2">
          <button
            type="button"
            onClick={() => setActiveTab("info")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors ${
              activeTab === "info" ? "bg-cyan-500/20 text-cyan-400" : "text-muted-foreground hover:text-foreground hover:bg-accent"
            }`}
          >
            <User className="w-4 h-4" />
            Información
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("shifts")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors ${
              activeTab === "shifts"
                ? "bg-cyan-500/20 text-cyan-400"
                : "text-muted-foreground hover:text-foreground hover:bg-accent"
            }`}
          >
            <Clock className="w-4 h-4" />
            Turnos
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("permissions")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors ${
              activeTab === "permissions"
                ? "bg-cyan-500/20 text-cyan-400"
                : "text-muted-foreground hover:text-foreground hover:bg-accent"
            }`}
          >
            <Shield className="w-4 h-4" />
            Permisos
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto">
          {/* Tab: Info */}
          {activeTab === "info" && (
            <div className="space-y-4 py-4">
              {/* Basic Info - Name, Document, Position */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="name" className="text-muted-foreground">
                    Nombre Completo <span className="text-red-400">*</span>
                  </Label>
                  <Input
                    id="name"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="Juan Pérez"
                    className={`bg-popover border-cyan-500/20 text-foreground ${errors.name ? "border-red-500" : ""}`}
                    required
                  />
                  <FieldError error={errors.name} />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="document_id" className="text-muted-foreground">
                    DNI / Documento
                  </Label>
                  <Input
                    id="document_id"
                    value={formData.document_id}
                    onChange={(e) => setFormData({ ...formData, document_id: e.target.value })}
                    placeholder="12.345.678"
                    className="bg-popover border-cyan-500/20 text-foreground"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="position" className="text-muted-foreground">
                    Puesto
                  </Label>
                  <Input
                    id="position"
                    value={formData.position}
                    onChange={(e) => setFormData({ ...formData, position: e.target.value })}
                    placeholder="Cajero"
                    className="bg-popover border-cyan-500/20 text-foreground"
                  />
                </div>
              </div>

              {/* Contact Info */}
              <div className="pt-2">
                <h4 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2">
                  <Phone className="w-4 h-4" />
                  Contacto
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="phone" className="text-muted-foreground">
                      Teléfono
                    </Label>
                    <Input
                      id="phone"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      onBlur={() => {
                        setFieldTouched("phone")
                        validateField("phone", formData.phone)
                      }}
                      placeholder="+54 11 1234-5678"
                      className={`bg-popover border-cyan-500/20 text-foreground ${errors.phone ? "border-red-500" : ""}`}
                    />
                    <FieldError error={errors.phone} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="email" className="text-muted-foreground">
                      Email <span className="text-muted-foreground text-xs">(opcional)</span>
                    </Label>
                    <Input
                      id="email"
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      onBlur={() => {
                        setFieldTouched("email")
                        validateField("email", formData.email)
                      }}
                      placeholder="empleado@email.com"
                      className={`bg-popover border-cyan-500/20 text-foreground ${errors.email ? "border-red-500" : ""}`}
                    />
                    <FieldError error={errors.email} />
                    <p className="text-xs text-muted-foreground">
                      Se usará para inicio de sesión. Si no se ingresa, se genera automáticamente.
                    </p>
                  </div>
                </div>
              </div>

              {/* Dates & Salary */}
              <div className="pt-2">
                <h4 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2">
                  <Calendar className="w-4 h-4" />
                  Fechas y Salario
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="hire_date" className="text-muted-foreground">
                      Ingreso
                    </Label>
                    <Input
                      id="hire_date"
                      type="date"
                      value={formData.hire_date}
                      onChange={(e) => setFormData({ ...formData, hire_date: e.target.value })}
                      className="bg-popover border-cyan-500/20 text-foreground"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="birth_date" className="text-muted-foreground">
                      Fecha Nac.
                    </Label>
                    <Input
                      id="birth_date"
                      type="date"
                      value={formData.birth_date}
                      onChange={(e) => setFormData({ ...formData, birth_date: e.target.value })}
                      className="bg-popover border-cyan-500/20 text-foreground"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="salary" className="text-muted-foreground">
                      Salario $
                    </Label>
                    <Input
                      id="salary"
                      value={formData.salary}
                      inputMode="decimal"
                      onChange={(e) => {
                        const next = normalizeMoneyInput(e.target.value)
                        if (next === MAX_MONEY.toFixed(2) && e.target.value !== next) {
                          toast.warning("Monto muy grande", `Máximo permitido: ${MAX_MONEY.toLocaleString("es-AR")}`)
                        }
                        setFormData({ ...formData, salary: next })
                      }}
                      onBlur={() => {
                        setFieldTouched("salary")
                        validateField("salary", formData.salary)
                      }}
                      placeholder="50000"
                      className={`bg-popover border-cyan-500/20 text-foreground ${errors.salary ? "border-red-500" : ""}`}
                    />
                    <FieldError error={errors.salary} />
                  </div>
                </div>
              </div>

              {/* Address */}
              <div className="space-y-2">
                <Label htmlFor="address" className="text-muted-foreground flex items-center gap-2">
                  <MapPin className="w-4 h-4" />
                  Dirección
                </Label>
                <Input
                  id="address"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="Av. Corrientes 1234, CABA"
                  className="bg-popover border-cyan-500/20 text-foreground"
                />
              </div>

              {/* Emergency Contact */}
              <div className="pt-2">
                <h4 className="text-sm font-medium text-muted-foreground mb-3">Contacto de Emergencia</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="emergency_contact" className="text-muted-foreground">
                      Nombre
                    </Label>
                    <Input
                      id="emergency_contact"
                      value={formData.emergency_contact}
                      onChange={(e) => setFormData({ ...formData, emergency_contact: e.target.value })}
                      placeholder="María García"
                      className="bg-popover border-cyan-500/20 text-foreground"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="emergency_phone" className="text-muted-foreground">
                      Teléfono
                    </Label>
                    <Input
                      id="emergency_phone"
                      value={formData.emergency_phone}
                      onChange={(e) => setFormData({ ...formData, emergency_phone: e.target.value })}
                      placeholder="+54 11 9876-5432"
                      className="bg-popover border-cyan-500/20 text-foreground"
                    />
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div className="space-y-2">
                <Label htmlFor="notes" className="text-muted-foreground flex items-center gap-2">
                  <FileText className="w-4 h-4" />
                  Notas
                </Label>
                <textarea
                  id="notes"
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Observaciones sobre el empleado..."
                  rows={3}
                  className="w-full bg-popover border border-cyan-500/20 text-foreground rounded-md p-3 text-sm resize-none focus:border-cyan-500/50 outline-none"
                />
              </div>
            </div>
          )}

          {/* Tab: Shifts */}
          {activeTab === "shifts" && (
            <div className="space-y-4 py-4">
              <p className="text-sm text-muted-foreground mb-4">
                Selecciona los días que trabaja el empleado y configura sus horarios.
              </p>

              {/* Day selector */}
              <div className="flex gap-2 flex-wrap">
                {DAYS.map((day) => {
                  const hasShift = shifts.some((s) => s.day_of_week === day.value)
                  return (
                    <button
                      key={day.value}
                      type="button"
                      onClick={() => toggleShiftDay(day.value)}
                      className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                        hasShift
                          ? "bg-cyan-500/20 text-cyan-400 border border-cyan-500/30"
                          : "bg-muted text-muted-foreground border border-transparent hover:bg-accent"
                      }`}
                    >
                      {day.short}
                    </button>
                  )
                })}
              </div>

              {/* Shift details */}
              <div className="space-y-3 mt-4">
                {DAYS.filter((day) => shifts.some((s) => s.day_of_week === day.value)).map((day) => {
                  const shift = shifts.find((s) => s.day_of_week === day.value)!
                  return (
                    <div key={day.value} className="p-4 rounded-lg bg-muted border border-cyan-500/10">
                      <div className="flex items-center justify-between mb-3">
                        <span className="font-medium text-foreground">{day.label}</span>
                        <button
                          type="button"
                          onClick={() => toggleShiftDay(day.value)}
                          className="text-red-400 text-xs hover:text-red-300"
                        >
                          Quitar
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">Entrada</Label>
                          <Input
                            type="time"
                            value={shift.start_time}
                            onChange={(e) => updateShift(day.value, "start_time", e.target.value)}
                            className="bg-popover border-cyan-500/20 text-foreground text-sm"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">Salida</Label>
                          <Input
                            type="time"
                            value={shift.end_time}
                            onChange={(e) => updateShift(day.value, "end_time", e.target.value)}
                            className="bg-popover border-cyan-500/20 text-foreground text-sm"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">Break inicio</Label>
                          <Input
                            type="time"
                            value={shift.break_start || ""}
                            onChange={(e) => updateShift(day.value, "break_start", e.target.value)}
                            className="bg-popover border-cyan-500/20 text-foreground text-sm"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">Break fin</Label>
                          <Input
                            type="time"
                            value={shift.break_end || ""}
                            onChange={(e) => updateShift(day.value, "break_end", e.target.value)}
                            className="bg-popover border-cyan-500/20 text-foreground text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  )
                })}

                {shifts.length === 0 && (
                  <div className="text-center py-8 text-muted-foreground">
                    <Clock className="w-12 h-12 mx-auto mb-3 opacity-50" />
                    <p>No hay turnos configurados</p>
                    <p className="text-sm">Selecciona los días de trabajo arriba</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab: Permissions */}
          {activeTab === "permissions" && (
            <div className="space-y-4 py-4">
              <div className="space-y-3">
                <Label className="text-muted-foreground">¿Qué puede hacer este empleado?</Label>
                <p className="text-xs text-muted-foreground">
                  Elegí un rol para autocompletar los permisos. Después podés ajustarlos a mano.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {Object.entries(ROLE_PRESETS).map(([key, preset]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setSelectedPreset(key)
                        setFormData({ ...formData, permissions: { ...preset.permissions } })
                      }}
                      className={`p-2.5 rounded-lg text-xs font-medium border transition-colors text-center ${
                        selectedPreset === key
                          ? "bg-cyan-500/20 border-cyan-500/50 text-cyan-300"
                          : "bg-muted border-cyan-500/10 text-muted-foreground hover:bg-accent"
                      }`}
                    >
                      <span className="block text-base mb-1">{preset.emoji}</span>
                      {preset.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setSelectedPreset("personalizado")}
                    className={`p-2.5 rounded-lg text-xs font-medium border transition-colors text-center ${
                      selectedPreset === "personalizado"
                        ? "bg-cyan-500/20 border-cyan-500/50 text-cyan-300"
                        : "bg-muted border-cyan-500/10 text-muted-foreground hover:bg-accent"
                    }`}
                  >
                    <span className="block text-base mb-1">🛠️</span>
                    Personalizado
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <Label className="text-muted-foreground">Permisos del empleado</Label>

                <div className="space-y-2">
                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_sell"
                      checked={formData.permissions.can_sell}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_sell: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_sell" className="text-sm text-foreground cursor-pointer block">
                        Puede realizar ventas
                      </label>
                      <p className="text-xs text-muted-foreground">Acceso al punto de venta</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_open_register"
                      checked={formData.permissions.can_open_register}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_open_register: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_open_register" className="text-sm text-foreground cursor-pointer block">
                        💵 Abrir caja
                      </label>
                      <p className="text-xs text-muted-foreground">Abrir una caja/turno asignado</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_close_register"
                      checked={formData.permissions.can_close_register}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_close_register: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_close_register" className="text-sm text-foreground cursor-pointer block">
                        💰 Cerrar caja
                      </label>
                      <p className="text-xs text-muted-foreground">Realizar el cierre de su caja</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_collect_payments"
                      checked={formData.permissions.can_collect_payments}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_collect_payments: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_collect_payments" className="text-sm text-foreground cursor-pointer block">
                        💳 Cobrar
                      </label>
                      <p className="text-xs text-muted-foreground">Efectivo, tarjetas, QR, wallets, etc.</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_process_returns"
                      checked={formData.permissions.can_process_returns}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_process_returns: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_process_returns" className="text-sm text-foreground cursor-pointer block">
                        ↩️ Devoluciones
                      </label>
                      <p className="text-xs text-muted-foreground">Según límites configurados</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_view_reports"
                      checked={formData.permissions.can_view_reports}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_view_reports: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_view_reports" className="text-sm text-foreground cursor-pointer block">
                        Puede ver reportes
                      </label>
                      <p className="text-xs text-muted-foreground">Acceso a estadísticas y ventas</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_view_stock"
                      checked={formData.permissions.can_view_stock}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_view_stock: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_view_stock" className="text-sm text-foreground cursor-pointer block">
                        📦 Consultar stock
                      </label>
                      <p className="text-xs text-muted-foreground">Ver disponibilidad</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_manage_inventory"
                      checked={formData.permissions.can_manage_inventory}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_manage_inventory: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_manage_inventory" className="text-sm text-foreground cursor-pointer block">
                        Puede gestionar inventario
                      </label>
                      <p className="text-xs text-muted-foreground">Agregar/editar productos y stock</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_receive_merchandise"
                      checked={formData.permissions.can_receive_merchandise}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_receive_merchandise: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_receive_merchandise" className="text-sm text-foreground cursor-pointer block">
                        📥 Recibir mercadería
                      </label>
                      <p className="text-xs text-muted-foreground">Registrar que llegó mercadería</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_stock_entry"
                      checked={formData.permissions.can_stock_entry}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_stock_entry: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_stock_entry" className="text-sm text-foreground cursor-pointer block">
                        📦 Ingresar mercadería a stock
                      </label>
                      <p className="text-xs text-muted-foreground">Confirmar recepción y aumentar stock</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_create_internal_order"
                      checked={formData.permissions.can_create_internal_order}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_create_internal_order: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_create_internal_order" className="text-sm text-foreground cursor-pointer block">
                        📝 Crear pedido interno
                      </label>
                      <p className="text-xs text-muted-foreground">Solicitar productos que faltan</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_view_internal_orders"
                      checked={formData.permissions.can_view_internal_orders}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_view_internal_orders: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_view_internal_orders" className="text-sm text-foreground cursor-pointer block">
                        🔄 Consultar pedidos internos
                      </label>
                      <p className="text-xs text-muted-foreground">Ver estado de sus solicitudes</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_approve_internal_orders"
                      checked={formData.permissions.can_approve_internal_orders}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_approve_internal_orders: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_approve_internal_orders" className="text-sm text-foreground cursor-pointer block">
                        ✅ Aprobar pedidos internos
                      </label>
                      <p className="text-xs text-muted-foreground">Decidir de qué local sale la mercadería y moverla</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_view_products"
                      checked={formData.permissions.can_view_products}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_view_products: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_view_products" className="text-sm text-foreground cursor-pointer block">
                        🏷️ Consultar productos
                      </label>
                      <p className="text-xs text-muted-foreground">Ver catálogo, precios de venta y stock</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_manage_employees"
                      checked={formData.permissions.can_manage_employees}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_manage_employees: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-green-500"
                    />
                    <div>
                      <label htmlFor="can_manage_employees" className="text-sm text-foreground cursor-pointer block">
                        Puede gestionar empleados
                      </label>
                      <p className="text-xs text-muted-foreground">Ver y editar otros empleados</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_export_catalog"
                      checked={formData.permissions.can_export_catalog}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_export_catalog: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_export_catalog" className="text-sm text-foreground cursor-pointer block">
                        📤 Exportar catálogo
                      </label>
                      <p className="text-xs text-muted-foreground">Descargar listas de productos y ver el historial</p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 p-3 rounded-lg bg-muted hover:bg-accent transition-colors">
                    <Checkbox
                      id="can_manage_export_pricing"
                      checked={formData.permissions.can_manage_export_pricing}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          permissions: { ...formData.permissions, can_manage_export_pricing: checked as boolean },
                        })
                      }
                      className="border-cyan-500/30 data-[state=checked]:bg-cyan-500"
                    />
                    <div>
                      <label htmlFor="can_manage_export_pricing" className="text-sm text-foreground cursor-pointer block">
                        Puede definir precios por plataforma
                      </label>
                      <p className="text-xs text-muted-foreground">Crear y editar los aumentos para Rappi, PedidosYa, etc.</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-lg bg-muted border border-cyan-500/10 space-y-2">
                <Label className="text-muted-foreground text-xs uppercase tracking-wide">Resumen de acceso</Label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1">
                  {PERMISSION_GROUPS.map((group) => {
                    const hasAccess = group.keys.some((key) => formData.permissions[key])
                    return (
                      <div key={group.label} className="flex items-center gap-1.5 text-xs">
                        <span>{hasAccess ? "🟢" : "🔴"}</span>
                        <span className={hasAccess ? "text-muted-foreground" : "text-muted-foreground"}>{group.label}</span>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="pt-4 space-y-2">
                <Label className="text-muted-foreground">Estado del empleado</Label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { value: "active", label: "Activo", emoji: "🟢" },
                    { value: "suspended", label: "Suspendido", emoji: "🟡" },
                    { value: "inactive", label: "Desactivado", emoji: "🔴" },
                  ].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setFormData({ ...formData, status: option.value })}
                      className={`p-2.5 rounded-lg text-xs font-medium border transition-colors text-center ${
                        formData.status === option.value
                          ? "bg-cyan-500/20 border-cyan-500/50 text-cyan-300"
                          : "bg-muted border-cyan-500/10 text-muted-foreground hover:bg-accent"
                      }`}
                    >
                      <span className="block text-base mb-1">{option.emoji}</span>
                      {option.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Suspendido y Desactivado bloquean el acceso sin borrar su historial. Usá Suspendido para pausas
                  temporales.
                </p>
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="flex gap-3 pt-4 border-t border-cyan-500/10 mt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="flex-1 border-cyan-500/30 text-cyan-400 bg-transparent"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={isLoading || !formData.name}
              className="flex-1 bg-cyan-500 hover:bg-cyan-400 text-black"
            >
              {isLoading ? "Guardando..." : employee ? "Guardar Cambios" : "Crear Empleado"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
