"use client"

import { useState, useEffect, useMemo } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { applyCost } from "@/lib/products/similar"
import { ProductModal, type ProductLot } from "@/components/products/product-modal"
import { ProductDetailModal } from "@/components/products/product-detail-modal"
import { useRouter, useSearchParams } from "next/navigation"
import { CSVImportModal, type CSVProduct } from "@/components/products/csv-import-modal"
import { ApparelImportModal } from "@/components/products/apparel-import-modal"
import { LinkBarcodeModal } from "@/components/products/link-barcode-modal"
import { findByCode } from "@/lib/products/barcode-match"
import { findByArticleCode, type PosVariant } from "@/lib/products/variants"
import { PrintLabelsModal } from "@/components/products/print-labels-modal"
import { BulkDeleteDialog } from "@/components/products/bulk-delete-dialog"
import { deleteOrDeactivate } from "@/lib/products/bulk-delete"
import { lowStockLimit, scaleCashPrice } from "@/lib/products/variants"
import { PriceAdjustmentModal } from "@/components/products/price-adjustment-modal"
import { CameraScanner } from "@/components/mobile/camera-scanner"
import { findDuplicateByBarcode } from "@/lib/products/duplicates"
import { useScanner } from "@/lib/hooks/use-scanner"
import {
  Search,
  Plus,
  Edit2,
  Trash2,
  Printer,
  Package,
  AlertTriangle,
  Upload,
  RefreshCw,
  Percent,
  CheckSquare,
  Square,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Candy,
  Cigarette,
  Droplet,
  Beer,
  ScanLine,
  RotateCcw,
  FileDown,
} from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { useToast } from "@/components/ui/toast-provider"
import { useEmployeePermissions } from "@/lib/hooks/use-employee-permissions"
import { AccessDenied } from "@/components/ui/access-denied"
import { ModuleIntro } from "@/components/ui/module-intro"
import { fetchBusinessType, variantLabel, variantSku, type BusinessType } from "@/lib/business-type"

interface Product {
  id: string
  name: string
  sku?: string
  brand?: string
  variant?: string
  presentation?: string
  category: string
  subcategory?: string
  line?: string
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
  supplier?: string
  track_expiration?: boolean
  expiration_date?: string | null
  lots?: ProductLot[]
  is_active?: boolean
  size?: string
  color?: string
  model?: string
  gender?: string
  parent_code?: string
  cash_price?: number | null
  manufacturer_code?: string
  season?: string
  import_notes?: string
  image_url?: string
  bulk_sizes?: { size: string; stock: number }[]
}

export default function ProductosPage() {
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedCategory, setSelectedCategory] = useState("all")
  const [selectedSubcategory, setSelectedSubcategory] = useState<string | null>(null)
  const [showModal, setShowModal] = useState(false)
  const [showCSVModal, setShowCSVModal] = useState(false)
  const [showPriceModal, setShowPriceModal] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [selectedProducts, setSelectedProducts] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [kioskoId, setKioskoId] = useState<string | null>(null)
  const [businessType, setBusinessType] = useState<BusinessType>("kiosco")
  const isApparel = businessType === "indumentaria"
  // Columnas del script 246 (precio contado y demás): sólo se mandan si existen.
  const [hasExtras, setHasExtras] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const PRODUCTS_PER_PAGE = 20

  const supabase = createClient()
  const toast = useToast()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [initialBarcode, setInitialBarcode] = useState<string | undefined>(undefined)
  const { permissions, isOwner, loading: permsLoading } = useEmployeePermissions()
  const [showBulkDelete, setShowBulkDelete] = useState(false)
  const [linkCode, setLinkCode] = useState<string | null>(null)
  const [showLabels, setShowLabels] = useState(false)
  const [deleteProgress, setDeleteProgress] = useState<number | null>(null)
  const [showDetailModal, setShowDetailModal] = useState(false)
  const [scannedProduct, setScannedProduct] = useState<Product | null>(null)
  const [showLookupScanner, setShowLookupScanner] = useState(false)

  const fetchProducts = async (kiosko_id?: string) => {
    setLoading(true)
    const targetKioskoId = kiosko_id || kioskoId

    if (!targetKioskoId) {
      setLoading(false)
      return
    }

    // Load ALL products - Supabase limits to 1000 by default, use range to get more
    let allProducts: any[] = []
    let from = 0
    const pageSize = 1000
    let hasMore = true

    while (hasMore) {
      const { data, error } = await supabase
        .from("products")
        .select("*")
        .eq("kiosko_id", targetKioskoId)
        .order("name")
        .order("id")
        .range(from, from + pageSize - 1)

      if (error) {
        console.error("Error fetching products:", error)
        break
      }

      if (data && data.length > 0) {
        allProducts = [...allProducts, ...data]
        from += pageSize
        hasMore = data.length === pageSize
      } else {
        hasMore = false
      }
    }

    const data = allProducts
    if (data.length > 0) setHasExtras("cash_price" in data[0])

    // Map database fields to component fields
    const mappedProducts = data.map((p: any) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      brand: p.brand,
      variant: p.variant,
      presentation: p.presentation,
      category: p.category || "Sin categoría",
      subcategory: p.subcategory,
      line: p.variant,
      net_content: p.net_content,
      unit: p.unit,
      cost: p.cost || 0,
      cost_ex_vat: p.cost_ex_vat,
      cost_inc_vat: p.cost_inc_vat,
      vat_rate: p.vat_rate,
      price: p.price || 0,
      stock: p.stock_quantity || 0,
      min_stock: p.min_stock_level,
      max_stock: p.max_stock_level,
      barcode: p.barcode,
      status: p.stock_quantity <= 0 ? "inactive" : p.stock_quantity <= lowStockLimit(p) ? "low_stock" : "active",
      kiosko_id: p.kiosko_id,
      supplier: p.supplier,
      track_expiration: p.track_expiration,
      expiration_date: p.expiration_date,
      is_active: p.is_active ?? true,
      size: p.size ?? undefined,
      color: p.color ?? undefined,
      model: p.model ?? undefined,
      gender: p.gender ?? undefined,
      parent_code: p.parent_code ?? undefined,
      cash_price: p.cash_price ?? undefined,
      manufacturer_code: p.manufacturer_code ?? undefined,
      season: p.season ?? undefined,
      import_notes: p.import_notes ?? undefined,
      image_url: p.image_url ?? undefined,
    }))
    setProducts(mappedProducts)
    setLoading(false)
  }

  useEffect(() => {
    const loadUserAndProducts = async () => {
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

      if (employeeData) {
        setKioskoId(employeeData.kiosko_id)
        fetchProducts(employeeData.kiosko_id)
      } else {
        // User is owner
        const { data: kioscos } = await supabase.from("kioscos").select("id").eq("owner_id", user.id).limit(1)

        if (kioscos && kioscos.length > 0) {
          setKioskoId(kioscos[0].id)
          fetchProducts(kioscos[0].id)
        } else {
          setLoading(false)
        }
      }
    }
    loadUserAndProducts()
  }, [])

  // Rubro del local: decide si se muestran talle/color/modelo.
  useEffect(() => {
    if (!kioskoId) return
    fetchBusinessType(supabase, kioskoId).then(setBusinessType)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kioskoId])

  const categories = ["all", ...new Set(products.map((p) => p.category))]

  const subcategories =
    selectedCategory && selectedCategory !== "all"
      ? Array.from(
          new Set(products.filter((p) => p.category === selectedCategory && p.subcategory).map((p) => p.subcategory!)),
        )
      : []

  const filteredProducts = products.filter((p) => {
    const q = searchQuery.toLowerCase()
    const matchesSearch =
      p.name.toLowerCase().includes(q) ||
      (isApparel &&
        [p.brand, p.model, p.color, p.size, p.sku, p.barcode, p.parent_code, p.manufacturer_code].some(
          (v) => v && String(v).toLowerCase().includes(q),
        ))
    const matchesCategory = selectedCategory === "all" || p.category === selectedCategory
    const matchesSubcategory = !selectedSubcategory || p.subcategory === selectedSubcategory
    return matchesSearch && matchesCategory && matchesSubcategory
  })

  // Pagination
  const totalPages = Math.ceil(filteredProducts.length / PRODUCTS_PER_PAGE)
  const paginatedProducts = filteredProducts.slice(
    (currentPage - 1) * PRODUCTS_PER_PAGE,
    currentPage * PRODUCTS_PER_PAGE,
  )

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, selectedCategory, selectedSubcategory])

  // Auto-open creation form when arriving with an unrecognized scanned barcode
  useEffect(() => {
    const newBarcode = searchParams.get("new_barcode")
    if (newBarcode) {
      setInitialBarcode(newBarcode)
      setEditingProduct(null)
      setShowModal(true)
    }
  }, [searchParams])

  const handleEdit = async (product: Product) => {
    const { data: lotsData } = await supabase
      .from("product_lots")
      .select("id, lot_number, quantity, expiration_date")
      .eq("product_id", product.id)
      .order("expiration_date")

    setEditingProduct({ ...product, lots: lotsData || [] })
    setShowModal(true)
  }

  // Escaneo de consulta (pistolita o camara): busca en los productos ya
  // cargados de este kiosko y abre la cajita de detalle. Si no existe,
  // ofrece crearlo con el codigo precargado en vez de dejar el escaneo sin
  // respuesta.
  const linkable = useMemo<PosVariant[]>(
    () =>
      isApparel
        ? products.map((p) => ({
            id: p.id,
            name: p.name,
            baseName: p.name,
            category: p.category,
            brand: p.brand,
            price: p.price,
            stock: p.stock,
            status: p.status,
            sku: p.sku,
            barcode: p.barcode,
            parentCode: p.parent_code,
            manufacturerCode: p.manufacturer_code,
            color: p.color,
            size: p.size,
            imageUrl: p.image_url,
          }))
        : [],
    [isApparel, products],
  )

  const labelProducts = useMemo(() => {
    if (!showLabels) return []
    const chosen = new Set(selectedProducts)
    return products.filter((p) => chosen.has(p.id))
  }, [showLabels, selectedProducts, products])

  const openCreateWithCode = (code: string) => {
    setLinkCode(null)
    setInitialBarcode(code)
    setEditingProduct(null)
    setShowModal(true)
  }

  const handleScanLookup = (code: string) => {
    setShowLookupScanner(false)
    if (loading) {
      toast.info("Cargando productos", "Escaneá de nuevo en un momento")
      return
    }
    // En ropa la etiqueta puede traer el código del artículo, que comparten todos los talles.
    const article = isApparel && !findByCode(products, code) ? findByArticleCode(linkable, code) : []
    const found = findByCode(products, code) ?? (article.length === 1 ? products.find((p) => p.id === article[0].id) : undefined)
    if (found) {
      setScannedProduct(found)
      setShowDetailModal(true)
    } else if (article.length > 1) {
      setSelectedCategory("all")
      setSelectedSubcategory(null)
      setSearchQuery(article[0].parentCode || code)
      toast.success(article[0].name, `${article.length} variantes: se muestran en la lista`)
    } else if (isApparel && permissions.can_manage_inventory && products.length > 0) {
      setLinkCode(code)
    } else {
      toast.warning("Producto no encontrado", `Código ${code}: no está cargado todavía`)
      setInitialBarcode(code)
      setEditingProduct(null)
      setShowModal(true)
    }
  }

  const { startListening: startLookupListening, stopListening: stopLookupListening } = useScanner({
    onScan: handleScanLookup,
    minLength: 6,
  })

  useEffect(() => {
    // Solo escucha la pistolita cuando estamos en la lista (no mientras hay
    // otro modal abierto, para no pisar el escaneo de esos formularios).
    if (!showModal && !showCSVModal && !showPriceModal && !showDetailModal && !showBulkDelete && !linkCode && !showLabels) {
      startLookupListening()
    } else {
      stopLookupListening()
    }
    return () => stopLookupListening()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showModal, showCSVModal, showPriceModal, showDetailModal, showBulkDelete, linkCode, showLabels])

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from("products").delete().eq("id", id)
    if (!error) {
      setProducts((prev) => prev.filter((p) => p.id !== id))
      return
    }

    console.error("[productos] Error al borrar:", error)
    // Tiene ventas, compras o movimientos de stock asociados: borrarlo rompería ese
    // historial, por eso la base lo bloquea. La alternativa real es desactivarlo: deja
    // de poder venderse (no aparece en el punto de venta) pero no se pierde nada.
    if (error.code === "23503") {
      toast.warning("No se puede borrar: tiene ventas o movimientos asociados", "Borrarlo perdería ese historial.", {
        label: "Desactivarlo en vez de borrar",
        onClick: () => handleDeactivate(id),
      })
    } else {
      toast.error("No se pudo borrar el producto", error.message)
    }
  }

  const handleDeactivate = async (id: string) => {
    const { error } = await supabase.from("products").update({ is_active: false }).eq("id", id)
    if (error) {
      toast.error("No se pudo desactivar el producto", error.message)
      return
    }
    setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, is_active: false } : p)))
    toast.success("Producto desactivado", "Ya no va a aparecer en el punto de venta")
  }

  const handleReactivate = async (id: string) => {
    const { error } = await supabase.from("products").update({ is_active: true }).eq("id", id)
    if (error) {
      toast.error("No se pudo reactivar el producto", error.message)
      return
    }
    setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, is_active: true } : p)))
    toast.success("Producto reactivado")
  }

  const contributeToBarcodeCatalog = async (product: Omit<Product, "id"> & { id?: string }) => {
    if (!product.barcode || /^Producto \d+$/.test(product.name)) return

    await supabase
      .from("barcode_catalog")
      .upsert(
        { barcode: product.barcode, name: product.name, category: product.category },
        { onConflict: "barcode", ignoreDuplicates: true },
      )
  }

  const saveLots = async (productId: string, lots: ProductLot[]) => {
    await supabase.from("product_lots").delete().eq("product_id", productId)
    if (lots.length === 0) return
    await supabase.from("product_lots").insert(
      lots
        .filter((l) => l.lot_number || l.quantity)
        .map((l) => ({
          product_id: productId,
          kiosko_id: kioskoId,
          lot_number: l.lot_number || null,
          quantity: l.quantity || 0,
          expiration_date: l.expiration_date || null,
        })),
    )
  }

  const handleSave = async (product: Omit<Product, "id"> & { id?: string }, lots: ProductLot[] = [], applyCostTo: string[] = []) => {
    if (!kioskoId) {
      toast.error("Error", "No hay kiosko seleccionado")
      return
    }

    contributeToBarcodeCatalog(product)

    const lotsTotal = lots.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0)
    const finalStock = lots.length > 0 ? lotsTotal : product.stock

    const payload = {
      name: product.name,
      sku: product.sku || null,
      brand: product.brand || null,
      variant: product.variant || null,
      presentation: product.presentation || null,
      category: product.category,
      subcategory: product.subcategory || null,
      supplier: product.supplier || null,
      net_content: product.net_content || null,
      unit: product.unit || null,
      cost: product.cost,
      cost_ex_vat: product.cost_ex_vat || null,
      cost_inc_vat: product.cost_inc_vat || null,
      vat_rate: product.vat_rate ?? null,
      price: product.price,
      stock_quantity: finalStock,
      min_stock_level: product.min_stock ?? null,
      max_stock_level: product.max_stock ?? null,
      barcode: product.barcode?.trim() || null,
      track_expiration: product.track_expiration || false,
      expiration_date: product.expiration_date || null,
      // Columnas del script 244: sólo se mandan en locales de ropa, así un kiosco
      // nunca depende de que existan.
      ...(isApparel
        ? {
            size: product.size?.trim() || null,
            color: product.color?.trim() || null,
            model: product.model?.trim() || null,
            gender: product.gender || null,
            parent_code: product.parent_code?.trim() || null,
          }
        : {}),
      ...(isApparel && hasExtras
        ? {
            cash_price: product.cash_price || null,
            manufacturer_code: product.manufacturer_code?.trim() || null,
            season: product.season?.trim() || null,
            import_notes: product.import_notes?.trim() || null,
          }
        : {}),
    }

    // Ropa: varios talles de una vez -> un producto por talle.
    if (!editingProduct && isApparel && product.bulk_sizes && product.bulk_sizes.length > 0) {
      const baseCode = (product.sku || product.parent_code || "").trim()
      const rows = product.bulk_sizes.map((b) => ({
        ...payload,
        size: b.size,
        stock_quantity: Number(b.stock) || 0,
        sku: baseCode ? variantSku(baseCode, product.color, b.size) : null,
        // Un mismo código de barras no puede estar en varios talles.
        barcode: product.bulk_sizes!.length === 1 ? payload.barcode : null,
        kiosko_id: kioskoId,
        is_active: true,
      }))
      const { error } = await supabase.from("products").insert(rows)
      if (error) {
        toast.error("Error al guardar", error.message)
        return
      }
      await fetchProducts()
      toast.success(
        "Talles creados",
        `"${product.name}": ${rows.length} talle${rows.length !== 1 ? "s" : ""} (${rows.map((r) => r.size).join(", ")})`,
      )
      setShowModal(false)
      setEditingProduct(null)
      return
    }

    if (editingProduct) {
      // stock_quantity no va en este update: si cambió, lo aplica adjust_stock() más abajo,
      // que además de actualizarlo deja el movimiento en stock_movements (sin esto, editar
      // un producto movía stock sin dejar ningún rastro para auditar después).
      const { stock_quantity: _stockIgnored, ...payloadWithoutStock } = payload
      const { error } = await supabase
        .from("products")
        .update({ ...payloadWithoutStock, updated_at: new Date().toISOString() })
        .eq("id", editingProduct.id)

      if (!error) {
        await saveLots(editingProduct.id, lots)
        const stockDelta = finalStock - editingProduct.stock
        if (stockDelta !== 0) {
          const { error: stockError } = await supabase.rpc("adjust_stock", {
            p_kiosko: kioskoId,
            p_product: editingProduct.id,
            p_delta: stockDelta,
            p_movement_type: "adjustment",
            p_reason: "Edición manual de producto",
          })
          if (stockError) {
            toast.error("No se pudo actualizar el stock", stockError.message)
          }
        }
        setProducts((prev) =>
          prev.map((p) =>
            p.id === editingProduct.id ? ({ ...product, id: editingProduct.id, stock: finalStock } as Product) : p,
          ),
        )
        if (applyCostTo.length > 0) {
          const { updated, error: costError } = await applyCost(supabase, kioskoId, applyCostTo, product.cost)
          const done = new Set(updated)
          setProducts((prev) => prev.map((p) => (done.has(p.id) ? { ...p, cost: product.cost } : p)))
          const missing = applyCostTo.length - updated.length
          if (missing > 0) {
            toast.error(
              "El costo no se aplicó a todos",
              `"${product.name}" se guardó, pero ${missing} de los otros ${applyCostTo.length} productos quedaron con el costo anterior.${costError ? ` ${costError}` : ""}`,
            )
          } else {
            toast.success("Costo aplicado", `"${product.name}" y ${updated.length} producto${updated.length !== 1 ? "s" : ""} más`)
          }
        } else {
          toast.success("Producto actualizado", `"${product.name}" fue actualizado correctamente`)
        }
      } else {
        toast.error("Error al guardar", error.message)
      }
    } else {
      // Si ya existe un producto con este código de barras en este kiosko, no se crea uno
      // nuevo duplicado: se suma el stock cargado al que ya existía.
      const dup = findDuplicateByBarcode(products, product.barcode)
      if (dup) {
        const { data: adjustResult, error: dupError } = await supabase.rpc("adjust_stock", {
          p_kiosko: kioskoId,
          p_product: dup.id,
          p_delta: finalStock,
          p_movement_type: "in",
          p_reason: "Carga de producto con código de barras ya existente",
        })

        if (dupError) {
          toast.error("Error al guardar", dupError.message)
        } else {
          const newStock = adjustResult.stock_after
          setProducts((prev) => prev.map((p) => (p.id === dup.id ? { ...p, stock: newStock } : p)))
          toast.warning(
            "Ya existía un producto con ese código",
            `Se sumaron ${finalStock} unidades a "${dup.name}" (ahora tiene ${newStock}) en vez de crear uno nuevo.`,
          )
        }
        setShowModal(false)
        setEditingProduct(null)
        return
      }

      const { data, error } = await supabase
        .from("products")
        .insert({ ...payload, kiosko_id: kioskoId, is_active: true })
        .select()
        .single()

      if (!error && data) {
        await saveLots(data.id, lots)
        const mappedProduct: Product = {
          id: data.id,
          name: data.name,
          sku: data.sku,
          brand: data.brand,
          variant: data.variant,
          presentation: data.presentation,
          category: data.category || "Sin categoría",
          subcategory: data.subcategory,
          line: data.variant,
          net_content: data.net_content,
          unit: data.unit,
          barcode: data.barcode,
          cost: data.cost || 0,
          cost_ex_vat: data.cost_ex_vat,
          cost_inc_vat: data.cost_inc_vat,
          vat_rate: data.vat_rate,
          price: data.price || 0,
          stock: data.stock_quantity || 0,
          min_stock: data.min_stock_level,
          max_stock: data.max_stock_level,
          status: data.stock_quantity <= lowStockLimit(data) ? "low_stock" : "active",
          kiosko_id: data.kiosko_id,
          supplier: data.supplier,
          track_expiration: data.track_expiration,
          expiration_date: data.expiration_date,
          size: data.size ?? undefined,
          color: data.color ?? undefined,
          model: data.model ?? undefined,
          gender: data.gender ?? undefined,
          parent_code: data.parent_code ?? undefined,
          cash_price: data.cash_price ?? undefined,
          manufacturer_code: data.manufacturer_code ?? undefined,
          season: data.season ?? undefined,
          import_notes: data.import_notes ?? undefined,
          image_url: data.image_url ?? undefined,
        }
        setProducts((prev) => [...prev, mappedProduct])
        toast.success("Producto creado", `"${product.name}" fue creado correctamente`)
      } else if (error) {
        toast.error("Error al guardar", error.message)
      }
    }
    setShowModal(false)
    setEditingProduct(null)
  }

  const handleQuickAddStock = async (product: Product, quantity: number) => {
    const { data, error } = await supabase.rpc("adjust_stock", {
      p_kiosko: kioskoId,
      p_product: product.id,
      p_delta: quantity,
      p_movement_type: "in",
      p_reason: "Suma rápida de stock desde el catálogo",
    })

    if (!error) {
      const newStock = data.stock_after
      setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, stock: newStock } : p)))
      toast.success("Stock actualizado", `${product.name}: ${product.stock} → ${newStock} unidades`)
    } else {
      toast.error("Error al actualizar stock", error.message)
    }
  }

  const handleStartReception = (product: Product) => {
    router.push(`/dashboard/stock/recepcion-mercaderia?product_id=${product.id}`)
  }

  const handleCSVImport = async (csvProducts: CSVProduct[]) => {
    if (!kioskoId) {
      toast.error("Error", "No hay kiosko seleccionado")
      return
    }

    setSyncing(true)

    // Process in batches for large imports
    const BATCH_SIZE = 100
    let importedCount = 0
    let lastError: string | null = null

    for (let i = 0; i < csvProducts.length; i += BATCH_SIZE) {
      const batch = csvProducts.slice(i, i + BATCH_SIZE)

      const productsToUpsert = batch.map((p) => ({
        kiosko_id: kioskoId,
        sku: p.sku,
        name: p.name,
        brand: p.brand || null,
        variant: p.variant || null,
        presentation: p.presentation || null,
        category: p.category || "Sin categoría",
        subcategory: p.subcategory || null,
        net_content: p.net_content || null,
        unit: p.unit || null,
        barcode: p.barcode || null,
        cost: p.cost_inc_vat || p.cost_ex_vat || 0,
        cost_ex_vat: p.cost_ex_vat || null,
        cost_inc_vat: p.cost_inc_vat || null,
        price: p.sale_price,
        stock_quantity: p.stock || 0,
        is_active: true,
      }))

      // Use upsert with SKU as the conflict key
      const { data, error } = await supabase
        .from("products")
        .upsert(productsToUpsert, {
          onConflict: "kiosko_id,sku",
          ignoreDuplicates: false,
        })
        .select()

      if (error) {
        console.error("[v0] CSV import batch error:", error)
        lastError = error.message
      } else if (data) {
        importedCount += data.length
      }

      // Contribuye al catálogo compartido de códigos de barras (mismo criterio que al
      // guardar un producto a mano): así la próxima vez que alguien escanee alguno de
      // estos códigos, ya sale reconocido, aunque lo hayan cargado por CSV.
      const catalogRows = batch
        .filter((p) => p.barcode && p.name && !/^Producto \d+$/.test(p.name))
        .map((p) => ({ barcode: p.barcode, name: p.name, category: p.category || null }))
      if (catalogRows.length > 0) {
        await supabase
          .from("barcode_catalog")
          .upsert(catalogRows, { onConflict: "barcode", ignoreDuplicates: true })
      }
    }

    // Refresh full product list
    await fetchProducts()
    setSyncing(false)

    if (importedCount > 0 && !lastError) {
      toast.success("Productos importados", `Se cargaron ${importedCount} productos correctamente`)
    } else if (importedCount > 0 && lastError) {
      toast.warning("Importación parcial", `Se cargaron ${importedCount} productos, pero hubo errores: ${lastError}`)
    } else {
      toast.error("Error al importar", lastError || "No se pudo importar ningún producto")
    }
  }

  // Handle price adjustments
  const handlePriceAdjustment = async (productIds: string[], newPrices: Record<string, number>) => {
    setSyncing(true)

    try {
      // Se actualiza de a 20 en paralelo. Cada update pide de vuelta la fila (.select) para
      // confirmar que se guardó: antes los errores de Supabase no se revisaban (no lanzan
      // excepción, vienen en { error }), así que la pantalla mostraba el precio nuevo aunque
      // en la base hubiera quedado el viejo, y el POS seguía cobrando el anterior.
      const BATCH_SIZE = 20
      const failed: string[] = []

      for (let i = 0; i < productIds.length; i += BATCH_SIZE) {
        const batchIds = productIds.slice(i, i + BATCH_SIZE)
        const results = await Promise.all(
          batchIds.map(async (id) => {
            // El precio contado acompaña al de lista: si no, quedaba con el valor viejo.
            const current = products.find((p) => p.id === id)
            const cash = scaleCashPrice(current?.cash_price, current?.price ?? 0, newPrices[id])
            const attempt = () =>
              supabase
                .from("products")
                .update({
                  price: newPrices[id],
                  ...(cash !== null ? { cash_price: cash } : {}),
                  updated_at: new Date().toISOString(),
                })
                .eq("id", id)
                .select("id")
            let res = await attempt()
            if (res.error || !res.data?.length) res = await attempt() // un reintento
            return { id, ok: !res.error && !!res.data?.length }
          }),
        )
        results.forEach((r) => !r.ok && failed.push(r.id))
      }

      // La lista se vuelve a leer de la base: lo que se ve es lo que quedó guardado de verdad.
      await fetchProducts()
      setSelectedProducts([])

      if (failed.length > 0) {
        toast.error(
          "Algunos precios no se guardaron",
          `${failed.length} de ${productIds.length} productos quedaron con el precio anterior. Volvé a aplicar el ajuste a esos productos.`,
        )
        setSelectedProducts(failed)
      } else {
        toast.success("Precios actualizados", `${productIds.length} productos con precio nuevo`)
      }
    } catch (error) {
      console.error("Error updating prices:", error)
      toast.error("Error al actualizar precios", "Intentá nuevamente en unos segundos")
      await fetchProducts()
    } finally {
      setSyncing(false)
    }
  }

  // Toggle product selection
  const toggleProductSelection = (id: string) => {
    setSelectedProducts((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]))
  }

  const allFilteredSelected = useMemo(() => {
    const chosen = new Set(selectedProducts)
    return filteredProducts.length > 0 && filteredProducts.every((p) => chosen.has(p.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProducts, products, searchQuery, selectedCategory, selectedSubcategory])

  // Sólo el dueño: un empleado puede no ver las ventas, y sin eso no hay forma de
  // saber qué productos tienen historial.
  const handleBulkDelete = async () => {
    if (!kioskoId || !isOwner || deleteProgress !== null) return
    setDeleteProgress(0)
    try {
      const r = await deleteOrDeactivate(supabase, kioskoId, selectedProducts, setDeleteProgress)
      const detail = [
        r.deactivated.length > 0 ? `${r.deactivated.length} con historial quedaron desactivados` : "",
        r.failed.length > 0 ? `${r.failed.length} no se pudieron procesar${r.error ? `: ${r.error}` : ""}` : "",
      ].filter(Boolean).join(". ")
      if (r.failed.length > 0) toast.error(`${r.deleted.length} productos borrados`, detail)
      else toast.success(`${r.deleted.length} productos borrados`, detail || undefined)
      setSelectedProducts(r.failed)
    } catch (e) {
      toast.error("Se cortó el borrado", e instanceof Error ? e.message : "Revisá la lista y volvé a intentar")
      setSelectedProducts([])
    } finally {
      setDeleteProgress(null)
      setShowBulkDelete(false)
      await fetchProducts()
    }
  }

  // Select all filtered products
  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedProducts([])
    } else {
      setSelectedProducts(filteredProducts.map((p) => p.id))
    }
  }

  const getCategoryIcon = (category: string) => {
    const lowerCategory = category.toLowerCase()
    if (lowerCategory.includes("bebida") && lowerCategory.includes("sin")) return Droplet
    if (lowerCategory.includes("alcohólica") || lowerCategory.includes("alcoholica")) return Beer
    if (lowerCategory.includes("conveniencia")) return Coffee
    if (lowerCategory.includes("golosina") || lowerCategory.includes("snack")) return Candy
    if (lowerCategory.includes("tabaco")) return Cigarette
    return Package
  }

  const getCategoryColor = (category: string) => {
    const lowerCategory = category.toLowerCase()
    if (lowerCategory.includes("bebida") && lowerCategory.includes("sin"))
      return "from-blue-500/30 to-cyan-500/20 border-blue-500/50 text-blue-400"
    if (lowerCategory.includes("alcohólica") || lowerCategory.includes("alcoholica"))
      return "from-amber-500/30 to-orange-500/20 border-amber-500/50 text-amber-400"
    if (lowerCategory.includes("conveniencia"))
      return "from-purple-500/30 to-pink-500/20 border-purple-500/50 text-purple-400"
    if (lowerCategory.includes("golosina") || lowerCategory.includes("snack"))
      return "from-pink-500/30 to-rose-500/20 border-pink-500/50 text-pink-400"
    if (lowerCategory.includes("tabaco")) return "from-gray-500/30 to-slate-500/20 border-gray-500/50 text-gray-400"
    return "from-primary/30 to-primary/20 border-primary/50 text-primary"
  }

  if (!permsLoading && !permissions.can_view_products) {
    return (
      <div className="space-y-6">
        <AccessDenied
          title="No tenés permiso para ver productos"
          message="Pedile a tu dueño de kiosco que te habilite 'Consultar productos' desde Empleados."
        />
      </div>
    )
  }

  const formatMoney = (n: number) => `$${Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 })}`
  const lowStockCount = products.filter((p) => p.stock <= lowStockLimit(p)).length
  const inventoryValue = products.reduce((sum, p) => sum + (Number(p.cost) || 0) * (Number(p.stock) || 0), 0)
  const noCostCount = products.filter((p) => !(Number(p.cost) > 0)).length

  return (
    <div className="space-y-6">
      <ModuleIntro id="productos">
        Acá administrás tu catálogo: cargá productos nuevos (a mano, por CSV o escaneando el código de barras),
        editá precios y organizalos por categoría. Lo que cargues acá es lo que aparece para vender en el
        punto de venta.
      </ModuleIntro>
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Productos</h1>
          <p className="text-muted-foreground text-sm">Gestiona tu catálogo de productos</p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <Button
            variant="outline"
            onClick={() => fetchProducts()}
            disabled={loading || syncing}
            className="border-primary/30 text-muted-foreground hover:text-foreground bg-transparent"
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
            Sincronizar
          </Button>
          <Button
            variant="outline"
            onClick={() => setShowLookupScanner(true)}
            className="border-primary/30 text-muted-foreground hover:text-foreground bg-transparent"
          >
            <ScanLine className="w-4 h-4 mr-2" />
            Buscar con scanner
          </Button>
          {permissions.can_export_catalog && (
            <Button
              variant="outline"
              onClick={() => router.push("/dashboard/productos/exportar")}
              className="border-primary/30 text-muted-foreground hover:text-foreground bg-transparent"
            >
              <FileDown className="w-4 h-4 mr-2" />
              Exportar productos
            </Button>
          )}
          {permissions.can_manage_inventory && (
            <>
              <Button
                variant="outline"
                onClick={() => setShowCSVModal(true)}
                className="border-primary/30 text-muted-foreground hover:text-foreground"
              >
                <Upload className="w-4 h-4 mr-2" />
                {isApparel ? "Importar Excel" : "Importar CSV"}
              </Button>
              <Button
                variant="outline"
                onClick={() => setShowPriceModal(true)}
                disabled={products.length === 0}
                className="border-primary/30 text-muted-foreground hover:text-foreground"
              >
                <Percent className="w-4 h-4 mr-2" />
                Ajustar Precios
              </Button>
              <Button
                onClick={() => {
                  setEditingProduct(null)
                  setShowModal(true)
                }}
                className="bg-primary hover:bg-primary/80 text-primary-foreground font-semibold gap-2"
              >
                <Plus className="w-4 h-4" />
                Agregar Producto
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Resumen del catálogo */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="rounded-xl border border-primary/10 bg-card p-4">
          <p className="text-xs text-muted-foreground">Productos</p>
          <p className="text-2xl font-bold text-foreground">{products.length}</p>
        </div>
        <div className="rounded-xl border border-yellow-500/20 bg-yellow-500/5 p-4">
          <p className="text-xs text-muted-foreground">Stock bajo o agotado</p>
          <p className="text-2xl font-bold text-yellow-400">{lowStockCount}</p>
        </div>
        <div className="rounded-xl border border-primary/10 bg-card p-4">
          <p className="text-xs text-muted-foreground">Valor del inventario (a costo)</p>
          <p className="text-2xl font-bold text-foreground truncate">{formatMoney(inventoryValue)}</p>
        </div>
        <div className={`rounded-xl border p-4 ${noCostCount > 0 ? "border-amber-500/30 bg-amber-500/10" : "border-primary/10 bg-card"}`}>
          <p className="text-xs text-muted-foreground">Sin costo cargado</p>
          <p className={`text-2xl font-bold ${noCostCount > 0 ? "text-amber-400" : "text-foreground"}`}>{noCostCount}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-primary/10 bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-xl">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Buscar por nombre, marca o código..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 bg-background border-primary/10 text-foreground placeholder:text-muted-foreground"
            />
          </div>
          {filteredProducts.length > 0 && (
            <Button variant="outline" size="sm" onClick={toggleSelectAll} className="border-primary/30 bg-transparent text-muted-foreground hover:text-foreground">
              {allFilteredSelected ? "Quitar selección" : `Seleccionar todos (${filteredProducts.length})`}
            </Button>
          )}
          {isApparel && selectedProducts.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowLabels(true)}
              className="gap-2 border-primary/30 bg-transparent text-muted-foreground hover:text-foreground"
            >
              <Printer className="h-4 w-4" />
              Imprimir etiquetas
            </Button>
          )}
          {isOwner && selectedProducts.length > 0 && (
            <Button size="sm" onClick={() => setShowBulkDelete(true)} className="gap-2 bg-red-500 text-white hover:bg-red-600">
              <Trash2 className="h-4 w-4" />
              Borrar {selectedProducts.length}
            </Button>
          )}
          {selectedProducts.length > 0 && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-primary/20 border border-primary/30">
              <CheckSquare className="w-4 h-4 text-primary" />
              <span className="text-sm text-primary font-medium">
                {selectedProducts.length} seleccionado{selectedProducts.length !== 1 ? "s" : ""}
              </span>
              <button onClick={() => setSelectedProducts([])} className="ml-1 text-primary/70 hover:text-primary">
                ×
              </button>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-primary" />
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Categorías</span>
            {selectedCategory !== "all" && (
              <button
                onClick={() => {
                  setSelectedCategory("all")
                  setSelectedSubcategory(null)
                }}
                className="text-xs text-primary hover:text-primary/80 font-medium flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                Limpiar filtros
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => {
                setSelectedCategory("all")
                setSelectedSubcategory(null)
              }}
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
                selectedCategory === "all"
                  ? "bg-primary/20 text-primary border-primary/50"
                  : "bg-background text-muted-foreground border-primary/10 hover:text-foreground hover:border-primary/30"
              }`}
            >
              <Package className="w-4 h-4" />
              Todas
              <span className="rounded-full bg-primary/10 px-2 text-xs font-bold">{products.length}</span>
            </button>
            {categories
              .filter((cat) => cat !== "all")
              .map((cat) => {
                const Icon = getCategoryIcon(cat)
                const count = products.filter((p) => p.category === cat).length
                const isSelected = selectedCategory === cat

                return (
                  <button
                    key={cat}
                    onClick={() => {
                      setSelectedCategory(cat)
                      setSelectedSubcategory(null)
                    }}
                    className={`inline-flex max-w-full items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
                      isSelected
                        ? `bg-gradient-to-r ${getCategoryColor(cat)}`
                        : "bg-background text-muted-foreground border-primary/10 hover:text-foreground hover:border-primary/30"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate max-w-[220px]">{cat}</span>
                    <span className={`rounded-full px-2 text-xs font-bold ${isSelected ? "bg-white/20" : "bg-primary/10"}`}>
                      {count}
                    </span>
                  </button>
                )
              })}
          </div>
        </div>

        {subcategories.length > 0 && (
          <div className="space-y-2 border-t border-primary/10 pt-3">
            <span className="text-xs font-semibold text-foreground uppercase tracking-wider">
              Subcategorías de {selectedCategory}
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setSelectedSubcategory(null)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors ${
                  !selectedSubcategory
                    ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                    : "bg-background text-muted-foreground border-primary/10 hover:text-foreground hover:border-cyan-500/30"
                }`}
              >
                Todas
                <span className="rounded-full bg-primary/10 px-2 text-xs font-bold">
                  {products.filter((p) => p.category === selectedCategory).length}
                </span>
              </button>
              {subcategories.map((subcat) => {
                const count = products.filter((p) => p.category === selectedCategory && p.subcategory === subcat).length
                const isSelected = selectedSubcategory === subcat

                return (
                  <button
                    key={subcat}
                    onClick={() => setSelectedSubcategory(subcat)}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors ${
                      isSelected
                        ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                        : "bg-background text-muted-foreground border-primary/10 hover:text-foreground hover:border-cyan-500/30"
                    }`}
                  >
                    {subcat}
                    <span className="rounded-full bg-primary/10 px-2 text-xs font-bold">{count}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Loading state */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <RefreshCw className="w-8 h-8 text-primary animate-spin" />
        </div>
      ) : (
        /* Lista de productos: sin scroll lateral en ninguna pantalla */
        <div className="rounded-xl border border-primary/10 bg-card overflow-hidden">
          {/* Celulares: tarjetas */}
          <div className="md:hidden divide-y divide-primary/10">
            {filteredProducts.length === 0 ? (
              <p className="p-8 text-center text-muted-foreground">
                No hay productos. Agrega uno o importa desde CSV.
              </p>
            ) : (
              paginatedProducts.map((product) => (
                <div key={product.id} className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <button
                      onClick={() => toggleProductSelection(product.id)}
                      className="mt-1 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {selectedProducts.includes(product.id) ? (
                        <CheckSquare className="w-5 h-5 text-primary" />
                      ) : (
                        <Square className="w-5 h-5" />
                      )}
                    </button>
                    {product.image_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={product.image_url} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-lg bg-white object-contain" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-foreground font-semibold break-words">{product.name}</p>
                      {isApparel && variantLabel(product) && (
                        <p className="text-xs text-cyan-400">{variantLabel(product)}</p>
                      )}
                      {product.barcode && <p className="text-xs text-muted-foreground font-mono">{product.barcode}</p>}
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {product.is_active === false && (
                          <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                            Desactivado
                          </span>
                        )}
                        <span className={`rounded-full border bg-gradient-to-r px-2 py-0.5 text-xs ${getCategoryColor(product.category)}`}>
                          {product.category}
                        </span>
                        {product.brand && <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground">{product.brand}</span>}
                        {product.subcategory && (
                          <span className="rounded-full border border-cyan-500/20 bg-cyan-500/10 px-2 py-0.5 text-xs text-cyan-400">
                            {product.subcategory}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <p className="text-xs text-muted-foreground">Precio</p>
                      <p className="text-primary font-semibold">{formatMoney(product.price)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Costo</p>
                      {product.cost > 0 ? (
                        <p className="text-foreground">{formatMoney(product.cost)}</p>
                      ) : (
                        <p className="text-amber-400">Sin costo</p>
                      )}
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Stock</p>
                      <p className={product.stock <= 0 ? "text-red-400" : product.stock <= lowStockLimit(product) ? "text-yellow-400" : "text-foreground"}>
                        {product.stock} un.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => handleEdit(product)} className="flex-1 border-primary/30 gap-1.5">
                      <Edit2 className="w-4 h-4" />
                      Editar
                    </Button>
                    {product.is_active === false ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleReactivate(product.id)}
                        className="flex-1 border-green-500/30 text-green-400 hover:bg-green-500/10 gap-1.5"
                      >
                        Reactivar
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleDelete(product.id)}
                        className="flex-1 border-red-500/30 text-red-400 hover:bg-red-500/10 gap-1.5"
                      >
                        <Trash2 className="w-4 h-4" />
                        Eliminar
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Tablet y computadora: tabla que se ajusta al ancho (nunca scroll lateral) */}
          <table className="hidden md:table w-full table-fixed">
            <thead>
              <tr className="border-b border-primary/10 bg-muted/30">
                <th className="w-12 p-3 text-left">
                  <button onClick={toggleSelectAll} className="text-muted-foreground hover:text-foreground transition-colors">
                    {allFilteredSelected ? (
                      <CheckSquare className="w-4 h-4 text-primary" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </th>
                <th className="p-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">Producto</th>
                <th className="hidden xl:table-cell w-28 p-3 text-right text-xs font-semibold uppercase tracking-wide text-muted-foreground">Costo</th>
                <th className="w-28 p-3 text-right text-xs font-semibold uppercase tracking-wide text-muted-foreground">Precio</th>
                <th className="hidden xl:table-cell w-24 p-3 text-right text-xs font-semibold uppercase tracking-wide text-muted-foreground">Margen</th>
                <th className="w-32 p-3 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">Stock</th>
                <th className="w-24 p-3 text-right text-xs font-semibold uppercase tracking-wide text-muted-foreground">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-muted-foreground">
                    No hay productos. Agrega uno o importa desde CSV.
                  </td>
                </tr>
              ) : (
                paginatedProducts.map((product) => {
                  const margin = product.price > 0 && product.cost > 0 ? ((product.price - product.cost) / product.price) * 100 : null
                  const out = product.stock <= 0
                  const low = !out && product.stock <= lowStockLimit(product)
                  return (
                    <tr key={product.id} className="border-b border-primary/5 align-middle transition-colors hover:bg-muted/40">
                      <td className="p-3">
                        <button
                          onClick={() => toggleProductSelection(product.id)}
                          className="text-muted-foreground hover:text-foreground transition-colors"
                        >
                          {selectedProducts.includes(product.id) ? (
                            <CheckSquare className="w-4 h-4 text-primary" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="p-3">
                        <div className="flex items-start gap-3 min-w-0">
                          {product.image_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={product.image_url} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-lg bg-white object-contain" />
                          ) : (
                            <div className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-gradient-to-br ${getCategoryColor(product.category)}`}>
                              {(() => {
                                const Icon = getCategoryIcon(product.category)
                                return <Icon className="h-5 w-5" />
                              })()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground break-words leading-snug">{product.name}</p>
                            {isApparel && variantLabel(product) && (
                              <p className="text-xs text-cyan-400">{variantLabel(product)}</p>
                            )}
                            {isApparel && product.import_notes && (
                              <p className="text-xs text-amber-400">{product.import_notes}</p>
                            )}
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {product.is_active === false && (
                                <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                                  Desactivado
                                </span>
                              )}
                              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{product.category}</span>
                              {product.subcategory && (
                                <span className="rounded-full border border-cyan-500/20 bg-cyan-500/10 px-2 py-0.5 text-xs text-cyan-400">
                                  {product.subcategory}
                                </span>
                              )}
                              {product.brand && <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground">{product.brand}</span>}
                              {product.line && <span className="text-xs text-muted-foreground">{product.line}</span>}
                              {product.supplier && <span className="text-xs text-muted-foreground">· Prov. {product.supplier}</span>}
                              {product.barcode && <span className="font-mono text-xs text-muted-foreground">· {product.barcode}</span>}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="hidden xl:table-cell p-3 text-right">
                        {product.cost > 0 ? (
                          <span className="text-muted-foreground">{formatMoney(product.cost)}</span>
                        ) : (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-400">Sin costo</span>
                        )}
                      </td>
                      <td className="p-3 text-right font-semibold text-primary">
                        {formatMoney(product.price)}
                        {isApparel && !!product.cash_price && (
                          <span className="block text-xs font-normal text-muted-foreground">Contado {formatMoney(product.cash_price)}</span>
                        )}
                      </td>
                      <td className="hidden xl:table-cell p-3 text-right">
                        {margin === null ? (
                          <span className="text-muted-foreground">-</span>
                        ) : (
                          <span className={margin >= 30 ? "text-green-400" : "text-yellow-400"}>{margin.toFixed(0)}%</span>
                        )}
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                            out
                              ? "bg-red-500/15 text-red-400"
                              : low
                                ? "bg-yellow-500/15 text-yellow-400"
                                : "bg-green-500/15 text-green-400"
                          }`}
                        >
                          {(out || low) && <AlertTriangle className="h-3.5 w-3.5" />}
                          {out ? "Sin stock" : `${product.stock} un.`}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleEdit(product)}
                            title="Editar"
                            className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                          >
                            <Edit2 className="w-4 h-4" />
                          </Button>
                          {product.is_active === false ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleReactivate(product.id)}
                              title="Reactivar"
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-green-400"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDelete(product.id)}
                              title="Eliminar"
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-red-400"
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between p-4 border-t border-primary/10">
              <div className="text-sm text-muted-foreground">
                Mostrando {(currentPage - 1) * PRODUCTS_PER_PAGE + 1} -{" "}
                {Math.min(currentPage * PRODUCTS_PER_PAGE, filteredProducts.length)} de {filteredProducts.length}{" "}
                productos
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="border-primary/20"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                    let pageNum: number
                    if (totalPages <= 5) {
                      pageNum = i + 1
                    } else if (currentPage <= 3) {
                      pageNum = i + 1
                    } else if (currentPage >= totalPages - 2) {
                      pageNum = totalPages - 4 + i
                    } else {
                      pageNum = currentPage - 2 + i
                    }
                    return (
                      <Button
                        key={pageNum}
                        variant={currentPage === pageNum ? "default" : "outline"}
                        size="sm"
                        onClick={() => setCurrentPage(pageNum)}
                        className={`w-8 h-8 p-0 ${currentPage === pageNum ? "bg-primary text-primary-foreground" : "border-primary/20"}`}
                      >
                        {pageNum}
                      </Button>
                    )
                  })}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="border-primary/20"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Product Modal */}
      <ProductModal
        open={showModal}
        onClose={() => {
          setShowModal(false)
          setEditingProduct(null)
        }}
        product={editingProduct}
        onSave={handleSave}
        products={products}
        onQuickAddStock={handleQuickAddStock}
        onStartReception={handleStartReception}
        initialBarcode={initialBarcode}
        businessType={businessType}
      />

      <BulkDeleteDialog
        open={showBulkDelete}
        count={selectedProducts.length}
        total={products.length}
        progress={deleteProgress}
        onClose={() => setShowBulkDelete(false)}
        onConfirm={handleBulkDelete}
      />

      {/* CSV Import Modal */}
      {isApparel ? (
        <ApparelImportModal open={showCSVModal} onClose={() => setShowCSVModal(false)} kioskoId={kioskoId} onDone={() => fetchProducts()} />
      ) : (
        <CSVImportModal open={showCSVModal} onClose={() => setShowCSVModal(false)} onImport={handleCSVImport} />
      )}

      {/* Price Adjustment Modal */}
      <PriceAdjustmentModal
        open={showPriceModal}
        onClose={() => setShowPriceModal(false)}
        products={products}
        selectedProducts={selectedProducts}
        categories={categories.filter((c) => c !== "all")}
        onApply={handlePriceAdjustment}
      />

      {/* Cajita de detalle al escanear un producto ya cargado */}
      <ProductDetailModal
        open={showDetailModal}
        onClose={() => {
          setShowDetailModal(false)
          setScannedProduct(null)
        }}
        product={scannedProduct}
        onEdit={handleEdit}
        onQuickAddStock={handleQuickAddStock}
        onStartReception={handleStartReception}
      />

      <PrintLabelsModal
        open={showLabels}
        kioskoId={kioskoId}
        products={labelProducts}
        usedCodes={showLabels ? products.flatMap((p) => (p.barcode ? [p.barcode] : [])) : []}
        canSave={permissions.can_manage_inventory}
        onClose={() => setShowLabels(false)}
        onCodesSaved={(codes) => setProducts((prev) => prev.map((p) => (codes.has(p.id) ? { ...p, barcode: codes.get(p.id) } : p)))}
      />

      <LinkBarcodeModal
        code={linkCode}
        kioskoId={kioskoId}
        products={linkable}
        onClose={() => setLinkCode(null)}
        onCreateNew={openCreateWithCode}
        onLinked={(variant, code) => {
          const linked = products.find((p) => p.id === variant.id)
          setProducts((prev) => prev.map((p) => (p.id === variant.id ? { ...p, barcode: code } : p)))
          setLinkCode(null)
          toast.success("Código asociado", "La próxima vez que lo escanees aparece este producto")
          if (linked) {
            setScannedProduct({ ...linked, barcode: code })
            setShowDetailModal(true)
          }
        }}
      />

      {/* Camara para buscar por scanner en celulares/tablets sin pistolita USB */}
      <CameraScanner
        isOpen={showLookupScanner}
        onClose={() => setShowLookupScanner(false)}
        onScan={handleScanLookup}
      />
    </div>
  )
}
