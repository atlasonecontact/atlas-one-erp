"use client"

import type React from "react"

import { useState, useEffect } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { createClient } from "@/lib/supabase/client"
import { MapPin, Phone, Building2, AlertCircle } from "lucide-react"
import { useFormValidation, validateCuit, FieldError } from "@/lib/hooks/use-form-validation"
import { useToast } from "@/components/ui/toast-provider"
import { BUSINESS_TYPES, normalizeBusinessType, type BusinessType } from "@/lib/business-type"

type Kiosko = {
  id: string
  name: string
  location: string
  cuit: string
  phone: string
  whatsapp_phone: string | null
  background_color: string
  accent_color: string
  business_type?: string | null
}

type KioskoModalProps = {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
  kiosko?: Kiosko | null
}

type FormDataType = {
  name: string
  location: string
  cuit: string
  phone: string
  whatsapp_phone: string
  background_color: string
  accent_color: string
}

export function KioskoModal({ isOpen, onClose, onSuccess, kiosko }: KioskoModalProps) {
  const [isLoading, setIsLoading] = useState(false)
  const [formData, setFormData] = useState<FormDataType>({
    name: "",
    location: "",
    cuit: "",
    phone: "",
    whatsapp_phone: "",
    background_color: "#030712",
    accent_color: "#00d9ff",
  })

  const [businessType, setBusinessType] = useState<BusinessType>("kiosco")
  const supabase = createClient()
  const toast = useToast()

  // Form validation
  const { errors, validateForm, validateField, setFieldTouched, getFieldError, clearErrors } = 
    useFormValidation<FormDataType>({
      name: { 
        required: "El nombre del kiosco es obligatorio",
        minLength: { value: 2, message: "Mínimo 2 caracteres" },
        maxLength: { value: 100, message: "Máximo 100 caracteres" },
      },
      location: { 
        required: "La ubicación es obligatoria",
        minLength: { value: 5, message: "Ingresa una dirección más completa" },
      },
      cuit: { 
        required: "El CUIT/CUIL es obligatorio",
        cuit: "CUIT/CUIL inválido. Formato: XX-XXXXXXXX-X",
      },
      phone: { 
        required: "El teléfono es obligatorio",
        phone: "Teléfono inválido. Ejemplo: +54 9 11 1234-5678",
      },
    })

  useEffect(() => {
    if (isOpen) {
      clearErrors()
      setBusinessType(normalizeBusinessType(kiosko?.business_type))
      if (kiosko) {
        setFormData({
          name: kiosko.name,
          location: kiosko.location,
          cuit: kiosko.cuit || "",
          phone: kiosko.phone || "",
          whatsapp_phone: kiosko.whatsapp_phone || "",
          background_color: kiosko.background_color,
          accent_color: kiosko.accent_color,
        })
      } else {
        setFormData({
          name: "",
          location: "",
          cuit: "",
          phone: "",
          whatsapp_phone: "",
          background_color: "#030712",
          accent_color: "#00d9ff",
        })
      }
    }
  }, [isOpen, kiosko])

  const handleFieldChange = (field: keyof FormDataType, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }))
    // Validate on change after first touch
    validateField(field, value, formData)
  }

  const handleFieldBlur = (field: keyof FormDataType) => {
    setFieldTouched(field)
    validateField(field, formData[field], formData)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    // Validate all fields
    if (!validateForm(formData)) {
      toast.warning("Revisa los campos", "Hay errores en el formulario")
      return
    }

    setIsLoading(true)

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) {
        toast.error("Error", "No se encontró el usuario")
        setIsLoading(false)
        return
      }

      const kioskoPayload = {
        name: formData.name.trim(),
        location: formData.location.trim(),
        cuit: formData.cuit.trim(),
        phone: formData.phone.trim(),
        whatsapp_phone: formData.whatsapp_phone.trim() || formData.phone.trim(),
        background_color: formData.background_color,
        accent_color: formData.accent_color,
      }

      let savedId: string | null = kiosko?.id ?? null
      if (kiosko) {
        const { error } = await supabase.from("kioscos").update(kioskoPayload).eq("id", kiosko.id)

        if (error) throw error
        toast.success("Kiosco actualizado", `"${formData.name}" fue actualizado correctamente`)
      } else {
        const { data: created, error } = await supabase
          .from("kioscos")
          .insert({
            ...kioskoPayload,
            owner_id: user.id,
            status: "active",
          })
          .select("id")
          .single()

        if (error) throw error
        savedId = created?.id ?? null
        toast.success("Kiosco creado", `"${formData.name}" fue creado correctamente`)
      }

      // El rubro va aparte: si la base todavía no tiene la columna (script 244),
      // el resto de los datos igual se guarda.
      const previousType = normalizeBusinessType(kiosko?.business_type)
      if (savedId && businessType !== previousType) {
        const { error: typeError } = await supabase
          .from("kioscos")
          .update({ business_type: businessType })
          .eq("id", savedId)
        if (typeError) {
          toast.warning("No se pudo guardar el rubro", "Falta actualizar la base de datos (script 244).")
        }
      }

      onSuccess()
      onClose()
    } catch (error: any) {
      console.error("[v0] Error creating/updating kiosko:", error)
      toast.error("Error al guardar", error.message || "No se pudo guardar el kiosco")
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[500px] bg-card border-cyan-500/20 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-foreground">{kiosko ? "Editar Kiosco" : "Agregar Nuevo Kiosco"}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name" className="text-muted-foreground">
              Nombre del Kiosco <span className="text-red-400">*</span>
            </Label>
            <Input
              id="name"
              value={formData.name}
              onChange={(e) => handleFieldChange("name", e.target.value)}
              onBlur={() => handleFieldBlur("name")}
              placeholder="Ej: Kiosco La Esquina"
              className={`bg-background border-cyan-500/20 text-foreground ${getFieldError("name") ? "border-red-500/50" : ""}`}
            />
            <FieldError error={getFieldError("name")} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="location" className="text-muted-foreground">
              Ubicación <span className="text-red-400">*</span>
            </Label>
            <div className="relative">
              <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                id="location"
                value={formData.location}
                onChange={(e) => handleFieldChange("location", e.target.value)}
                onBlur={() => handleFieldBlur("location")}
                placeholder="Dirección completa"
                className={`pl-10 bg-background border-cyan-500/20 text-foreground ${getFieldError("location") ? "border-red-500/50" : ""}`}
              />
            </div>
            <FieldError error={getFieldError("location")} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="cuit" className="text-muted-foreground">
              CUIT/CUIL <span className="text-red-400">*</span>
            </Label>
            <div className="relative">
              <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                id="cuit"
                value={formData.cuit}
                onChange={(e) => handleFieldChange("cuit", e.target.value)}
                onBlur={() => handleFieldBlur("cuit")}
                placeholder="XX-XXXXXXXX-X"
                className={`pl-10 bg-background border-cyan-500/20 text-foreground ${getFieldError("cuit") ? "border-red-500/50" : ""}`}
              />
            </div>
            <FieldError error={getFieldError("cuit")} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="phone" className="text-muted-foreground">
              Teléfono de Contacto <span className="text-red-400">*</span>
            </Label>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                id="phone"
                value={formData.phone}
                onChange={(e) => {
                  handleFieldChange("phone", e.target.value)
                  if (!formData.whatsapp_phone) {
                    setFormData(prev => ({ ...prev, whatsapp_phone: e.target.value }))
                  }
                }}
                onBlur={() => handleFieldBlur("phone")}
                placeholder="+54 9 11 1234-5678"
                className={`pl-10 bg-background border-cyan-500/20 text-foreground ${getFieldError("phone") ? "border-red-500/50" : ""}`}
              />
            </div>
            <FieldError error={getFieldError("phone")} />
            <p className="text-xs text-muted-foreground">Formato: +5491112345678</p>
          </div>

          <div className="space-y-2">
            <Label className="text-muted-foreground">Rubro del negocio</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {BUSINESS_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setBusinessType(t.value)}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    businessType === t.value
                      ? "border-cyan-400 bg-cyan-500/10"
                      : "border-cyan-500/20 bg-background hover:border-cyan-500/40"
                  }`}
                >
                  <span className="block text-sm font-medium text-foreground">{t.label}</span>
                  <span className="block text-xs text-muted-foreground">{t.description}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-muted-foreground">Personalización de Colores</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="bgColor" className="text-muted-foreground text-xs">
                  Fondo de la App
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="bgColor"
                    type="color"
                    value={formData.background_color}
                    onChange={(e) => setFormData({ ...formData, background_color: e.target.value })}
                    className="w-12 h-10 p-1 bg-background border-cyan-500/20"
                  />
                  <Input
                    type="text"
                    value={formData.background_color}
                    onChange={(e) => setFormData({ ...formData, background_color: e.target.value })}
                    className="flex-1 bg-background border-cyan-500/20 text-foreground text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="accentColor" className="text-muted-foreground text-xs">
                  Color Principal
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="accentColor"
                    type="color"
                    value={formData.accent_color}
                    onChange={(e) => setFormData({ ...formData, accent_color: e.target.value })}
                    className="w-12 h-10 p-1 bg-background border-cyan-500/20"
                  />
                  <Input
                    type="text"
                    value={formData.accent_color}
                    onChange={(e) => setFormData({ ...formData, accent_color: e.target.value })}
                    className="flex-1 bg-background border-cyan-500/20 text-foreground text-xs"
                  />
                </div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Los colores se aplicarán a la interfaz del dashboard del kiosco</p>
          </div>

          <div className="flex gap-3 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="flex-1 border-cyan-500/30 text-cyan-400 bg-transparent"
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={isLoading} className="flex-1 bg-cyan-500 hover:bg-cyan-400 text-black">
              {isLoading ? "Guardando..." : kiosko ? "Actualizar" : "Crear Kiosco"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
