"use client"

import { useState, useEffect, useCallback, useMemo, useRef } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { ProductGrid } from "@/components/pos/product-grid"
import { Cart } from "@/components/pos/cart"
import { ChoiceModal, type ChoiceOption } from "@/components/pos/choice-modal"
import { prorateComponents } from "@/lib/pos/promotion-pricing"
import { SurchargeModal, isSurchargeActiveNow, DEFAULT_SURCHARGE, type SurchargeConfig } from "@/components/pos/surcharge-modal"
import { PaymentModal } from "@/components/pos/payment-modal"
import { ReceiptModal } from "@/components/pos/receipt-modal"
import { Search, Barcode, History, Bluetooth, Loader2, WifiOff, Wifi, ShoppingCart, X, Moon, Camera } from "lucide-react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"
import { useScanner } from "@/lib/hooks/use-scanner"
import { CameraScanner } from "@/components/mobile/camera-scanner"
import { useToast } from "@/components/ui/toast-provider"
import { enqueueSale, flushQueuedSales } from "@/lib/offline/sales-queue"
import { findByCode, normalizeBarcode } from "@/lib/products/barcode-match"

// Fila de "products" -> producto de la grilla del POS.
// En locales de ropa cada talle/color es su propio producto: se suma al nombre
// ("Remera X · Negro · T. M") para distinguirlo en la grilla, el carrito y el
// ticket. Los productos sin talle ni color (kioscos) quedan igual que siempre.
const mapDbProduct = (p: any) => ({
  id: p.id,
  name: variantLabel(p) ? `${p.name} · ${variantLabel(p)}` : p.name,
  category: p.category || "Sin categoría",
  price: p.price || 0,
  stock: p.stock_quantity || 0,
  barcode: p.barcode,
  sku: p.sku,
  status: p.stock_quantity <= 0 ? "out_of_stock" : p.stock_quantity <= lowStockLimit(p) ? "low_stock" : "active",
  // Sólo si el producto los tiene: esta lista se guarda en el navegador para vender
  // sin conexión, y en kioscos con miles de productos no hay que agrandarla.
  ...(p.image_url ? { imageUrl: p.image_url } : {}),
  ...(p.parent_code ? { parentCode: p.parent_code, baseName: p.name } : {}),
  ...(p.color ? { color: p.color } : {}),
  ...(p.size ? { size: p.size } : {}),
  ...(p.brand && p.parent_code ? { brand: p.brand } : {}),
  ...(p.manufacturer_code ? { manufacturerCode: p.manufacturer_code } : {}),
  ...(Number(p.cash_price) > 0 ? { cashPrice: Number(p.cash_price) } : {}),
})
import { cn } from "@/lib/utils"
import { variantLabel } from "@/lib/business-type"
import { buildGroup, findByArticleCode, groupForGrid, lowStockLimit, siblingsOf, type VariantGroup } from "@/lib/products/variants"
import { LinkBarcodeModal } from "@/components/products/link-barcode-modal"
import { VariantPickerModal } from "@/components/pos/variant-picker-modal"
import { EMPLOYEE_CONSUMPTION, applyEmployeeDiscount, clampDiscountPct } from "@/lib/employee-consumption"
import { useTheme } from "@/lib/theme-context"
import { useEmployeePermissions } from "@/lib/hooks/use-employee-permissions"
import { AccessDenied } from "@/components/ui/access-denied"

// La notificacion de venta (Telegram/WhatsApp) la manda PaymentModal via
// /api/notifications/sale despues de llamar a onPayment (este handlePayment).
// Antes tambien se mandaba un segundo mensaje desde aca -> llegaban dos avisos
// por cada venta, uno corto y uno larguisimo con el detalle producto por
// producto. Se saco ese segundo camino, no hace falta nada aca.

export interface CartItem {
  id: string
  name: string
  price: number
  /** Precio contado, si el producto tiene uno. */
  cashPrice?: number
  quantity: number
  stock: number
  isPromotion?: boolean
  promotionComponents?: { productId: string; productName: string; quantity: number; unitPrice: number }[]
}

export default function VentasPage() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const searchInputRef = useRef<HTMLInputElement>(null)
  const { config } = useTheme()
  const { permissions, loading: permsLoading } = useEmployeePermissions()
  const [searchInput, setSearchInput] = useState("")
  const [searchQuery, setSearchQuery] = useState("")
  // Carrito a precio de lista. Lo que se muestra y se cobra es `cart`, más abajo.
  const [listCart, setCart] = useState<CartItem[]>([])
  const [useCashPrice, setUseCashPrice] = useState(false)
  const cart = useMemo(
    () => (useCashPrice ? listCart.map((i) => (i.cashPrice ? { ...i, price: i.cashPrice } : i)) : listCart),
    [listCart, useCashPrice],
  )
  const [pickingGroup, setPickingGroup] = useState<VariantGroup | null>(null)
  // Código escaneado sin producto (sólo locales de ropa): se pregunta cuál es.
  const [linkCode, setLinkCode] = useState<string | null>(null)
  const [selectedCategory, setSelectedCategory] = useState("all")
  const PRODUCTS_PAGE_SIZE = 60
  const [visibleCount, setVisibleCount] = useState(PRODUCTS_PAGE_SIZE)
  const [showPayment, setShowPayment] = useState(false)
  const [showReceipt, setShowReceipt] = useState(false)
  const [showCameraScanner, setShowCameraScanner] = useState(false)
  const cartRef = useRef<CartItem[]>([])
  const [lastSale, setLastSale] = useState<{
    saleId?: string
    saleNumber?: string
    items: CartItem[]
    total: number
    method: string
    offline?: boolean
    note?: string
  } | null>(null)
  const [products, setProducts] = useState<any[]>([])
  const [promotions, setPromotions] = useState<
    {
      id: string
      name: string
      price: number
      items: { product_id: string; quantity: number }[]
      choice: { quantity: number; categories: string[] } | null
    }[]
  >([])
  // Promocion con "bebida a eleccion" esperando que se elija la bebida antes de entrar al carrito.
  const [choicePromo, setChoicePromo] = useState<any | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [kioskoId, setKioskoId] = useState<string>("")
  const [kioskoName, setKioskoName] = useState<string>("ATLAS ONE")
  const [kioskoAddress, setKioskoAddress] = useState<string>("")
  const [employeeId, setEmployeeId] = useState<string | null>(null)
  const [employeeName, setEmployeeName] = useState<string>("")
  const [userRole, setUserRole] = useState<string>("")
  // Vendedor de la venta: el empleado logueado, o (si vende el dueño) el que elija en el carrito.
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([])
  // Consumo de empleado (script 247): el % lo configura sólo el dueño.
  const [employeeDiscountPct, setEmployeeDiscountPct] = useState(0)
  const [isConsumption, setIsConsumption] = useState(false)
  const [consumerId, setConsumerId] = useState("")
  const [sellerId, setSellerId] = useState<string>("")
  const [showMobileCart, setShowMobileCart] = useState(false)
  const [openRegisterId, setOpenRegisterId] = useState<string | null>(null)
  const [showOpenCash, setShowOpenCash] = useState(false)
  const [openCashBalance, setOpenCashBalance] = useState("")
  const [openingCash, setOpeningCash] = useState(false)
  const [arcaStatus, setArcaStatus] = useState<{ ready: boolean; reason?: string; environment?: string }>(
    { ready: false, reason: "Cargando configuración de ARCA..." },
  )
  // Recargo automático por franja horaria (ej: +10% de 22 a 4hs), aplicado a todos los productos.
  const [surchargeConfig, setSurchargeConfig] = useState<SurchargeConfig | null>(null)
  const [showSurchargeModal, setShowSurchargeModal] = useState(false)
  const [nowTick, setNowTick] = useState(() => new Date())

  const supabase = createClient()
  const toast = useToast()

  // Revisa cada 30s si entramos o salimos de la franja de recargo, sin tener que recargar la página.
  useEffect(() => {
    const id = setInterval(() => setNowTick(new Date()), 30_000)
    return () => clearInterval(id)
  }, [])

  const surchargeActive = useMemo(() => isSurchargeActiveNow(surchargeConfig, nowTick), [surchargeConfig, nowTick])

  // Con el recargo activo, el precio que se muestra y el que se cobra (y por lo tanto el que
  // queda en el ticket) ya vienen aumentados: todo lo que sigue usa products.price como si fuera
  // el precio real de venta en este momento.
  // Precio con el recargo aplicado (si está activo y el id no está excluido). Sirve tanto para
  // productos sueltos como para promociones: los dos comparten la lista de excluidos.
  const applySurcharge = useCallback(
    (price: number, id: string) => {
      if (!surchargeActive || !surchargeConfig) return price
      if ((surchargeConfig.excluded_product_ids || []).includes(id)) return price
      return Math.round(price * (1 + surchargeConfig.percentage / 100))
    },
    [surchargeActive, surchargeConfig],
  )

  const displayProducts = useMemo(() => {
    if (!surchargeActive || !surchargeConfig) return products
    // Los productos excluidos del recargo mantienen su precio normal.
    return products.map((p) => {
      const price = applySurcharge(p.price, p.id)
      return price === p.price ? p : { ...p, price, ...(p.cashPrice ? { cashPrice: applySurcharge(p.cashPrice, p.id) } : {}) }
    })
  }, [products, surchargeActive, surchargeConfig, applySurcharge])

  useEffect(() => {
    const scanParam = searchParams.get("scan")
    if (scanParam && products.length > 0) {
      handleBarcodeScanned(scanParam)
      // Clear the URL param
      window.history.replaceState({}, "", "/dashboard/ventas")
    }
  }, [searchParams, products])

  // El boton "Escanear" del nav inferior (mobile) linkea con ?scanner=1 para
  // abrir la camara directo, sin un segundo toque dentro de la pantalla.
  useEffect(() => {
    if (searchParams.get("scanner") === "1") {
      setShowCameraScanner(true)
      window.history.replaceState({}, "", "/dashboard/ventas")
    }
  }, [searchParams])

  useEffect(() => {
    cartRef.current = cart
    // Cada venta arranca a precio de lista: el contado se elige en cada una.
    if (cart.length === 0) setUseCashPrice(false)
  }, [cart])

  // "Anular y rehacer" desde el historial: la venta anulada deja sus productos
  // en localStorage y el POS los carga en el carrito (una sola vez).
  useEffect(() => {
    if (products.length === 0 || typeof window === "undefined") return
    let raw: string | null = null
    try {
      raw = window.localStorage.getItem("atlas.redoSale.v1")
      if (raw) window.localStorage.removeItem("atlas.redoSale.v1")
    } catch {
      return
    }
    if (!raw) return

    try {
      const saved = JSON.parse(raw) as { sale_number?: string; items?: { product_id: string; name: string; quantity: number }[] }
      const missing: string[] = []
      const nextCart: CartItem[] = []
      for (const it of saved.items || []) {
        const p = products.find((x: any) => x.id === it.product_id)
        if (!p) {
          missing.push(it.name)
          continue
        }
        const existing = nextCart.find((c) => c.id === p.id)
        // No se recorta por stock disponible: "sin stock" ya no bloquea la venta,
        // así que rehacerla repone la cantidad completa que se vendió.
        if (existing) existing.quantity += it.quantity
        else nextCart.push({ id: p.id, name: p.name, price: p.price, cashPrice: p.cashPrice, quantity: it.quantity, stock: p.stock })
      }
      if (nextCart.length > 0) setCart(nextCart)
      toast.info(
        `Rehaciendo la venta ${saved.sale_number ?? ""}`.trim(),
        missing.length > 0 ? `No encontrados: ${missing.join(", ")}` : "Corregí lo que haga falta y cobrala de nuevo",
      )
    } catch {
      // datos inválidos: se ignora
    }
  }, [products])

  // Scanner integration
  // Confirma contra la base el precio de un producto recién escaneado. La lista del POS se
  // carga al abrir la pantalla: si el precio se cambió después (otra pestaña, otro equipo,
  // aumento masivo), sin esto se seguía cobrando el precio viejo hasta recargar la página.
  const verifyScannedPrice = useCallback(
    async (productId: string, shownBasePrice: number) => {
      const { data } = await supabase
        .from("products")
        .select("*") // "*": cash_price puede no existir todavía (script 247)
        .eq("id", productId)
        .maybeSingle()
      if (!data) return
      const freshPrice = Number(data.price) || 0
      const freshStock = data.stock_quantity || 0
      const freshCash = Number(data.cash_price) > 0 ? Number(data.cash_price) : undefined
      setProducts((prev) =>
        prev.map((p) => (p.id === productId ? { ...p, price: freshPrice, cashPrice: freshCash, stock: freshStock } : p)),
      )
      const chargedCash = freshCash ? applySurcharge(freshCash, productId) : undefined
      setCart((prev) =>
        prev.map((item) =>
          item.id === productId && !item.isPromotion && item.cashPrice !== chargedCash ? { ...item, cashPrice: chargedCash } : item,
        ),
      )
      if (freshPrice !== shownBasePrice) {
        const charged = applySurcharge(freshPrice, productId)
        setCart((prev) => prev.map((item) => (item.id === productId && !item.isPromotion ? { ...item, price: charged } : item)))
        toast.info("Precio actualizado", `Se tomó el precio actual: $${charged.toLocaleString("es-AR")}`)
      }
    },
    [supabase, applySurcharge, toast],
  )

  // Si el código no está en la lista cargada (p. ej. el producto se creó o se le cargó el
  // código después de abrir el POS), se busca directo en la base antes de decir "no encontrado".
  const lookupBarcodeInDb = useCallback(
    async (barcode: string) => {
      if (!kioskoId) return null
      const raw = barcode.trim()
      const candidates = Array.from(new Set([raw, normalizeBarcode(raw)])).filter(Boolean)
      const { data } = await supabase
        .from("products")
        .select("*")
        .eq("kiosko_id", kioskoId)
        .or("is_active.is.null,is_active.eq.true")
        .or(candidates.map((c) => `barcode.eq.${c},sku.eq.${c}`).join(","))
        .limit(5)
      let row = data?.[0]
      if (!row) {
        // Último intento: el código guardado tiene espacios o ceros de más.
        const { data: like } = await supabase
          .from("products")
          .select("*")
          .eq("kiosko_id", kioskoId)
          .or("is_active.is.null,is_active.eq.true")
          .ilike("barcode", `%${normalizeBarcode(raw)}%`)
          .limit(10)
        row = findByCode((like || []) as any[], raw)
      }
      return row ? mapDbProduct(row) : null
    },
    [kioskoId, supabase],
  )

  const handleBarcodeScanned = useCallback(
    async (barcode: string) => {
      // Mientras se elige a qué producto corresponde un código, no se escanea otro.
      if (linkCode) return
      // Un escaneo siempre deja el buscador limpio y con el foco puesto.
      setSearchInput("")
      setSearchQuery("")
      const refocus = () => {
        if (typeof window !== "undefined" && window.innerWidth >= 1024) searchInputRef.current?.focus()
      }

      const announce = (found: any) => {
        addToCart(found)
        if (found.stock <= 0) {
          toast.warning("Agregado sin stock registrado", `"${found.name}" x1 — revisar el conteo de stock`)
        } else {
          // Muestra el stock bajando (ej. 15 -> 14) para que quede clara la confirmacion
          // visual de que el escaneo se registro y va a descontar del conteo real.
          const alreadyInCart = cartRef.current.find((item) => item.id === found.id)?.quantity || 0
          const remaining = found.stock - alreadyInCart - 1
          toast.success("Producto agregado", `${found.name} · Stock: ${found.stock} → ${remaining}`)
        }
      }

      // displayProducts (no products): ya trae el precio con el recargo horario aplicado si corresponde,
      // e incluye productos sin stock (para poder avisar bien, en vez de decir "no encontrado").
      // La búsqueda tolera espacios y ceros de más en el código (ver lib/products/barcode-match).
      let product = findByCode(displayProducts, barcode)
      if (!product) {
        // Código de artículo o de fabricante: es el mismo para todos los talles.
        const sameArticle = findByArticleCode(displayProducts, barcode)
        if (sameArticle.length > 1) {
          setPickingGroup(buildGroup(sameArticle))
          return
        }
        product = sameArticle[0]
      }
      const matchByName = product ? null : displayProducts.find((p) => p.name.toLowerCase().includes(barcode.toLowerCase()))
      const found = product || matchByName

      if (found) {
        announce(found)
        refocus()
        if (!found.isPromotion) {
          const base = products.find((p) => p.id === found.id)
          if (base) verifyScannedPrice(found.id, base.price).catch(() => {})
        }
        return
      }

      const fromDb = await lookupBarcodeInDb(barcode).catch(() => null)
      if (fromDb) {
        setProducts((prev) => (prev.some((p) => p.id === fromDb.id) ? prev : [...prev, fromDb]))
        announce({
          ...fromDb,
          price: applySurcharge(fromDb.price, fromDb.id),
          ...(fromDb.cashPrice ? { cashPrice: applySurcharge(fromDb.cashPrice, fromDb.id) } : {}),
        })
      } else if (permissions.can_manage_inventory && products.some((p) => p.parentCode)) {
        setLinkCode(barcode)
        return
      } else {
        toast.warning("Producto no encontrado", `Código: ${barcode}`, {
          label: "Crear producto con este código",
          onClick: () => router.push(`/dashboard/productos?new_barcode=${encodeURIComponent(barcode)}`),
        })
      }
      refocus()
    },
    [displayProducts, products, toast, router, verifyScannedPrice, lookupBarcodeInDb, applySurcharge, linkCode, permissions.can_manage_inventory],
  )

  const {
    isListening,
    lastScan,
    isBluetoothSupported,
    bluetoothDevice,
    isConnecting,
    startListening,
    stopListening,
    connectBluetoothScanner,
    disconnectBluetoothScanner,
  } = useScanner({
    onScan: handleBarcodeScanned,
    minLength: 4,
    maxLength: 30,
  })

  // Auto-start scanner listening
  useEffect(() => {
    startListening()
    return () => stopListening()
  }, [])

  // El foco vuelve al buscador despues de cada accion (solo escritorio: en
  // celular abriria el teclado cada vez).
  useEffect(() => {
    if (showPayment || showReceipt || showMobileCart) return
    if (typeof window !== "undefined" && window.innerWidth >= 1024) searchInputRef.current?.focus()
  }, [cart, showPayment, showReceipt, showMobileCart])

  useEffect(() => {
    loadUserAndProducts()
  }, [])

  const loadUserAndProducts = async () => {
    setIsLoading(true)
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      setIsLoading(false)
      return
    }

    const { data: employeeData } = await supabase
      .from("employees")
      .select("id, kiosko_id, permissions, name")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle()

    if (employeeData) {
      setUserRole("employee")
      setEmployeeId(employeeData.id)
      setEmployeeName(employeeData.name || "")
      setKioskoId(employeeData.kiosko_id)
      loadKioskoInfo(employeeData.kiosko_id)
      loadProducts(employeeData.kiosko_id)
      loadPromotions(employeeData.kiosko_id)
      loadOpenRegister(employeeData.kiosko_id)
      loadSurcharge(employeeData.kiosko_id)
      loadEmployeeDiscount(employeeData.kiosko_id)
    } else {
      const { data: kioscos } = await supabase
        .from("kioscos")
        .select("id, name, location")
        .eq("owner_id", user.id)
        .limit(1)

      if (kioscos && kioscos.length > 0) {
        setUserRole("owner")
        setKioskoId(kioscos[0].id)
        setKioskoName(kioscos[0].name || "ATLAS ONE")
        setKioskoAddress(kioscos[0].location || "")
        loadProducts(kioscos[0].id)
        loadPromotions(kioscos[0].id)
        loadOpenRegister(kioscos[0].id)
        loadSurcharge(kioscos[0].id)
        loadEmployeeDiscount(kioscos[0].id)
        loadStaff(kioscos[0].id)
      } else {
        setIsLoading(false)
      }
    }
  }

  const loadEmployeeDiscount = async (kiosko_id: string) => {
    // "*" para no fallar si todavía no se corrió el script 247.
    const { data } = await supabase.from("kioscos").select("*").eq("id", kiosko_id).maybeSingle()
    setEmployeeDiscountPct(clampDiscountPct(data?.employee_discount_pct))
  }

  const loadStaff = async (kiosko_id: string) => {
    const { data } = await supabase
      .from("employees")
      .select("id, name")
      .eq("kiosko_id", kiosko_id)
      .eq("status", "active")
      .order("name")
    const list = (data || []).map((e: any) => ({ id: e.id as string, name: (e.name || "Empleado") as string }))
    setStaff(list)
    try {
      const saved = window.localStorage.getItem(`atlas.pos.seller.${kiosko_id}`) || ""
      setSellerId(list.some((m) => m.id === saved) ? saved : "")
    } catch {
      setSellerId("")
    }
  }

  const chooseSeller = (id: string) => {
    setSellerId(id)
    try {
      window.localStorage.setItem(`atlas.pos.seller.${kioskoId}`, id)
    } catch {
      // sin localStorage no se recuerda la eleccion
    }
  }

  const loadPromotions = async (kiosko_id: string) => {
    const { data, error } = await supabase
      .from("promotions")
      .select("id, name, price, choice_slots, promotion_items(product_id, quantity)")
      .eq("kiosko_id", kiosko_id)
      .order("name")

    if (error) {
      console.error("[v0] Error loading promotions:", error)
      return
    }

    setPromotions(
      (data || []).map((p: any) => ({
        id: p.id,
        name: p.name,
        price: p.price,
        items: (p.promotion_items || []).map((it: any) => ({ product_id: it.product_id, quantity: it.quantity })),
        choice:
          Array.isArray(p.choice_slots) && p.choice_slots.length > 0
            ? {
                quantity: Number(p.choice_slots[0].quantity) || 1,
                categories: p.choice_slots[0].categories || [],
              }
            : null,
      })),
    )
  }

  // Caja abierta del kiosko (una sola por vez). Sin caja abierta no se cobra:
  // la UI pide abrirla y register_sale tambien lo rechaza (scripts/210).
  const loadOpenRegister = async (kiosko_id: string) => {
    const cacheKey = `atlas.cache.openRegister.${kiosko_id}.v1`
    try {
      const { data, error } = await supabase
        .from("cash_registers")
        .select("id")
        .eq("kiosko_id", kiosko_id)
        .eq("status", "open")
        .order("opened_at", { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      setOpenRegisterId(data?.id ?? null)
      window.localStorage.setItem(cacheKey, data?.id ?? "")
    } catch {
      // Sin conexion: se usa la ultima caja conocida para poder seguir vendiendo.
      const cached = window.localStorage.getItem(cacheKey)
      if (cached) setOpenRegisterId(cached)
    }
  }

  const requestCheckout = () => {
    if (isConsumption && !consumptionEmployeeId) {
      toast.warning("Falta el empleado", "Elegí qué empleado se lleva los productos")
      return
    }
    if (!openRegisterId) {
      setShowMobileCart(false)
      setShowOpenCash(true)
      return
    }
    setShowMobileCart(false)
    setShowPayment(true)
  }

  const handleOpenCashAndContinue = async () => {
    if (openingCash) return
    if (!kioskoId) {
      toast.error(
        "No se encontró tu kiosco",
        "Tu usuario no figura como empleado activo de ningún kiosco. Pedile al dueño que revise tu alta en Empleados.",
      )
      return
    }
    setOpeningCash(true)
    try {
      // Otra pestana o usuario pudo haberla abierto: si ya hay una, se usa esa.
      const { data: existing } = await supabase
        .from("cash_registers")
        .select("id")
        .eq("kiosko_id", kioskoId)
        .eq("status", "open")
        .order("opened_at", { ascending: false })
        .limit(1)
        .maybeSingle()

      let registerId: string | null = existing?.id ?? null
      if (!registerId) {
        const { data, error } = await supabase
          .from("cash_registers")
          .insert({
            kiosko_id: kioskoId,
            employee_id: employeeId,
            opening_balance: Number(openCashBalance) || 0,
            status: "open",
          })
          .select("id")
          .single()
        if (error) throw error
        registerId = data.id
      }

      setOpenRegisterId(registerId)
      window.localStorage.setItem(`atlas.cache.openRegister.${kioskoId}.v1`, registerId ?? "")
      setShowOpenCash(false)
      setOpenCashBalance("")
      setShowPayment(true)
    } catch (error) {
      console.error("[v0] Error opening cash register:", error)
      toast.error("No se pudo abrir la caja", (error as any)?.message || "Intentá nuevamente en unos segundos")
    } finally {
      setOpeningCash(false)
    }
  }

  const loadKioskoInfo = async (kiosko_id: string) => {
    const { data } = await supabase.from("kioscos").select("name, location").eq("id", kiosko_id).single()

    if (data) {
      setKioskoName(data.name || "ATLAS ONE")
      setKioskoAddress(data.location || "")
    }
  }

  const loadProducts = useCallback(
    async (kiosko_id: string) => {
      try {
        // Trae TODOS los productos, tengan o no stock: si sólo trajéramos los que tienen
        // stock > 0, un producto recién creado sin stock cargado directamente no existiría
        // acá, y ni el escáner ni la grilla lo encontrarían (aunque esté bien guardado en
        // la base). La grilla ya sabe mostrar "Sin stock" y bloquear el agregado.
        // Se pide de a 1000: Supabase devuelve como máximo 1000 filas por consulta, y con más
        // productos los últimos (por nombre) quedaban afuera y el escáner decía "no encontrado".
        const productsData: any[] = []
        for (let from = 0; ; from += 1000) {
          const { data: page, error } = await supabase
            .from("products")
            .select("*")
            .eq("kiosko_id", kiosko_id)
            // is_active NULL se trata como activo (productos viejos de antes de que existiera la columna).
            .or("is_active.is.null,is_active.eq.true")
            .order("name")
            .order("id")
            .range(from, from + 999)
          if (error) throw error
          productsData.push(...(page || []))
          if (!page || page.length < 1000) break
        }

        if (productsData) {
          const mappedProducts = productsData.map(mapDbProduct)
          setProducts(mappedProducts)

          if (typeof window !== "undefined") {
            window.localStorage.setItem(`atlas.cache.products.${kiosko_id}.v1`, JSON.stringify(mappedProducts))
          }
        }
      } catch {
        if (typeof window !== "undefined") {
          const cached = window.localStorage.getItem(`atlas.cache.products.${kiosko_id}.v1`)
          if (cached) {
            try {
              const parsed = JSON.parse(cached)
              if (Array.isArray(parsed)) {
                setProducts(parsed)
                toast.warning("Modo offline", "Mostrando productos guardados")
              }
            } catch {
              // ignore
            }
          }
        }
      } finally {
        setIsLoading(false)
      }
    },
    [supabase, toast],
  )

  const loadSurcharge = useCallback(
    async (kiosko_id: string) => {
      const { data, error } = await supabase
        .from("price_surcharges")
        // "*" (y no la lista de columnas) para que no falle si todavía no se corrió el script 239.
        .select("*")
        .eq("kiosko_id", kiosko_id)
        .maybeSingle()
      if (error || !data) {
        setSurchargeConfig(null)
        return
      }
      setSurchargeConfig({
        enabled: data.enabled,
        percentage: Number(data.percentage) || 0,
        start_time: String(data.start_time).slice(0, 5),
        end_time: String(data.end_time).slice(0, 5),
        excluded_product_ids: Array.isArray(data.excluded_product_ids) ? data.excluded_product_ids : [],
      })
    },
    [supabase],
  )

  const loadArcaConfig = useCallback(
    async (kiosko_id: string) => {
      try {
        const { data: config, error } = await supabase
          .from("integration_configs")
          .select("arca_enabled, arca_cuit, arca_certificate, arca_private_key, arca_environment")
          .eq("kiosko_id", kiosko_id)
          .maybeSingle()

        if (error) {
          console.error("[ARCA] No se pudo cargar la config:", error)
          setArcaStatus({ ready: false, reason: "No pudimos verificar ARCA. Revisa Integraciones." })
          return
        }

        if (!config?.arca_enabled) {
          setArcaStatus({ ready: false, reason: "Activa ARCA en Integraciones para emitir factura." })
          return
        }

        if (!config.arca_cuit || !config.arca_certificate || !config.arca_private_key) {
          setArcaStatus({
            ready: false,
            reason: "Falta CUIT, certificado o clave privada en ARCA.",
          })
          return
        }

        setArcaStatus({ ready: true, environment: config.arca_environment || "testing" })
      } catch (err) {
        console.error("[ARCA] Error cargando config:", err)
        setArcaStatus({ ready: false, reason: "No pudimos verificar ARCA. Intenta de nuevo." })
      }
    },
    [supabase],
  )

  // Mantiene la lista al día sin recargar la página: al volver a la pestaña/app y cada 2 minutos.
  // Así un aumento de precios o un producto nuevo cargado desde otro lado llega solo al POS.
  useEffect(() => {
    if (!kioskoId || typeof window === "undefined") return
    const refresh = () => {
      if (document.visibilityState === "visible" && window.navigator.onLine) loadProducts(kioskoId)
    }
    const id = setInterval(refresh, 120_000)
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      clearInterval(id)
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [kioskoId, loadProducts])

  const syncOfflineSales = useCallback(async () => {
    if (typeof window === "undefined") return
    if (!window.navigator.onLine) return
    if (!kioskoId) return

    const result = await flushQueuedSales(supabase)
    if (!result) return

    if (result.flushed > 0) {
      toast.success("Ventas sincronizadas", `${result.flushed} venta(s) enviada(s)`)
      await loadProducts(kioskoId)
    }
  }, [kioskoId, loadProducts, supabase, toast])

  useEffect(() => {
    if (typeof window === "undefined") return
    const onOnline = () => {
      syncOfflineSales()
    }
    window.addEventListener("online", onOnline)
    return () => window.removeEventListener("online", onOnline)
  }, [syncOfflineSales])

  useEffect(() => {
    if (kioskoId) {
      loadArcaConfig(kioskoId)
    }
  }, [kioskoId, loadArcaConfig])

  useEffect(() => {
    syncOfflineSales()
  }, [kioskoId, syncOfflineSales])

  // Una promocion se vende como si fuera "un producto mas" del POS: se
  // deriva de products + promotions en cada render (no se persiste como
  // producto) para que el precio/stock de sus componentes este siempre al
  // dia. El stock disponible de la promo es cuantas veces se puede armar el
  // combo con el stock actual de cada componente; el precio de cada
  // componente se prorratea del precio de la promo segun su peso en el
  // precio normal, para que register_sale descuente stock real sin tocar
  // esa funcion (ver buildSaleItems).
  const promotionProducts = useMemo(
    () =>
      promotions
        .map((promo) => {
          const components = promo.items
            .map((it) => {
              const p = products.find((pr) => pr.id === it.product_id)
              if (!p) return null
              return { productId: p.id, productName: p.name, quantity: it.quantity, price: p.price, stock: p.stock }
            })
            .filter((c): c is NonNullable<typeof c> => c !== null)

          if (components.length === 0 && !promo.choice) return null

          const fixedAvailable = components.length > 0 ? Math.min(...components.map((c) => Math.floor(c.stock / c.quantity))) : Infinity

          // "Bebida a eleccion": el precio de cada componente se prorratea recien cuando se elige la bebida.
          let choiceAvailable = Infinity
          if (promo.choice) {
            const eligible = products.filter((pr) => promo.choice!.categories.includes(pr.category))
            choiceAvailable = eligible.reduce((best, pr) => Math.max(best, Math.floor(pr.stock / promo.choice!.quantity)), 0)
          }
          const availableStock = Math.min(fixedAvailable, choiceAvailable)

          // El recargo por horario también aplica a las promos (salvo que estén excluidas).
          // Se prorratea el precio ya recargado para que los componentes sumen lo que se cobra.
          const promoPrice = applySurcharge(promo.price, promo.id)
          const promotionComponents = promo.choice ? [] : prorateComponents(components, promoPrice)

          return {
            id: promo.id,
            name: promo.choice ? `${promo.name} (bebida a elección)` : promo.name,
            category: "Promociones",
            price: promoPrice,
            stock: Math.max(0, Number.isFinite(availableStock) ? availableStock : 0),
            status: availableStock > 0 ? "active" : "low_stock",
            isPromotion: true,
            promotionComponents,
            needsChoice: !!promo.choice,
            choice: promo.choice,
            fixedComponents: components,
            promoName: promo.name,
          }
        })
        .filter((p): p is NonNullable<typeof p> => p !== null),
    [promotions, products, applySurcharge],
  )

  const sellableProducts = useMemo(
    () => [...displayProducts, ...promotionProducts],
    [displayProducts, promotionProducts],
  )

  // Se derivan de los productos reales del kiosko (no de una lista fija) para
  // que los tabs del POS siempre coincidan con las categorías que existen de
  // verdad, incluso si difieren de las categorías "canónicas" sugeridas al
  // dar de alta un producto.
  const categories = useMemo(
    () => ["all", ...Array.from(new Set(sellableProducts.map((p) => p.category).filter(Boolean)))],
    [sellableProducts],
  )

  // Debounce: filtrar 12.000+ productos en cada tecla tildaba el buscador.
  useEffect(() => {
    const id = setTimeout(() => setSearchQuery(searchInput), 300)
    return () => clearTimeout(id)
  }, [searchInput])

  // Volver a la primera página cada vez que cambia el filtro.
  useEffect(() => {
    setVisibleCount(PRODUCTS_PAGE_SIZE)
  }, [searchQuery, selectedCategory])

  // Memoizado: con miles de productos, refiltrar en cada render (y cada tecla
  // renderiza la pagina) tildaba el buscador.
  const filteredProducts = useMemo(() => {
    const q = searchQuery.toLowerCase()
    return sellableProducts.filter((p) => {
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.barcode && String(p.barcode).includes(searchQuery.trim())) ||
        [(p as any).parentCode, (p as any).manufacturerCode, (p as any).brand].some((v) => v && String(v).toLowerCase().includes(q))
      const matchesCategory = selectedCategory === "all" || p.category === selectedCategory
      return matchesSearch && matchesCategory
    })
  }, [sellableProducts, searchQuery, selectedCategory])

  // Nunca renderizar el catálogo entero de una: con miles de SKUs eso es lo
  // que hacía que la grilla del POS se sintiera trabada al tipear o scrollear.
  // Ropa: una fila por artículo y el talle se elige al tocarla.
  const gridEntries = useMemo(() => groupForGrid(filteredProducts), [filteredProducts])
  const visibleProducts = gridEntries.slice(0, visibleCount)
  const hasMoreProducts = gridEntries.length > visibleProducts.length

  const addToCart = (product: any) => {
    if (product.needsChoice) {
      setChoicePromo(product)
      return
    }
    // "Sin stock" es un aviso, no un bloqueo: el conteo en el sistema suele atrasarse
    // respecto a lo que hay en el local, y bloquear la venta por eso dejaba productos
    // sin poder cobrarse aunque el kiosko los tuviera (bug real, 2026-10). El stock
    // puede quedar en negativo; eso es justamente la señal de "repasar este conteo".
    setCart((prev) => {
      const existing = prev.find((item) => item.id === product.id)
      if (existing) {
        if (product.stock > 0 && existing.quantity >= product.stock) return prev
        return prev.map((item) => (item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item))
      }
      return [
        ...prev,
        {
          id: product.id,
          name: product.name,
          price: product.price,
          cashPrice: product.cashPrice,
          quantity: 1,
          stock: product.stock,
          isPromotion: product.isPromotion,
          promotionComponents: product.promotionComponents,
        },
      ]
    })
    if (window.innerWidth < 1024) {
      // Don't auto-show, just update the count
    }
  }

  // Bebidas que se pueden elegir para la promocion (con stock, descontando lo que ya esta en el carrito).
  const getChoiceOptions = (): ChoiceOption[] => {
    if (!choicePromo?.choice) return []
    const used = new Map<string, number>()
    for (const si of buildSaleItems(cart)) used.set(si.productId, (used.get(si.productId) || 0) + si.quantity)
    return products
      .filter(
        (pr) =>
          choicePromo.choice.categories.includes(pr.category) &&
          pr.stock - (used.get(pr.id) || 0) >= choicePromo.choice.quantity,
      )
      .map((pr) => ({ id: pr.id, name: pr.name, price: pr.price, stock: pr.stock - (used.get(pr.id) || 0), category: pr.category }))
  }

  const handleChoiceSelected = (drink: ChoiceOption) => {
    const promo = choicePromo
    if (!promo?.choice) return
    const qty: number = promo.choice.quantity
    const fixed: { productId: string; productName: string; quantity: number; price: number; stock: number }[] = promo.fixedComponents
    const promotionComponents = prorateComponents(
      [...fixed, { productId: drink.id, productName: drink.name, quantity: qty, price: drink.price }],
      promo.price,
    )
    const stock = Math.min(
      ...fixed.map((c) => Math.floor(c.stock / c.quantity)),
      Math.floor(drink.stock / qty),
    )
    const cartId = `${promo.id}::${drink.id}`

    setCart((prev) => {
      const existing = prev.find((item) => item.id === cartId)
      if (existing) {
        if (existing.quantity >= stock) return prev
        return prev.map((item) => (item.id === cartId ? { ...item, quantity: item.quantity + 1 } : item))
      }
      return [
        ...prev,
        {
          id: cartId,
          name: `${promo.promoName} · ${drink.name}`,
          price: promo.price,
          quantity: 1,
          stock,
          isPromotion: true,
          promotionComponents,
        },
      ]
    })
    setChoicePromo(null)
  }

  const updateQuantity = (id: string, quantity: number) => {
    if (quantity <= 0) {
      setCart((prev) => prev.filter((item) => item.id !== id))
    } else {
      setCart((prev) => prev.map((item) => (item.id === id ? { ...item, quantity } : item)))
    }
  }

  const removeFromCart = (id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id))
  }

  const clearCart = () => setCart([])

  // El precio de cada producto ya incluye IVA (precio de góndola / consumidor final).
  // Una promocion no es una fila de products: al armar los items reales de
  // la venta (y al descontar stock localmente) se descompone en sus
  // productos componentes, para que tanto register_sale como el stock
  // offline descuenten el producto real, no la promo.
  const buildSaleItems = (items: CartItem[]) => {
    const out: { productId: string; productName: string; quantity: number; unitPrice: number }[] = []
    for (const item of items) {
      if (item.isPromotion && item.promotionComponents) {
        for (const comp of item.promotionComponents) {
          out.push({
            productId: comp.productId,
            productName: comp.productName,
            quantity: comp.quantity * item.quantity,
            unitPrice: comp.unitPrice,
          })
        }
      } else {
        out.push({ productId: item.id, productName: item.name, quantity: item.quantity, unitPrice: item.price })
      }
    }
    return out
  }

  // El total a cobrar es el subtotal; el IVA se desglosa solo a fines informativos/fiscales.
  const subtotal = cart.reduce((acc, item) => acc + item.price * item.quantity, 0)
  const saleSellerId = userRole === "employee" ? employeeId : sellerId || null
  // Consumo de empleado: si el que cobra es empleado, el consumo es suyo.
  const consumptionEmployeeId = userRole === "employee" ? employeeId : consumerId || null
  const consumptionEmployeeName =
    userRole === "employee" ? employeeName || "Empleado" : staff.find((m) => m.id === consumerId)?.name || ""
  const consumptionPct = isConsumption ? employeeDiscountPct : 0
  // Ítems reales de la venta (promos descompuestas) ya con el descuento aplicado.
  const saleLines = (items: CartItem[]) =>
    isConsumption ? applyEmployeeDiscount(buildSaleItems(items), consumptionPct).items : buildSaleItems(items)
  const total = isConsumption ? applyEmployeeDiscount(buildSaleItems(cart), consumptionPct).total : subtotal
  const consumptionDiscount = Math.max(0, Math.round((subtotal - total) * 100) / 100)
  const tax = total - total / 1.21
  const consumptionNote = isConsumption
    ? `Consumo empleado: ${consumptionEmployeeName || "empleado"} (${consumptionPct}% de descuento)`
    : undefined
  const receiptItems = (items: CartItem[]) =>
    isConsumption
      ? items.map((it) => ({ ...it, price: Math.round(it.price * (1 - consumptionPct / 100) * 100) / 100 }))
      : items

  const sellerControl = (
    <>
    {cart.some((i) => i.cashPrice) && (
      <div className="grid grid-cols-2 gap-1 rounded-lg border p-1" style={{ borderColor: config.border }} role="group" aria-label="Precio a cobrar">
        {[
          { cash: false, label: "Precio lista" },
          { cash: true, label: "Precio contado" },
        ].map((o) => (
          <button
            key={o.label}
            type="button"
            aria-pressed={useCashPrice === o.cash}
            onClick={() => setUseCashPrice(o.cash)}
            className={cn(
              "rounded-md py-2 text-sm font-medium transition-colors",
              useCashPrice === o.cash ? "bg-cyan-500 text-black" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    )}
    {userRole === "employee" ? (
      <div className="flex justify-between text-sm text-muted-foreground">
        <span>Vendedor</span>
        <span className="text-foreground">{employeeName || "Empleado"}</span>
      </div>
    ) : (
      staff.length > 0 && (
        <label className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>Vendedor</span>
          <select
            value={sellerId}
            onChange={(e) => chooseSeller(e.target.value)}
            className="h-9 max-w-[180px] flex-1 rounded-md border bg-transparent px-2 text-foreground"
            style={{ borderColor: config.border }}
          >
            <option value="" className="bg-card">
              Yo (dueño)
            </option>
            {staff.map((m) => (
              <option key={m.id} value={m.id} className="bg-card">
                {m.name}
              </option>
            ))}
          </select>
        </label>
      )
    )}
    {(userRole === "employee" || staff.length > 0) && (
      <div className="space-y-2 rounded-md border p-2" style={{ borderColor: config.border }}>
        <label className="flex cursor-pointer items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>Consumo empleado</span>
          <input
            type="checkbox"
            checked={isConsumption}
            onChange={(e) => setIsConsumption(e.target.checked)}
            className="h-4 w-4 accent-cyan-500"
          />
        </label>
        {isConsumption && userRole !== "employee" && (
          <select
            value={consumerId}
            onChange={(e) => setConsumerId(e.target.value)}
            className="h-9 w-full rounded-md border bg-transparent px-2 text-sm text-foreground"
            style={{ borderColor: config.border }}
          >
            <option value="" className="bg-card">
              ¿Qué empleado?
            </option>
            {staff.map((m) => (
              <option key={m.id} value={m.id} className="bg-card">
                {m.name}
              </option>
            ))}
          </select>
        )}
        {isConsumption && (
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Descuento empleado ({consumptionPct}%)</span>
            <span className="text-green-400">-${consumptionDiscount.toLocaleString("es-AR", { minimumFractionDigits: 2 })}</span>
          </div>
        )}
        {isConsumption && consumptionPct === 0 && (
          <p className="text-xs text-amber-400">El dueño todavía no configuró el % de descuento (Configuración).</p>
        )}
      </div>
    )}
    </>
  )


  // Al vaciarse el carrito (venta cobrada o "Vaciar"), el próximo cobro vuelve a ser normal.
  useEffect(() => {
    if (cart.length === 0) {
      setIsConsumption(false)
      setConsumerId("")
    }
  }, [cart.length])

  const applyCartToProducts = (currentProducts: any[], items: CartItem[]) => {
    const saleItems = buildSaleItems(items)
    const decrementByProduct = new Map<string, number>()
    for (const si of saleItems) {
      decrementByProduct.set(si.productId, (decrementByProduct.get(si.productId) || 0) + si.quantity)
    }

    const updated = currentProducts
      .map((p) => {
        const dec = decrementByProduct.get(p.id)
        if (!dec) return p
        const nextStock = Math.max(0, Number(p.stock ?? 0) - dec)
        return {
          ...p,
          stock: nextStock,
          status: nextStock <= lowStockLimit(p) ? "low_stock" : "active",
        }
      })
      .filter((p) => Number(p.stock ?? 0) > 0)

    if (typeof window !== "undefined" && kioskoId) {
      window.localStorage.setItem(`atlas.cache.products.${kioskoId}.v1`, JSON.stringify(updated))
    }

    return updated
  }

  const handlePayment = async (method: string) => {
    if (!openRegisterId) {
      setShowPayment(false)
      setShowOpenCash(true)
      return
    }
    try {
      const isOffline = typeof window !== "undefined" && !window.navigator.onLine
      const saleNumber = `V-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`

      if (isOffline) {
        enqueueSale({
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          createdAt: Date.now(),
          kioskoId,
          employeeId: saleSellerId,
          saleNumber,
          totalAmount: total,
          paymentMethod: method,
          cashRegisterId: openRegisterId,
          items: saleLines(cart).map((si) => ({
            productId: si.productId,
            quantity: si.quantity,
            unitPrice: si.unitPrice,
          })),
          ...(isConsumption ? { saleType: EMPLOYEE_CONSUMPTION, consumerEmployeeId: consumptionEmployeeId } : {}),
        })

        setProducts((prev) => applyCartToProducts(prev, cart))
        toast.warning("Venta guardada offline", "Se sincronizará al reconectar")

        setLastSale({ items: receiptItems(cart), total, method, offline: true, saleNumber, note: consumptionNote })
        setShowPayment(false)
        setShowReceipt(true)
        setCart([])
        setShowMobileCart(false)
        return
      }

      // Registro atómico e idempotente en el servidor: cabecera + items +
      // descuento de stock en una sola transacción (ver register_sale).
      const { data: rpcData, error: saleError } = await supabase.rpc("register_sale", {
        p_sale: {
          kiosko_id: kioskoId,
          employee_id: saleSellerId,
          sale_number: saleNumber,
          total_amount: total,
          payment_method: method,
          cash_register_id: openRegisterId,
          ...(isConsumption ? { sale_type: EMPLOYEE_CONSUMPTION, consumer_employee_id: consumptionEmployeeId } : {}),
          items: saleLines(cart).map((si) => ({
            product_id: si.productId,
            product_name: si.productName,
            quantity: si.quantity,
            unit_price: si.unitPrice, // Precio histórico al momento de la venta (prorrateado si viene de una promo)
          })),
        },
      })

      if (saleError) throw saleError
      const saleData = { id: rpcData?.sale_id as string }

      setLastSale({ items: receiptItems(cart), total, method, saleId: saleData.id, saleNumber, note: consumptionNote })
      setShowPayment(false)
      setShowReceipt(true)
      setCart([])
      setShowMobileCart(false)

      loadProducts(kioskoId)
    } catch (error) {
      console.error("[v0] Error saving sale:", error)

      const message = (error as any)?.message ? String((error as any).message) : ""

      if (message.toLowerCase().includes("caja abierta")) {
        // La caja se cerro (otra pestana/usuario) mientras se armaba la venta.
        setOpenRegisterId(null)
        setShowPayment(false)
        setShowOpenCash(true)
        toast.error("La caja está cerrada", "Abrí la caja para registrar la venta")
        return
      }

      const looksOffline =
        typeof window !== "undefined" &&
        (!window.navigator.onLine ||
          message.toLowerCase().includes("failed to fetch") ||
          message.toLowerCase().includes("network"))

      if (looksOffline) {
        const saleNumber = `V-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
        enqueueSale({
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          createdAt: Date.now(),
          kioskoId,
          employeeId: saleSellerId,
          saleNumber,
          totalAmount: total,
          paymentMethod: method,
          cashRegisterId: openRegisterId,
          items: saleLines(cart).map((si) => ({
            productId: si.productId,
            quantity: si.quantity,
            unitPrice: si.unitPrice,
          })),
          ...(isConsumption ? { saleType: EMPLOYEE_CONSUMPTION, consumerEmployeeId: consumptionEmployeeId } : {}),
        })

        setProducts((prev) => applyCartToProducts(prev, cart))
        toast.warning("Venta guardada offline", "Se sincronizará al reconectar")

        setLastSale({ items: receiptItems(cart), total, method, offline: true, saleNumber, note: consumptionNote })
        setShowPayment(false)
        setShowReceipt(true)
        setCart([])
        setShowMobileCart(false)
        return
      }

      toast.error("Error al procesar la venta", message || "Intentá nuevamente en unos segundos")
    }
  }

  if (isLoading) {
    return (
      <div className="h-[calc(100vh-120px)] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!permsLoading && !permissions.can_sell) {
    return (
      <div className="h-[calc(100vh-120px)] flex items-center justify-center p-4">
        <div className="max-w-md w-full">
          <AccessDenied
            title="No tenés permiso para vender"
            message="Pedile a tu dueño de kiosco que te habilite 'Realizar ventas' desde Empleados."
          />
        </div>
      </div>
    )
  }

  const cartItemCount = cart.reduce((acc, item) => acc + item.quantity, 0)

  return (
    <>
      <div className="lg:h-[calc(100vh-120px)] flex flex-col lg:flex-row gap-4 lg:gap-6">
        {/* Left side - Products */}
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
          {/* Scanner status - hidden on mobile (we use camera scanner instead) */}
          <div className="hidden lg:flex items-center gap-3 mb-4 p-3 rounded-lg bg-card/50 border border-cyan-500/10">
            <div className="flex items-center gap-2">
              {isListening ? (
                <Wifi className="w-4 h-4 text-green-400" />
              ) : (
                <WifiOff className="w-4 h-4 text-muted-foreground" />
              )}
              <span className={`text-sm ${isListening ? "text-green-400" : "text-muted-foreground"}`}>
                {isListening ? "Scanner activo" : "Scanner inactivo"}
              </span>
            </div>

            {lastScan && (
              <span className="text-xs text-muted-foreground ml-auto">
                Último: {lastScan.barcode} ({lastScan.timestamp.toLocaleTimeString()})
              </span>
            )}

            {isBluetoothSupported && (
              <Button
                size="sm"
                variant="outline"
                onClick={bluetoothDevice ? disconnectBluetoothScanner : connectBluetoothScanner}
                disabled={isConnecting}
                className={`ml-2 h-7 text-xs ${
                  bluetoothDevice ? "border-green-500/30 text-green-400" : "border-cyan-500/30 text-cyan-400"
                } bg-transparent`}
              >
                {isConnecting ? (
                  <Loader2 className="w-3 h-3 animate-spin mr-1" />
                ) : (
                  <Bluetooth className="w-3 h-3 mr-1" />
                )}
                {bluetoothDevice ? "Desconectar" : "Bluetooth"}
              </Button>
            )}
          </div>

          {/* Search and filters */}
          <div className="flex items-center gap-2 lg:gap-4 mb-4 lg:mb-6">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                ref={searchInputRef}
                type="text"
                placeholder="Buscar productos o escanear..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="pl-10 bg-card border-cyan-500/10 text-foreground placeholder:text-muted-foreground h-11 lg:h-10 text-base lg:text-sm"
              />
            </div>
            {/* Escanear con camara - solo mobile/tablet, donde no hay lector USB/BT */}
            <Button
              type="button"
              onClick={() => setShowCameraScanner(true)}
              className="h-11 shrink-0 gap-2 bg-cyan-500 text-black hover:bg-cyan-400 lg:hidden"
            >
              <Camera className="w-4 h-4" />
              <span className="hidden sm:inline">Escanear</span>
            </Button>
            {/* Desktop only buttons */}
            <Button
              variant="outline"
              onClick={() => (isListening ? stopListening() : startListening())}
              className={cn(
                "gap-2 bg-transparent hidden lg:flex",
                isListening
                  ? "border-green-500/30 text-green-400 hover:bg-green-500/10"
                  : "border-cyan-500/20 text-muted-foreground hover:text-foreground",
              )}
            >
              <Barcode className="w-4 h-4" />
              {isListening ? "Escuchando..." : "Escanear"}
            </Button>
            <Link href="/dashboard/ventas/historial">
              <Button
                variant="outline"
                className="border-cyan-500/20 text-muted-foreground hover:text-foreground bg-transparent gap-2 h-11 lg:h-10"
              >
                <History className="w-4 h-4" />
                <span className="hidden sm:inline">Historial</span>
              </Button>
            </Link>
            <Button
              variant="outline"
              onClick={() => setShowSurchargeModal(true)}
              className={cn(
                "gap-2 bg-transparent h-11 lg:h-10",
                surchargeActive
                  ? "border-violet-500/40 text-violet-300 hover:bg-violet-500/10"
                  : surchargeConfig?.enabled
                    ? "border-amber-500/30 text-amber-300 hover:bg-amber-500/10"
                    : "border-cyan-500/20 text-muted-foreground hover:text-foreground",
              )}
              title={
                surchargeActive
                  ? "Recargo activo ahora. Tocá para modificarlo o desactivarlo."
                  : surchargeConfig?.enabled
                    ? "Recargo programado, todavía no llegó la hora. Tocá para modificarlo o desactivarlo."
                    : "Configurar un recargo automático por horario"
              }
            >
              <Moon className="w-4 h-4" />
              <span className="hidden sm:inline">
                {surchargeActive
                  ? `Recargo activo +${surchargeConfig?.percentage}%`
                  : surchargeConfig?.enabled
                    ? `Recargo programado (${surchargeConfig.start_time}-${surchargeConfig.end_time})`
                    : "Recargo"}
              </span>
            </Button>
          </div>

          {surchargeActive && surchargeConfig && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-violet-500/30 bg-violet-500/10 px-4 py-2.5 text-sm text-violet-300">
              <Moon className="h-4 w-4 shrink-0" />
              Recargo nocturno activo: +{surchargeConfig.percentage}%{" "}
              {surchargeConfig.excluded_product_ids?.length
                ? `sobre todos los productos salvo ${surchargeConfig.excluded_product_ids.length} excluido${surchargeConfig.excluded_product_ids.length === 1 ? "" : "s"}`
                : "sobre todos los productos"}{" "}
              (hasta las {surchargeConfig.end_time}).
            </div>
          )}

          {/* Categorias: se acomodan en varias filas, sin scroll lateral */}
          <div className="flex flex-wrap gap-2 mb-4 lg:mb-6">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={cn(
                  "px-4 py-2.5 lg:py-2 rounded-xl text-sm font-medium transition-colors touch-target max-w-full truncate",
                  selectedCategory === cat
                    ? "bg-cyan-500/20 text-cyan-400 border border-cyan-500/30"
                    : "bg-card text-muted-foreground border border-cyan-500/10 hover:text-foreground active:bg-accent",
                )}
              >
                {cat === "all" ? "Todos" : cat}
              </button>
            ))}
          </div>

          {/* Products grid - scrollable on mobile */}
          <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-visible">
            <ProductGrid
              products={visibleProducts as any[]}
              onAddToCart={addToCart}
              onPickVariant={(g) => setPickingGroup(siblingsOf(g, displayProducts))}
            />
            {hasMoreProducts && (
              <div className="flex justify-center py-6">
                <Button
                  variant="outline"
                  onClick={() => setVisibleCount((prev) => prev + PRODUCTS_PAGE_SIZE)}
                  className="border-cyan-500/20 text-muted-foreground hover:text-foreground bg-transparent"
                >
                  Mostrar más ({gridEntries.length - visibleProducts.length} restantes)
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Right side - Cart (desktop only, hidden on mobile) */}
        <div className="hidden lg:block shrink-0">
          <Cart
            sellerControl={sellerControl}
            items={cart}
            subtotal={subtotal}
            tax={tax}
            total={total}
            onUpdateQuantity={updateQuantity}
            onRemove={removeFromCart}
            onClear={clearCart}
            onCheckout={requestCheckout}
          />
        </div>
      </div>

      {cart.length > 0 && (
        <button
          onClick={() => setShowMobileCart(true)}
          className="fixed bottom-24 right-4 z-40 lg:hidden flex items-center gap-2 px-4 py-3 rounded-full shadow-lg fab haptic-tap"
          style={{
            backgroundColor: config.primary,
            boxShadow: `0 4px 20px ${config.primary}50`,
          }}
        >
          <ShoppingCart className="w-5 h-5 text-black" />
          <span className="text-black font-bold">{cartItemCount}</span>
          <span className="text-black font-semibold">
            ${total.toLocaleString("es-AR", { minimumFractionDigits: 2 })}
          </span>
        </button>
      )}

      {showMobileCart && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          {/* Backdrop */}
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowMobileCart(false)} />

          {/* Cart Sheet */}
          <div className="absolute bottom-0 left-0 right-0 bg-card rounded-t-3xl max-h-[85vh] flex flex-col slide-up safe-area-bottom">
            {/* Handle */}
            <div className="flex justify-center py-3">
              <div className="w-10 h-1 bg-gray-600 rounded-full" />
            </div>

            {/* Header */}
            <div
              className="flex items-center justify-between px-4 pb-3 border-b"
              style={{ borderColor: config.border }}
            >
              <h2 className="text-lg font-semibold text-foreground">Carrito ({cartItemCount})</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowMobileCart(false)}>
                <X className="w-5 h-5" />
              </Button>
            </div>

            {/* Cart Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 momentum-scroll">
              {cart.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-3 p-3 rounded-xl bg-[#030712] border"
                  style={{ borderColor: config.border }}
                >
                  <div className="flex-1 min-w-0">
                    <p className="break-words font-medium leading-snug text-foreground">{item.name}</p>
                    <p className="text-sm" style={{ color: config.primary }}>
                      ${item.price.toLocaleString("es-AR")} c/u
                    </p>
                  </div>

                  {/* Quantity controls */}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => updateQuantity(item.id, item.quantity - 1)}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-foreground bg-accent active:bg-accent"
                    >
                      -
                    </button>
                    <span className="w-8 text-center text-foreground font-medium">{item.quantity}</span>
                    <button
                      onClick={() => updateQuantity(item.id, item.quantity + 1)}
                      disabled={item.quantity >= item.stock}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-foreground bg-accent active:bg-accent disabled:opacity-50"
                    >
                      +
                    </button>
                  </div>

                  <p className="text-foreground font-semibold w-20 text-right">
                    ${(item.price * item.quantity).toLocaleString("es-AR")}
                  </p>
                </div>
              ))}
            </div>

            {/* Footer with totals and checkout */}
            <div className="p-4 border-t space-y-3" style={{ borderColor: config.border }}>
              {sellerControl}
              <div className="space-y-2">
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>Subtotal</span>
                  <span>${subtotal.toLocaleString("es-AR", { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>IVA (21%)</span>
                  <span>${tax.toLocaleString("es-AR", { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between text-lg font-bold text-foreground">
                  <span>Total</span>
                  <span style={{ color: config.primary }}>
                    ${total.toLocaleString("es-AR", { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div className="flex gap-3">
                <Button
                  variant="outline"
                  onClick={clearCart}
                  className="flex-1 h-12 border-red-500/30 text-red-400 hover:bg-red-500/10 bg-transparent"
                >
                  Vaciar
                </Button>
                <Button
                  onClick={requestCheckout}
                  className="flex-1 h-12 text-black font-semibold"
                  style={{ backgroundColor: config.primary }}
                >
                  Cobrar
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sin caja abierta no se cobra */}
      {showOpenCash && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-card border border-cyan-500/20 rounded-2xl w-full max-w-md p-6 space-y-4">
            <h2 className="text-xl font-bold text-foreground">Abrí la caja para empezar a vender</h2>
            <p className="text-sm text-muted-foreground">
              Ingresá con cuánto efectivo arrancás el turno. Después seguís con el cobro.
            </p>
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Saldo inicial</label>
              <Input
                type="number"
                min="0"
                autoFocus
                value={openCashBalance}
                onChange={(e) => setOpenCashBalance(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleOpenCashAndContinue()
                }}
                placeholder="$0"
                className="bg-[#0d1424] border-cyan-500/20 text-foreground text-xl text-center py-6"
              />
            </div>
            <div className="flex gap-3 justify-end">
              <Button
                variant="outline"
                onClick={() => setShowOpenCash(false)}
                disabled={openingCash}
                className="border-cyan-500/20 text-muted-foreground bg-transparent"
              >
                Cancelar
              </Button>
              <Button
                onClick={handleOpenCashAndContinue}
                disabled={openingCash}
                className="bg-cyan-500 hover:bg-cyan-400 text-black font-semibold"
              >
                {openingCash ? "Abriendo..." : "Abrir caja y continuar"}
              </Button>
            </div>
          </div>
        </div>
      )}

      <CameraScanner
        isOpen={showCameraScanner}
        onClose={() => setShowCameraScanner(false)}
        onScan={(code: string) => {
          setShowCameraScanner(false)
          handleBarcodeScanned(code)
        }}
      />

      <LinkBarcodeModal
        code={linkCode}
        kioskoId={kioskoId}
        products={displayProducts.filter((p) => !p.isPromotion)}
        onClose={() => setLinkCode(null)}
        onCreateNew={(code) => router.push(`/dashboard/productos?new_barcode=${encodeURIComponent(code)}`)}
        onLinked={(variant, code) => {
          setProducts((prev) => prev.map((p) => (p.id === variant.id ? { ...p, barcode: code } : p)))
          setLinkCode(null)
          addToCart(variant)
          toast.success("Código asociado", `${variant.name} se agregó a la venta`)
        }}
      />

      <VariantPickerModal
        group={pickingGroup}
        onClose={() => setPickingGroup(null)}
        onSelect={(variant) => {
          addToCart(variant)
          setPickingGroup(null)
        }}
      />

      {/* Payment Modal */}
      <ChoiceModal
        open={!!choicePromo}
        promoName={choicePromo?.promoName || ""}
        quantity={choicePromo?.choice?.quantity || 1}
        options={getChoiceOptions()}
        onSelect={handleChoiceSelected}
        onClose={() => setChoicePromo(null)}
      />

      <SurchargeModal
        open={showSurchargeModal}
        onClose={() => setShowSurchargeModal(false)}
        kioskoId={kioskoId}
        config={surchargeConfig}
        onSaved={setSurchargeConfig}
        products={[...products, ...promotions.map((pr) => ({ id: pr.id, name: `${pr.name} (promo)`, category: "Promociones" }))]}
      />

      <PaymentModal
        open={showPayment}
        onClose={() => setShowPayment(false)}
        total={total}
        onPayment={handlePayment}
        kioskoId={kioskoId}
        cartItems={cart}
        employeeName={employeeName}
      />

      {/* Receipt Modal */}
      {lastSale && (
        <ReceiptModal
          open={showReceipt}
          onClose={() => setShowReceipt(false)}
          items={lastSale.items}
          total={lastSale.total}
          method={lastSale.method}
          note={lastSale.note}
          storeName={kioskoName}
          storeAddress={kioskoAddress}
        />
      )}
    </>
  )
}
