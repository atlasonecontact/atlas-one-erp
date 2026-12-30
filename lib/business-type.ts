// Rubro del negocio. "kiosco" es el comportamiento de siempre; "indumentaria"
// suma talle, color, modelo y género a los productos (tiendas de ropa,
// deportes, calzado). Todo lo demás (ventas, caja, stock) funciona igual,
// porque cada talle+color es su propio producto.

export type BusinessType = "kiosco" | "indumentaria"

export const BUSINESS_TYPES: { value: BusinessType; label: string; description: string }[] = [
  {
    value: "kiosco",
    label: "Kiosco / almacén / súper",
    description: "Kioscos, almacenes, autoservicios, chinos, bazares.",
  },
  {
    value: "indumentaria",
    label: "Tienda de ropa / calzado",
    description: "Agrega talle, color, modelo y género a cada producto.",
  },
]

export const APPAREL_CATEGORIES = [
  "Calzado",
  "Remeras",
  "Musculosas y tops",
  "Calzas",
  "Shorts y bermudas",
  "Pantalones",
  "Buzos y camperas",
  "Mallas",
  "Medias",
  "Accesorios",
  "Equipamiento",
  "Indumentaria",
  "Entrenamiento",
  "Fitness",
  "Natación",
] as const

export const GENDERS = ["Mujer", "Hombre", "Niños", "Unisex"] as const

export const SIZE_PRESETS: { label: string; sizes: string[] }[] = [
  { label: "Ropa (letras)", sizes: ["XS", "S", "M", "L", "XL", "XXL"] },
  { label: "Calzado adulto", sizes: ["35", "36", "37", "38", "39", "40", "41", "42", "43", "44"] },
  { label: "Niños", sizes: ["4", "6", "8", "10", "12", "14", "16"] },
  { label: "Talle único", sizes: ["Único"] },
]

export function normalizeBusinessType(value: unknown): BusinessType {
  return value === "indumentaria" ? "indumentaria" : "kiosco"
}

// Lee el rubro del local. Si la columna todavía no existe (script 244 sin
// correr) o falla la consulta, devuelve "kiosco": nunca rompe la pantalla.
export async function fetchBusinessType(supabase: any, kioskoId: string | null | undefined): Promise<BusinessType> {
  if (!kioskoId) return "kiosco"
  try {
    const { data, error } = await supabase.from("kioscos").select("*").eq("id", kioskoId).maybeSingle()
    if (error || !data) return "kiosco"
    return normalizeBusinessType(data.business_type)
  } catch {
    return "kiosco"
  }
}

// "Negro · T. M" para mostrar debajo o al lado del nombre. Vacío si el
// producto no tiene talle ni color (productos de kiosco).
export function variantLabel(p: { color?: string | null; size?: string | null }): string {
  const parts: string[] = []
  if (p.color) parts.push(String(p.color))
  if (p.size) parts.push(`T. ${p.size}`)
  return parts.join(" · ")
}

// Arma un SKU por variante a partir del código del artículo: "0027035-NEGRO-M".
export function variantSku(base: string, color?: string, size?: string): string {
  const clean = (s?: string) =>
    (s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9.]+/g, "")
  return [base.trim(), clean(color), clean(size)].filter(Boolean).join("-")
}

// Ordena talles como se leen en un local: XS, S, M, L… y después los números.
const LETTER_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "XXXXL"]
export function sortSizes(sizes: string[]): string[] {
  const rank = (sz: string): [number, number, string] => {
    const up = sz.trim().toUpperCase()
    const li = LETTER_ORDER.indexOf(up)
    if (li >= 0) return [0, li, up]
    const n = Number(up.replace(",", "."))
    if (!Number.isNaN(n)) return [1, n, up]
    return [2, 0, up]
  }
  return [...sizes].sort((a, b) => {
    const ra = rank(a)
    const rb = rank(b)
    return ra[0] - rb[0] || ra[1] - rb[1] || ra[2].localeCompare(rb[2])
  })
}
