"use client"

import type React from "react"

import { useState, useEffect } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  ScanLine,
  Loader2,
  Plus,
  Trash2,
  PackagePlus,
  ClipboardList,
  Pencil,
  Barcode,
  Tag,
  Truck,
  DollarSign,
  Boxes,
  CalendarClock,
  Layers,
  CheckCircle2,
  Shirt,
  X,
} from "lucide-react"
import { CameraScanner } from "@/components/mobile/camera-scanner"
import { useScanner } from "@/lib/hooks/use-scanner"
import { useToast } from "@/components/ui/toast-provider"
import { createClient } from "@/lib/supabase/client"
import { PRODUCT_CATEGORIES } from "@/lib/constants/categories"
import { defaultExpirationDate } from "@/lib/constants/shelf-life"
import { ApplyCostTo } from "@/components/products/apply-cost-to"
import { APPAREL_CATEGORIES, GENDERS, SIZE_PRESETS, type BusinessType } from "@/lib/business-type"

export interface ProductLot {
  id?: string
  lot_number: string
  quantity: number
  expiration_date: string
}

export interface Product {
  id: string
  name: string
  sku?: string
  brand?: string
  variant?: string
  presentation?: string
  category: string
  subcategory?: string
  supplier?: string
  net_content?: number
  unit?: string
  cost: number
  cost_ex_vat?: number
  cost_inc_vat?: number
  vat_rate?: number
  price: number
  stock: number
  min_stock?: number
  max_stock?: number
  barcode?: string
  status: string
  kiosko_id?: string
  track_expiration?: boolean
  expiration_date?: string | null
  lots?: ProductLot[]
  // Tiendas de ropa (rubro "indumentaria")
  size?: string
  color?: string
  model?: string
  gender?: string
  parent_code?: string
  cash_price?: number | null
  manufacturer_code?: string
  season?: string
  import_notes?: string
  // Sólo al crear: un producto por cada talle, cada uno con su stock.
  bulk_sizes?: { size: string; stock: number }[]
}

interface ProductModalProps {
  open: boolean
  onClose: () => void
  product: Product | null
  onSave: (product: Product, lots: ProductLot[], applyCostTo?: string[]) => void
  products?: Product[]
  onProductMatched?: (product: Product) => void
  onQuickAddStock?: (product: Product, quantity: number) => void
  onStartReception?: (product: Product) => void
  initialBarcode?: string
  businessType?: BusinessType
}

const categoryKeywords: Array<{ category: string; keywords: string[] }> = [
  { category: "Lácteos", keywords: ["dairies", "dairy", "milk", "cheese", "yogurt", "dulce-de-leche"] },
  { category: "Bebidas Alcohólicas", keywords: ["beer", "wine", "alcoholic", "cerveza", "vino"] },
  { category: "Energizantes", keywords: ["energy-drink", "energy-drinks"] },
  { category: "Bebidas", keywords: ["beverages", "drinks", "waters", "sodas", "juices", "bebida"] },
  { category: "Golosinas", keywords: ["candies", "chocolates", "sweets", "golosina"] },
  { category: "Snacks", keywords: ["snacks", "chips", "crackers"] },
  { category: "Panadería", keywords: ["breads", "bakery", "pastries", "pan"] },
]

function guessCategory(tags: string[]): string | null {
  // Las etiquetas de OpenFoodFacts vienen como "en:non-alcoholic-beverages".
  const lowerTags = tags.map((t) => t.toLowerCase().replace(/^[a-z]{2}:/, ""))
  // "non-alcoholic-beverages" contiene "alcoholic": sin este chequeo la
  // Coca-Cola quedaba como "Bebidas Alcohólicas".
  const sinAlcohol = lowerTags.some(
    (t) => t.includes("non-alcoholic") || t.includes("alcohol-free") || t.includes("sin-alcohol"),
  )
  const matches = (tag: string, kw: string) =>
    kw.includes("-") ? tag.includes(kw) : tag.split(/[^a-z]+/).includes(kw)

  for (const { category, keywords } of categoryKeywords) {
    if (category === "Bebidas Alcohólicas" && sinAlcohol) continue
    if (keywords.some((kw) => lowerTags.some((tag) => matches(tag, kw)))) {
      return category
    }
  }
  return null
}

const categories = PRODUCT_CATEGORIES

const EMPTY_PRODUCT: Product = {
  id: "",
  name: "",
  sku: "",
  brand: "",
  variant: "",
  presentation: "",
  category: "Bebidas",
  subcategory: "",
  supplier: "",
  net_content: undefined,
  unit: "",
  cost: 0,
  vat_rate: 21,
  price: 0,
  stock: 0,
  min_stock: undefined,
  max_stock: undefined,
  barcode: "",
  status: "active",
  track_expiration: false,
  expiration_date: null,
}

export function ProductModal({
  open,
  onClose,
  product,
  onSave,
  products = [],
  onProductMatched,
  onQuickAddStock,
  onStartReception,
  initialBarcode,
  businessType = "kiosco",
}: ProductModalProps) {
  const isApparel = businessType === "indumentaria"
  const toast = useToast()
  const [formData, setFormData] = useState<Product>(EMPTY_PRODUCT)
  const [lots, setLots] = useState<ProductLot[]>([])
  const [showLots, setShowLots] = useState(false)
  const [showScanner, setShowScanner] = useState(false)
  const [isLookingUp, setIsLookingUp] = useState(false)
  const [matchedProduct, setMatchedProduct] = useState<Product | null>(null)
  const [quickStockQty, setQuickStockQty] = useState("")
  const [bulkSizes, setBulkSizes] = useState<{ size: string; stock: number }[]>([])
  const [newSize, setNewSize] = useState("")
  const [applyCostTo, setApplyCostTo] = useState<string[]>([])

  useEffect(() => {
    if (open) {
      setMatchedProduct(null)
      setQuickStockQty("")
      setBulkSizes([])
      setNewSize("")
      setApplyCostTo([])
      if (product) {
        setFormData(product)
        setLots(product.lots || [])
        setShowLots(!!(product.lots && product.lots.length > 0))
      } else {
        const base = isApparel ? { ...EMPTY_PRODUCT, category: APPAREL_CATEGORIES[0] } : EMPTY_PRODUCT
        setFormData(initialBarcode ? { ...base, barcode: initialBarcode } : base)
        setLots([])
        setShowLots(false)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, open, initialBarcode])

  const margin = formData.price > 0 ? ((formData.price - formData.cost) / formData.price) * 100 : 0

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trackExpiration = showLots || !!formData.expiration_date
    if (isApparel && !product && bulkSizes.length > 0) {
      onSave({ ...formData, track_expiration: false, bulk_sizes: bulkSizes }, [])
      return
    }
    onSave({ ...formData, track_expiration: trackExpiration }, showLots ? lots : [], product && formData.cost > 0 ? applyCostTo : [])
  }

  const addLot = () => {
    setLots((prev) => [
      ...prev,
      { lot_number: "", quantity: 0, expiration_date: defaultExpirationDate(formData.category) },
    ])
  }

  const updateLot = (index: number, field: keyof ProductLot, value: string | number) => {
    setLots((prev) => prev.map((lot, i) => (i === index ? { ...lot, [field]: value } : lot)))
  }

  const removeLot = (index: number) => {
    setLots((prev) => prev.filter((_, i) => i !== index))
  }

  const addSizes = (sizes: string[]) => {
    setBulkSizes((prev) => {
      const have = new Set(prev.map((b) => b.size.toUpperCase()))
      const extra = sizes
        .map((sz) => sz.trim())
        .filter((sz) => sz && !have.has(sz.toUpperCase()))
        .map((sz) => ({ size: sz, stock: 0 }))
      return [...prev, ...extra]
    })
  }

  const categoryOptions: string[] = isApparel
    ? Array.from(new Set([...APPAREL_CATEGORIES, ...(formData.category ? [formData.category] : [])]))
    : [...categories]

  const lotsTotal = lots.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0)

  const lookupSharedCatalog = async (code: string): Promise<{ name: string; category?: string } | null> => {
    const supabase = createClient()
    const { data } = await supabase.from("barcode_catalog").select("name, category").eq("barcode", code).limit(1)
    const row = data?.[0]
    return row?.name ? { name: row.name, category: row.category ?? undefined } : null
  }

  const lookupOpenFoodFacts = async (code: string): Promise<{ name: string; category?: string } | null> => {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json`)
    const data = await res.json()
    if (data.status !== 1 || !data.product) return null

    const p = data.product
    const baseName = p.product_name_es || p.product_name || ""
    if (!baseName) return null

    const brand = (p.brands || "").split(",")[0].trim()
    const quantity = p.quantity || ""
    const fullName = [brand, baseName, quantity].filter(Boolean).join(" ")
    return { name: fullName, category: guessCategory(p.categories_tags || []) ?? undefined }
  }

  const lookupUpcItemDb = async (code: string): Promise<{ name: string } | null> => {
    const res = await fetch(`/api/barcode-lookup?upc=${code}`)
    const data = await res.json()
    const item = data.items?.[0]
    if (!item?.title) return null

    const brand = (item.brand || "").trim()
    const name =
      brand && !item.title.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${item.title}` : item.title
    return { name }
  }

  const lookupExternal = async (code: string) => {
    setIsLookingUp(true)
    try {
      const found =
        (await lookupSharedCatalog(code).catch(() => null)) ??
        (await lookupOpenFoodFacts(code).catch(() => null)) ??
        (await lookupUpcItemDb(code).catch(() => null))

      if (found) {
        setFormData((prev) => ({
          ...prev,
          name: found.name,
          category: found.category || prev.category,
          // Vencimiento estimado por categoria (editable): el EAN no trae la
          // fecha real, esa depende del lote de cada recepcion.
          expiration_date: prev.expiration_date || defaultExpirationDate(found.category || prev.category),
        }))
        toast.success("Producto encontrado", found.name)
      } else {
        setFormData((prev) => ({ ...prev, name: `Producto ${code}` }))
        toast.info("Código escaneado", "No lo encontramos en ninguna base, editá el nombre por defecto")
      }
    } catch {
      setFormData((prev) => ({ ...prev, name: `Producto ${code}` }))
      toast.warning("No se pudo buscar el producto", "Revisá tu conexión y editá el nombre por defecto")
    } finally {
      setIsLookingUp(false)
    }
  }

  // Cuando este modal se abre desde "Buscar con scanner" de la lista con un código que
  // todavía no está en el inventario (initialBarcode), hay que buscarlo ya mismo en el
  // catálogo compartido / Open Food Facts / UPC — si no, el nombre queda en blanco y
  // parece que el código "no se reconoce" aunque sí esté en esas bases.
  useEffect(() => {
    if (open && initialBarcode && !product) {
      lookupExternal(initialBarcode)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialBarcode, product])

  const handleBarcodeScanned = (code: string) => {
    setShowScanner(false)
    checkBarcode(code)
  }

  const checkBarcode = (code: string) => {
    const existing = products.find((p) => p.barcode && p.barcode === code && p.id !== formData.id)
    if (existing) {
      setMatchedProduct(existing)
      onProductMatched?.(existing)
      return
    }
    setFormData((prev) => ({ ...prev, barcode: code }))
    lookupExternal(code)
  }

  const handleBarcodeBlur = () => {
    if (formData.barcode && formData.barcode.trim().length >= 6) {
      checkBarcode(formData.barcode.trim())
    }
  }

  // Captura la pistolita lectora sin importar qué campo tenga el foco:
  // el escaneo llega como tecleo rápido + Enter, y este listener global
  // lo intercepta antes de que el navegador lo escriba en cualquier input.
  const { startListening, stopListening } = useScanner({
    onScan: (code) => checkBarcode(code),
    minLength: 6,
  })

  useEffect(() => {
    if (open) {
      startListening()
    } else {
      stopListening()
    }
    return () => stopListening()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const handleQuickAddStock = () => {
    const qty = Number(quickStockQty)
    if (!matchedProduct || !qty || qty <= 0) return
    onQuickAddStock?.(matchedProduct, qty)
    setQuickStockQty("")
    setMatchedProduct(null)
    onClose()
  }

  const handleStartReception = () => {
    if (!matchedProduct) return
    onStartReception?.(matchedProduct)
    setMatchedProduct(null)
    onClose()
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onClose}>
        <DialogContent className="bg-card border-cyan-500/20 text-foreground max-w-2xl max-h-[90vh] overflow-y-auto">
          {matchedProduct ? (
            <>
              <DialogHeader>
                <DialogTitle className="text-xl font-bold">Ya tenés este producto cargado</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div className="p-4 rounded-lg bg-cyan-500/10 border border-cyan-500/20 space-y-1">
                  <p className="text-foreground font-semibold text-lg">{matchedProduct.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {matchedProduct.category}
                    {matchedProduct.brand ? ` · ${matchedProduct.brand}` : ""}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-sm">
                    <div>
                      <p className="text-muted-foreground">Stock actual</p>
                      <p className="text-foreground font-medium">{matchedProduct.stock} un.</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Costo</p>
                      <p className="text-foreground font-medium">${matchedProduct.cost.toLocaleString()}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Precio</p>
                      <p className="text-foreground font-medium">${matchedProduct.price.toLocaleString()}</p>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">Agregar stock rápido</Label>
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      value={quickStockQty}
                      onChange={(e) => setQuickStockQty(e.target.value)}
                      placeholder="Cantidad"
                      className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                    />
                    <Button
                      type="button"
                      onClick={handleQuickAddStock}
                      disabled={!quickStockQty || Number(quickStockQty) <= 0}
                      className="bg-cyan-500 hover:bg-cyan-400 text-black font-semibold gap-2 shrink-0"
                    >
                      <PackagePlus className="w-4 h-4" />
                      Agregar Stock
                    </Button>
                  </div>
                </div>

                <div className="flex gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleStartReception}
                    className="flex-1 border-cyan-500/20 text-cyan-400 hover:bg-cyan-500/10 bg-transparent gap-2"
                  >
                    <ClipboardList className="w-4 h-4" />
                    Iniciar Recepción
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setFormData(matchedProduct)
                      setLots(matchedProduct.lots || [])
                      setShowLots(!!(matchedProduct.lots && matchedProduct.lots.length > 0))
                      setMatchedProduct(null)
                    }}
                    className="flex-1 border-cyan-500/20 text-muted-foreground hover:bg-accent bg-transparent gap-2"
                  >
                    <Pencil className="w-4 h-4" />
                    Editar ficha
                  </Button>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setMatchedProduct(null)}
                  className="w-full text-muted-foreground hover:text-foreground"
                >
                  Cancelar
                </Button>
              </div>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2.5 text-xl font-bold">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
                    {product ? <Pencil className="w-4 h-4" /> : <Boxes className="w-4 h-4" />}
                  </span>
                  {product ? "Editar Producto" : "Nuevo Producto"}
                </DialogTitle>
              </DialogHeader>

              <form onSubmit={handleSubmit} className="space-y-5 py-4">
                <div className="rounded-xl border border-cyan-500/30 bg-gradient-to-br from-cyan-500/10 to-transparent p-4">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-cyan-400">
                    <Barcode className="w-3.5 h-3.5" />
                    Código de barras / EAN-13
                  </div>
                  <div className="flex gap-2">
                    <Input
                      value={formData.barcode || ""}
                      onChange={(e) => setFormData({ ...formData, barcode: e.target.value })}
                      onBlur={handleBarcodeBlur}
                      onKeyDown={(e) => {
                        // Las pistolas lectoras terminan el escaneo mandando Enter, que sin esto
                        // dispara el submit del formulario antes de que termine la búsqueda.
                        // No se usa blur() acá: mover el foco a mano dentro del keydown puede
                        // confundir el focus-trap del Dialog y cerrarlo.
                        if (e.key === "Enter") {
                          e.preventDefault()
                          if (formData.barcode && formData.barcode.trim().length >= 6) {
                            checkBarcode(formData.barcode.trim())
                          }
                        }
                      }}
                      placeholder="Ej: 7790001234567"
                      className="bg-[#0d1424] border-cyan-500/20 text-foreground text-base h-11"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowScanner(true)}
                      disabled={isLookingUp}
                      className="border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10 hover:text-cyan-300 bg-transparent shrink-0 px-3 h-11"
                    >
                      {isLookingUp ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanLine className="w-4 h-4" />}
                    </Button>
                  </div>
                  {isLookingUp && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-cyan-400">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Buscando producto...
                    </p>
                  )}
                </div>

                <div className="space-y-4 rounded-xl border border-border bg-white/[0.03] p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <Tag className="w-3.5 h-3.5" />
                    Datos del producto
                  </div>

                  <div className="space-y-2">
                    <Label className="text-muted-foreground">Nombre del producto</Label>
                    <Input
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder={isApparel ? "Ej: Remera Sonder Dry Fit" : "Ej: Gaseosa Cola 500ml"}
                      className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">Marca</Label>
                      <Input
                        value={formData.brand || ""}
                        onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
                        placeholder={isApparel ? "Ej: Adidas" : "Ej: Coca-Cola"}
                        className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">Línea / Variante</Label>
                      <Input
                        value={formData.variant || ""}
                        onChange={(e) => setFormData({ ...formData, variant: e.target.value })}
                        placeholder="Ej: Zero"
                        className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">Categoría</Label>
                      <Select
                        value={formData.category}
                        onValueChange={(value) => setFormData({ ...formData, category: value })}
                      >
                        <SelectTrigger className="bg-[#0d1424] border-cyan-500/20 text-foreground">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-[#0d1424] border-cyan-500/20">
                          {categoryOptions.map((cat) => (
                            <SelectItem key={cat} value={cat} className="text-foreground hover:bg-accent">
                              {cat}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">Subcategoría</Label>
                      <Input
                        value={formData.subcategory || ""}
                        onChange={(e) => setFormData({ ...formData, subcategory: e.target.value })}
                        placeholder={isApparel ? "Ej: Running" : "Ej: Gaseosas"}
                        className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="flex items-center gap-1.5 text-muted-foreground">
                      <Truck className="w-3.5 h-3.5 text-muted-foreground" />
                      Proveedor
                    </Label>
                    <Input
                      value={formData.supplier || ""}
                      onChange={(e) => setFormData({ ...formData, supplier: e.target.value })}
                      placeholder="Ej: Distribuidora Norte"
                      className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                    />
                  </div>
                </div>

                {isApparel && (
                  <div className="space-y-4 rounded-xl border border-border bg-white/[0.03] p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <Shirt className="w-3.5 h-3.5" />
                      Talle, color y modelo
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label className="text-muted-foreground">Modelo</Label>
                        <Input
                          value={formData.model || ""}
                          onChange={(e) => setFormData({ ...formData, model: e.target.value })}
                          placeholder="Ej: Runfalcon 3.0"
                          className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label className="text-muted-foreground">Color</Label>
                        <Input
                          value={formData.color || ""}
                          onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                          placeholder="Ej: Negro/Blanco"
                          className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label className="text-muted-foreground">Género</Label>
                        <Select
                          value={formData.gender || "none"}
                          onValueChange={(value) => setFormData({ ...formData, gender: value === "none" ? "" : value })}
                        >
                          <SelectTrigger className="bg-[#0d1424] border-cyan-500/20 text-foreground">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="bg-[#0d1424] border-cyan-500/20">
                            <SelectItem value="none" className="text-foreground hover:bg-accent">
                              Sin especificar
                            </SelectItem>
                            {GENDERS.map((g) => (
                              <SelectItem key={g} value={g} className="text-foreground hover:bg-accent">
                                {g}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label className="text-muted-foreground">Código de artículo</Label>
                        <Input
                          value={formData.parent_code || ""}
                          onChange={(e) => setFormData({ ...formData, parent_code: e.target.value })}
                          placeholder="Agrupa todos sus talles y colores"
                          className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="space-y-2">
                        <Label className="text-muted-foreground">Precio contado</Label>
                        <Input
                          type="number"
                          min="0"
                          value={formData.cash_price ?? ""}
                          onChange={(e) => setFormData({ ...formData, cash_price: e.target.value ? Number(e.target.value) : null })}
                          placeholder="Opcional"
                          className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label className="text-muted-foreground">Código de fabricante</Label>
                        <Input
                          value={formData.manufacturer_code || ""}
                          onChange={(e) => setFormData({ ...formData, manufacturer_code: e.target.value })}
                          className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label className="text-muted-foreground">Temporada</Label>
                        <Input
                          value={formData.season || ""}
                          onChange={(e) => setFormData({ ...formData, season: e.target.value })}
                          placeholder="Ej: Verano"
                          className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                        />
                      </div>
                    </div>
                    {product && (
                      <div className="space-y-2">
                        <Label className="text-muted-foreground">Observaciones</Label>
                        <Input
                          value={formData.import_notes || ""}
                          onChange={(e) => setFormData({ ...formData, import_notes: e.target.value })}
                          placeholder="Borralo cuando ya esté revisado"
                          className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                        />
                      </div>
                    )}

                    {product || bulkSizes.length === 0 ? (
                      <div className="space-y-2">
                        <Label className="text-muted-foreground">Talle</Label>
                        <Input
                          value={formData.size || ""}
                          onChange={(e) => setFormData({ ...formData, size: e.target.value })}
                          placeholder="Ej: M, 40, Único"
                          className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                        />
                      </div>
                    ) : null}

                    {!product && (
                      <div className="space-y-3 rounded-lg border border-cyan-500/15 bg-[#0d1424]/60 p-3">
                        <div>
                          <Label className="text-muted-foreground">Cargar varios talles a la vez (opcional)</Label>
                          <p className="text-xs text-muted-foreground">
                            Se crea un producto por talle, con el mismo precio y su propio stock.
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {SIZE_PRESETS.map((preset) => (
                            <Button
                              key={preset.label}
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => addSizes(preset.sizes)}
                              className="border-cyan-500/20 text-cyan-400 hover:bg-cyan-500/10 bg-transparent h-8"
                            >
                              {preset.label}
                            </Button>
                          ))}
                        </div>
                        <div className="flex gap-2">
                          <Input
                            value={newSize}
                            onChange={(e) => setNewSize(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault()
                                addSizes(newSize.split(/[,;]/))
                                setNewSize("")
                              }
                            }}
                            placeholder="Otro talle (ej: 38.5) y Enter"
                            className="bg-[#0d1424] border-cyan-500/20 text-foreground h-9"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              addSizes(newSize.split(/[,;]/))
                              setNewSize("")
                            }}
                            className="border-cyan-500/20 text-cyan-400 hover:bg-cyan-500/10 bg-transparent h-9"
                          >
                            <Plus className="w-4 h-4" />
                          </Button>
                        </div>
                        {bulkSizes.length > 0 && (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {bulkSizes.map((b, i) => (
                              <div
                                key={b.size}
                                className="flex items-center gap-1.5 rounded-md border border-cyan-500/20 bg-[#0d1424] px-2 py-1"
                              >
                                <span className="text-sm font-medium text-foreground min-w-[2.5rem]">{b.size}</span>
                                <Input
                                  type="number"
                                  value={b.stock}
                                  onChange={(e) =>
                                    setBulkSizes((prev) =>
                                      prev.map((x, j) => (j === i ? { ...x, stock: Number(e.target.value) } : x)),
                                    )
                                  }
                                  aria-label={`Stock talle ${b.size}`}
                                  className="h-7 bg-transparent border-cyan-500/20 text-foreground px-2"
                                />
                                <button
                                  type="button"
                                  onClick={() => setBulkSizes((prev) => prev.filter((_, j) => j !== i))}
                                  className="text-muted-foreground hover:text-red-400"
                                  aria-label={`Quitar talle ${b.size}`}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        {bulkSizes.length > 0 && (
                          <p className="text-xs text-muted-foreground">
                            Se van a crear {bulkSizes.length} productos · stock total{" "}
                            {bulkSizes.reduce((sum, b) => sum + (Number(b.stock) || 0), 0)} unidades
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-4 rounded-xl border border-border bg-white/[0.03] p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <DollarSign className="w-3.5 h-3.5" />
                    Precio e IVA
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">Costo</Label>
                      <Input
                        type="number"
                        value={formData.cost}
                        onChange={(e) => setFormData({ ...formData, cost: Number(e.target.value) })}
                        className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">Precio de venta</Label>
                      <Input
                        type="number"
                        value={formData.price}
                        onChange={(e) => setFormData({ ...formData, price: Number(e.target.value) })}
                        className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">Margen</Label>
                      <div
                        className={`h-10 flex items-center px-3 rounded-md border font-semibold ${
                          margin >= 30
                            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                            : margin >= 10
                              ? "bg-amber-500/10 border-amber-500/30 text-amber-400"
                              : "bg-red-500/10 border-red-500/30 text-red-400"
                        }`}
                      >
                        {margin.toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  {product && (
                    <ApplyCostTo
                      key={product.id}
                      product={product}
                      cost={formData.cost}
                      products={products}
                      isApparel={isApparel}
                      selected={applyCostTo}
                      onChange={setApplyCostTo}
                    />
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">IVA (%)</Label>
                      <Input
                        type="number"
                        value={formData.vat_rate ?? ""}
                        onChange={(e) => setFormData({ ...formData, vat_rate: Number(e.target.value) })}
                        placeholder="Ej: 21"
                        className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">Unidad de medida</Label>
                      <Input
                        value={formData.unit || ""}
                        onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                        placeholder="Ej: unidad, kg, l"
                        className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-4 rounded-xl border border-border bg-white/[0.03] p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <Boxes className="w-3.5 h-3.5" />
                    Stock
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">Stock inicial</Label>
                      <Input
                        type="number"
                        value={formData.stock}
                        onChange={(e) => setFormData({ ...formData, stock: Number(e.target.value) })}
                        disabled={showLots || (isApparel && bulkSizes.length > 0)}
                        className="bg-[#0d1424] border-cyan-500/20 text-foreground disabled:opacity-50"
                      />
                      {showLots && <p className="text-xs text-muted-foreground">Se calcula de los lotes: {lotsTotal}</p>}
                      {isApparel && bulkSizes.length > 0 && (
                        <p className="text-xs text-muted-foreground">Se carga por talle, más arriba</p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">Stock mínimo</Label>
                      <Input
                        type="number"
                        value={formData.min_stock ?? ""}
                        onChange={(e) => setFormData({ ...formData, min_stock: Number(e.target.value) })}
                        className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-muted-foreground">Stock máximo</Label>
                      <Input
                        type="number"
                        value={formData.max_stock ?? ""}
                        onChange={(e) => setFormData({ ...formData, max_stock: Number(e.target.value) })}
                        className="bg-[#0d1424] border-cyan-500/20 text-foreground"
                      />
                    </div>
                  </div>

                  {!isApparel && (
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1.5 text-muted-foreground">
                      <CalendarClock className="w-3.5 h-3.5 text-muted-foreground" />
                      Fecha de vencimiento (opcional)
                    </Label>
                    <Input
                      type="date"
                      value={formData.expiration_date || ""}
                      onChange={(e) => setFormData({ ...formData, expiration_date: e.target.value })}
                      disabled={showLots}
                      className="bg-[#0d1424] border-cyan-500/20 text-foreground disabled:opacity-50"
                    />
                  </div>
                  )}
                </div>

                {!isApparel && (
                <div className="space-y-3 p-4 rounded-xl bg-white/[0.03] border border-border">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="flex items-center gap-1.5 text-muted-foreground">
                        <Layers className="w-3.5 h-3.5 text-muted-foreground" />
                        Gestionar por lotes
                      </Label>
                      <p className="text-xs text-muted-foreground">Cantidad y vencimiento por lote de este producto</p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowLots((prev) => !prev)}
                      className="border-cyan-500/20 text-cyan-400 hover:bg-cyan-500/10 bg-transparent"
                    >
                      {showLots ? "Ocultar" : "Activar"}
                    </Button>
                  </div>

                  {showLots && (
                    <div className="space-y-3 pt-2">
                      {lots.map((lot, i) => (
                        <div key={i} className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end">
                          <div className="space-y-1">
                            <Label className="text-xs text-muted-foreground">Lote</Label>
                            <Input
                              value={lot.lot_number}
                              onChange={(e) => updateLot(i, "lot_number", e.target.value)}
                              placeholder="Nº lote"
                              className="bg-[#0d1424] border-cyan-500/20 text-foreground h-9"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs text-muted-foreground">Cantidad</Label>
                            <Input
                              type="number"
                              value={lot.quantity}
                              onChange={(e) => updateLot(i, "quantity", Number(e.target.value))}
                              className="bg-[#0d1424] border-cyan-500/20 text-foreground h-9"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs text-muted-foreground">Vencimiento</Label>
                            <Input
                              type="date"
                              value={lot.expiration_date}
                              onChange={(e) => updateLot(i, "expiration_date", e.target.value)}
                              className="bg-[#0d1424] border-cyan-500/20 text-foreground h-9"
                            />
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => removeLot(i)}
                            className="text-muted-foreground hover:text-red-400 h-9 w-9 shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addLot}
                        className="border-cyan-500/20 text-cyan-400 hover:bg-cyan-500/10 bg-transparent gap-2"
                      >
                        <Plus className="w-4 h-4" />
                        Agregar lote
                      </Button>
                      {lots.length > 0 && (
                        <p className="text-xs text-muted-foreground">Stock total por lotes: {lotsTotal} unidades</p>
                      )}
                    </div>
                  )}
                </div>
                )}

                <div className="flex gap-3 pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onClose}
                    className="flex-1 border-cyan-500/20 text-muted-foreground hover:text-foreground bg-transparent"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    className="flex-1 gap-2 bg-cyan-500 hover:bg-cyan-400 text-black font-semibold shadow-lg shadow-cyan-500/20"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {product
                      ? "Guardar Cambios"
                      : isApparel && bulkSizes.length > 1
                        ? `Crear ${bulkSizes.length} talles`
                        : "Crear Producto"}
                  </Button>
                </div>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      <CameraScanner isOpen={showScanner} onClose={() => setShowScanner(false)} onScan={handleBarcodeScanned} />
    </>
  )
}
