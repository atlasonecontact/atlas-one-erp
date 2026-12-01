"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
  ArrowLeft,
  Copy,
  Download,
  FileSpreadsheet,
  Info,
  Loader2,
  Lock,
  Save,
  Star,
  Store,
  Trash2,
  Truck,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/checkbox"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { AccessDenied } from "@/components/ui/access-denied"
import { ModuleIntro } from "@/components/ui/module-intro"
import { useToast } from "@/components/ui/toast-provider"
import { createClient } from "@/lib/supabase/client"
import { useEmployeePermissions } from "@/lib/hooks/use-employee-permissions"
import { PricingRulesEditor } from "@/components/catalog-export/pricing-rules-editor"
import { ExportPreview } from "@/components/catalog-export/export-preview"
import { ExportHistory } from "@/components/catalog-export/export-history"
import { downloadFromResponse } from "@/components/catalog-export/download"
import { buildExport, loadCatalog } from "@/lib/catalog-export/products"
import { configToProfileFields, profileToConfig, type ExportProfileRow } from "@/lib/catalog-export/config"
import { ROUNDING_LABELS } from "@/lib/catalog-export/pricing"
import { COLUMN_LABELS, getTemplate, INTERNAL_ONLY_COLUMNS, PLATFORM_IDS, revealsPricing, TEMPLATES } from "@/lib/catalog-export/templates"
import {
  DEFAULT_FILTERS,
  EMPTY_RULES,
  type ColumnKey,
  type ExportFilters,
  type ExportMode,
  type ExportProduct,
  type FileFormat,
  type PlatformId,
  type PricingRules,
  type RoundingConfig,
} from "@/lib/catalog-export/types"

const card = "rounded-xl border border-primary/10 bg-card p-4"

function Step({ n, title, children, hint }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">{n}</span>
        <div>
          <h2 className="text-lg font-semibold text-foreground leading-7">{title}</h2>
          {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  )
}

function ChipFilter({
  label,
  options,
  selected,
  onChange,
}: {
  label: string
  options: string[]
  selected: string[]
  onChange: (next: string[]) => void
}) {
  const [q, setQ] = useState("")
  if (options.length === 0) return null
  const shown = options.filter((o) => o.toLocaleLowerCase("es-AR").includes(q.toLocaleLowerCase("es-AR"))).slice(0, 40)
  const toggle = (o: string) => onChange(selected.includes(o) ? selected.filter((s) => s !== o) : [...selected, o])
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-foreground">
          {label} <span className="text-xs text-muted-foreground">({selected.length ? `${selected.length} elegidas` : "todas"})</span>
        </p>
        {selected.length > 0 && (
          <button type="button" className="text-xs text-primary" onClick={() => onChange([])}>
            Limpiar
          </button>
        )}
      </div>
      {options.length > 12 && <Input placeholder={`Buscar ${label.toLowerCase()}`} value={q} onChange={(e) => setQ(e.target.value)} className="h-8" />}
      <div className="flex flex-wrap gap-1.5 max-h-32 overflow-auto">
        {shown.map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => toggle(o)}
            className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
              selected.includes(o) ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:bg-accent"
            }`}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  )
}

const uniqSorted = (values: (string | null)[]) =>
  Array.from(new Set(values.filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b, "es"))

export default function ExportarCatalogoPage() {
  const toast = useToast()
  const { permissions, loading: permsLoading, kioskoId } = useEmployeePermissions()
  const canExport = permissions.can_export_catalog
  const canManagePricing = permissions.can_manage_export_pricing

  const [catalog, setCatalog] = useState<ExportProduct[]>([])
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogError, setCatalogError] = useState<string | null>(null)

  const [profiles, setProfiles] = useState<ExportProfileRow[]>([])
  const [profilesError, setProfilesError] = useState<string | null>(null)
  const [profileId, setProfileId] = useState<string | null>(null)
  const [profileName, setProfileName] = useState("")
  const [savingProfile, setSavingProfile] = useState(false)

  const [mode, setMode] = useState<ExportMode | null>(null)
  const [platform, setPlatform] = useState<PlatformId | null>(null)
  const [rules, setRules] = useState<PricingRules>(EMPTY_RULES)
  const [rounding, setRounding] = useState<RoundingConfig>({ method: "none" })
  const [filters, setFilters] = useState<ExportFilters>(DEFAULT_FILTERS)
  const [format, setFormat] = useState<FileFormat>("xlsx")
  const [columns, setColumns] = useState<ColumnKey[]>([])
  const [columnHeaders, setColumnHeaders] = useState<Partial<Record<ColumnKey, string>>>({})
  const [exporting, setExporting] = useState(false)
  const [tab, setTab] = useState("exportar")
  const [historyKey, setHistoryKey] = useState(0)

  // ---- carga ----------------------------------------------------------------
  useEffect(() => {
    if (!kioskoId || !canExport) return
    let cancelled = false
    setCatalogLoading(true)
    loadCatalog(createClient(), kioskoId)
      .then((rows) => !cancelled && setCatalog(rows))
      .catch((e) => !cancelled && setCatalogError(e instanceof Error ? e.message : "Error al leer el catálogo"))
      .finally(() => !cancelled && setCatalogLoading(false))
    return () => {
      cancelled = true
    }
  }, [kioskoId, canExport])

  const loadProfiles = useCallback(async () => {
    if (!kioskoId) return
    const { data, error } = await createClient()
      .from("catalog_export_profiles")
      .select("*")
      .eq("kiosko_id", kioskoId)
      .order("updated_at", { ascending: false })
    setProfilesError(error ? error.message : null)
    setProfiles((data as ExportProfileRow[]) ?? [])
    return (data as ExportProfileRow[]) ?? []
  }, [kioskoId])

  useEffect(() => {
    if (canExport) loadProfiles()
  }, [loadProfiles, canExport])

  // ---- configuracion --------------------------------------------------------
  const template = useMemo(() => (mode ? getTemplate(mode, platform) : null), [mode, platform])

  const applyProfile = (p: ExportProfileRow | null, forPlatform: PlatformId | null) => {
    if (p) {
      const cfg = profileToConfig(p)
      setProfileId(p.id)
      setProfileName(p.name)
      setRules(cfg.rules)
      setRounding(cfg.rounding)
      setFilters({ ...cfg.filters, excludedProductIds: [] })
      setFormat(cfg.format)
      setColumns(cfg.columns.length ? cfg.columns : getTemplate("platform", p.platform).defaultColumns)
      setColumnHeaders(cfg.columnHeaders)
    } else {
      setProfileId(null)
      setProfileName(forPlatform ? `Configuración ${TEMPLATES[forPlatform].name}` : "")
      setRules(EMPTY_RULES)
      setRounding({ method: "none" })
      setFilters(DEFAULT_FILTERS)
      setFormat("xlsx")
      setColumns(getTemplate(forPlatform ? "platform" : "own", forPlatform).defaultColumns)
      setColumnHeaders({})
    }
  }

  const chooseMode = (m: ExportMode) => {
    setMode(m)
    if (m === "own") {
      setPlatform(null)
      applyProfile(null, null)
    } else {
      setPlatform(null)
    }
  }

  const choosePlatform = (id: PlatformId) => {
    setPlatform(id)
    const forPlatform = profiles.filter((p) => p.platform === id)
    applyProfile(forPlatform.find((p) => p.is_active) ?? forPlatform[0] ?? null, id)
  }

  const platformProfiles = profiles.filter((p) => p.platform === platform)

  // ---- vista previa (mismo calculo que el servidor) ------------------------
  const input = useMemo(
    () =>
      mode
        ? { mode, platform: mode === "own" ? null : platform, rules, rounding, filters, columns, columnHeaders }
        : null,
    [mode, platform, rules, rounding, filters, columns, columnHeaders],
  )
  const real = useMemo(() => (input && (mode === "own" || platform) ? buildExport(catalog, input) : null), [catalog, input, mode, platform])
  const tableBuild = useMemo(
    () => (input && real ? buildExport(catalog, { ...input, filters: { ...input.filters, excludedProductIds: [] } }) : null),
    [catalog, input, real],
  )

  const categories = useMemo(() => uniqSorted(catalog.map((p) => p.category)), [catalog])
  const brands = useMemo(() => uniqSorted(catalog.map((p) => p.brand)), [catalog])
  const suppliers = useMemo(() => uniqSorted(catalog.map((p) => p.supplier)), [catalog])

  const toggleExclude = (id: string) =>
    setFilters((f) => ({
      ...f,
      excludedProductIds: f.excludedProductIds.includes(id) ? f.excludedProductIds.filter((x) => x !== id) : [...f.excludedProductIds, id],
    }))

  // ---- configuraciones guardadas -------------------------------------------
  const currentFields = () => configToProfileFields({ rules, rounding, filters, format, columns, columnHeaders })

  const saveProfile = async (asNew: boolean) => {
    if (!kioskoId || !platform) return
    const name = profileName.trim()
    if (!name) {
      toast.error("Poné un nombre para la configuración")
      return
    }
    setSavingProfile(true)
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    const fields = { ...currentFields(), name, updated_at: new Date().toISOString(), updated_by: user?.id ?? null }
    const res =
      !asNew && profileId
        ? await supabase.from("catalog_export_profiles").update(fields).eq("id", profileId).select().single()
        : await supabase
            .from("catalog_export_profiles")
            .insert({ ...fields, kiosko_id: kioskoId, platform, is_active: platformProfiles.length === 0, created_by: user?.id ?? null })
            .select()
            .single()
    setSavingProfile(false)
    if (res.error) {
      toast.error(
        "No se pudo guardar",
        res.error.code === "23505" ? "Ya existe una configuración con ese nombre." : res.error.message,
      )
      return
    }
    setProfileId(res.data.id)
    await loadProfiles()
    toast.success(asNew || !profileId ? "Configuración guardada" : "Cambios guardados")
  }

  const duplicateProfile = async () => {
    const original = profiles.find((p) => p.id === profileId)
    if (!original || !kioskoId) return
    setProfileName(`${original.name} (copia)`.slice(0, 80))
    setProfileId(null)
    toast.info("Copia lista", "Ajustá el nombre y tocá Guardar para crearla.")
  }

  const deleteProfile = async () => {
    const original = profiles.find((p) => p.id === profileId)
    if (!original || !window.confirm(`¿Eliminar la configuración "${original.name}"? El historial de exportaciones se conserva.`)) return
    const { error } = await createClient().from("catalog_export_profiles").delete().eq("id", original.id)
    if (error) {
      toast.error("No se pudo eliminar", error.message)
      return
    }
    const rest = (await loadProfiles()) ?? []
    applyProfile(rest.find((p) => p.platform === platform) ?? null, platform)
    toast.success("Configuración eliminada")
  }

  const activateProfile = async () => {
    if (!profileId || !platform || !kioskoId) return
    const supabase = createClient()
    const off = await supabase
      .from("catalog_export_profiles")
      .update({ is_active: false })
      .eq("kiosko_id", kioskoId)
      .eq("platform", platform)
      .neq("id", profileId)
    const on = await supabase.from("catalog_export_profiles").update({ is_active: true }).eq("id", profileId)
    if (off.error || on.error) {
      toast.error("No se pudo activar", (off.error ?? on.error)!.message)
      return
    }
    await loadProfiles()
    toast.success("Es la configuración principal de esta plataforma")
  }

  // ---- exportar --------------------------------------------------------------
  const doExport = async () => {
    if (!mode || !real) return
    if (mode === "platform" && !canManagePricing && !profileId) {
      toast.error("Elegí una configuración guardada", "No tenés permiso para definir porcentajes.")
      return
    }
    setExporting(true)
    try {
      const res = await fetch("/api/catalog-export/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          platform: mode === "own" ? null : platform,
          profileId: mode === "own" ? null : profileId,
          rules,
          rounding: { method: rounding.method, value: rounding.value ?? null },
          filters,
          format,
          columns,
          columnHeaders,
        }),
      })
      const fileName = await downloadFromResponse(res, `catalogo.${format}`)
      const count = res.headers.get("X-Export-Products")
      toast.success("Catálogo exportado", `${fileName}${count ? ` · ${count} productos` : ""}`)
      if (res.headers.get("X-Export-History-Saved") === "0") {
        toast.warning("El archivo se generó pero no quedó en el historial", "Revisá que esté corrido el script 242.")
      }
      setHistoryKey((k) => k + 1)
    } catch (e) {
      toast.error("No se pudo exportar", e instanceof Error ? e.message : undefined)
    } finally {
      setExporting(false)
    }
  }

  // ---- render ----------------------------------------------------------------
  if (permsLoading) return <div className="py-12 text-center text-muted-foreground">Cargando…</div>
  if (!canExport) {
    return (
      <AccessDenied
        title="No tenés permiso para exportar el catálogo"
        message="Pedile al dueño que te habilite 'Exportar catálogo' desde Empleados."
      />
    )
  }

  const pricingReadOnly = !canManagePricing
  const tableRows = tableBuild?.priced ?? []
  const missingTables = profilesError && /does not exist|relation|schema cache/i.test(profilesError)

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <Link href="/dashboard/productos" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="w-3 h-3" /> Catálogo
          </Link>
          <h1 className="text-2xl font-bold text-foreground">Exportar catálogo</h1>
          <p className="text-muted-foreground text-sm">Listas de productos para vos o para cada plataforma, sin tocar tus precios.</p>
        </div>
      </div>

      <ModuleIntro id="catalogo-exportar">
        Generá un Excel o CSV de tu catálogo. Para Rappi, PedidosYa y otras plataformas podés subir los precios con
        porcentajes (general, por categoría, subcategoría o producto) y redondearlos. Los precios de Atlas One no cambian:
        el aumento solo va al archivo, y el archivo no dice en ningún lado cuánto aumentaste.
      </ModuleIntro>

      {missingTables && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-foreground">
          Falta correr <code>scripts/242_catalog_export.sql</code> en Supabase: sin eso no se pueden guardar configuraciones ni historial.
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="exportar">Exportar</TabsTrigger>
          <TabsTrigger value="historial">Historial de exportaciones</TabsTrigger>
        </TabsList>

        <TabsContent value="exportar" className="space-y-8 pt-4">
          {/* PASO 1 */}
          <Step n={1} title="¿Para qué es la lista?">
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  {
                    id: "own" as const,
                    icon: FileSpreadsheet,
                    title: "Uso propio",
                    text: "Exportá tu catálogo para usarlo en Excel, hacer análisis, compartir listas de precios o tener un respaldo de tu inventario.",
                  },
                  {
                    id: "platform" as const,
                    icon: Truck,
                    title: "Plataformas y delivery",
                    text: "Prepará una lista de precios para vender en Rappi, PedidosYa y otros canales digitales, con precios propios para cada plataforma.",
                  },
                ]
              ).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => chooseMode(o.id)}
                  className={`text-left ${card} transition-colors hover:bg-muted/50 ${mode === o.id ? "ring-2 ring-primary" : ""}`}
                >
                  <o.icon className="w-6 h-6 text-primary mb-2" />
                  <p className="font-semibold text-foreground">{o.title}</p>
                  <p className="text-sm text-muted-foreground">{o.text}</p>
                </button>
              ))}
            </div>
          </Step>

          {/* PASO 2 */}
          {mode === "platform" && (
            <Step n={2} title="Elegí la plataforma" hint="Cada plataforma tiene sus propias configuraciones de precios.">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {PLATFORM_IDS.map((id) => {
                  const count = profiles.filter((p) => p.platform === id).length
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => choosePlatform(id)}
                      className={`rounded-xl border p-3 text-left transition-colors hover:bg-muted/50 ${
                        platform === id ? "border-primary bg-primary/10" : "border-primary/10 bg-card"
                      }`}
                    >
                      <Store className="w-5 h-5 text-primary mb-1" />
                      <p className="text-sm font-medium text-foreground">{TEMPLATES[id].name}</p>
                      <p className="text-xs text-muted-foreground">{count ? `${count} config.` : "Sin configurar"}</p>
                    </button>
                  )
                })}
              </div>

              {platform && template && (
                <>
                  <p className="flex items-start gap-2 text-xs text-muted-foreground">
                    <Info className="w-4 h-4 shrink-0" /> {template.note}
                  </p>

                  <div className={`${card} space-y-3`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        className="h-9 rounded-md border border-input bg-background px-2 text-sm flex-1 min-w-[180px]"
                        value={profileId ?? ""}
                        onChange={(e) => applyProfile(platformProfiles.find((p) => p.id === e.target.value) ?? null, platform)}
                        aria-label="Configuración guardada"
                      >
                        <option value="">{canManagePricing ? "Nueva configuración" : "Elegí una configuración…"}</option>
                        {platformProfiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.is_active ? "★ " : ""}
                            {p.name}
                          </option>
                        ))}
                      </select>
                      {canManagePricing && (
                        <Input
                          className="flex-1 min-w-[180px]"
                          placeholder="Nombre de la configuración"
                          value={profileName}
                          maxLength={80}
                          onChange={(e) => setProfileName(e.target.value)}
                        />
                      )}
                    </div>
                    {canManagePricing && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => saveProfile(false)} disabled={savingProfile || !!missingTables}>
                          {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                          <span className="ml-1">{profileId ? "Guardar cambios" : "Guardar configuración"}</span>
                        </Button>
                        {profileId && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => saveProfile(true)} disabled={savingProfile}>
                              Guardar como nueva
                            </Button>
                            <Button size="sm" variant="outline" onClick={duplicateProfile}>
                              <Copy className="w-4 h-4 mr-1" /> Duplicar
                            </Button>
                            {!platformProfiles.find((p) => p.id === profileId)?.is_active && (
                              <Button size="sm" variant="outline" onClick={activateProfile}>
                                <Star className="w-4 h-4 mr-1" /> Usar como principal
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={deleteProfile} className="text-red-500">
                              <Trash2 className="w-4 h-4 mr-1" /> Eliminar
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                    {platformProfiles.length > 0 && (
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {platformProfiles.map((p) => {
                          const cfg = profileToConfig(p)
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => applyProfile(p, platform)}
                              className={`rounded-lg border p-2.5 text-left text-xs transition-colors hover:bg-muted/50 ${
                                p.id === profileId ? "border-primary" : "border-border"
                              }`}
                            >
                              <p className="text-sm font-medium text-foreground truncate">
                                {p.is_active && <Star className="inline w-3 h-3 mr-1 text-amber-500" />}
                                {p.name}
                              </p>
                              <p className="text-muted-foreground">
                                General: {cfg.rules.general ?? 0}% · {Object.keys(cfg.rules.categories).length} cat. ·{" "}
                                {Object.keys(cfg.rules.products).length} prod.
                              </p>
                              <p className="text-muted-foreground">
                                Redondeo: {ROUNDING_LABELS[cfg.rounding.method]}
                                {cfg.rounding.method === "custom" && cfg.rounding.value ? ` ($${cfg.rounding.value})` : ""}
                              </p>
                              <p className="text-muted-foreground">
                                Actualizada: {new Date(p.updated_at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}
                              </p>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}
            </Step>
          )}

          {/* PASO 3: precios */}
          {mode === "platform" && platform && (
            <Step
              n={3}
              title="Configurá los precios"
              hint="Prioridad: producto → subcategoría → categoría → general. Sin ninguna regla, queda el precio original."
            >
              {pricingReadOnly && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Lock className="w-4 h-4" /> Solo lectura: no tenés permiso para cambiar los porcentajes.
                </p>
              )}
              {catalogLoading ? (
                <div className="h-40 rounded-xl bg-muted/50 animate-pulse" />
              ) : (
                <PricingRulesEditor
                  rules={rules}
                  rounding={rounding}
                  catalog={catalog}
                  readOnly={pricingReadOnly}
                  onRulesChange={setRules}
                  onRoundingChange={setRounding}
                />
              )}
            </Step>
          )}

          {/* PASO: productos y columnas */}
          {mode && (mode === "own" || platform) && template && (
            <Step n={mode === "own" ? 2 : 4} title="Productos y columnas">
              <div className="grid gap-4 lg:grid-cols-2">
                <div className={`${card} space-y-4`}>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="inc-inactive" className="text-sm text-foreground">
                      Incluir productos inactivos
                    </label>
                    <Switch
                      id="inc-inactive"
                      checked={filters.includeInactive}
                      onCheckedChange={(v) => setFilters((f) => ({ ...f, includeInactive: v }))}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="inc-nostock" className="text-sm text-foreground">
                      Incluir productos sin stock
                    </label>
                    <Switch
                      id="inc-nostock"
                      checked={filters.includeOutOfStock}
                      onCheckedChange={(v) => setFilters((f) => ({ ...f, includeOutOfStock: v }))}
                    />
                  </div>
                  <ChipFilter label="Categorías" options={categories} selected={filters.categories} onChange={(v) => setFilters((f) => ({ ...f, categories: v }))} />
                  <ChipFilter label="Marcas" options={brands} selected={filters.brands} onChange={(v) => setFilters((f) => ({ ...f, brands: v }))} />
                  <ChipFilter label="Proveedores" options={suppliers} selected={filters.suppliers} onChange={(v) => setFilters((f) => ({ ...f, suppliers: v }))} />
                </div>

                <div className={`${card} space-y-2`}>
                  <p className="text-sm font-medium text-foreground">Columnas del archivo</p>
                  <p className="text-xs text-muted-foreground">
                    Podés renombrar cada encabezado para que coincida con la planilla de la plataforma.
                    {mode === "platform" && " El proveedor nunca se incluye en archivos para plataformas."}
                  </p>
                  <div className="space-y-1.5">
                    {template.columns
                      .filter((c) => mode === "own" || !INTERNAL_ONLY_COLUMNS.includes(c.key))
                      .map((c) => {
                        const checked = c.required || columns.includes(c.key)
                        const header = columnHeaders[c.key] ?? ""
                        const bad = header && revealsPricing(header)
                        return (
                          <div key={c.key} className="flex items-center gap-2">
                            <Checkbox
                              id={`col-${c.key}`}
                              checked={checked}
                              disabled={c.required}
                              onCheckedChange={(v) =>
                                setColumns((cols) => (v ? [...cols.filter((k) => k !== c.key), c.key] : cols.filter((k) => k !== c.key)))
                              }
                            />
                            <label htmlFor={`col-${c.key}`} className="w-32 shrink-0 text-sm text-foreground">
                              {COLUMN_LABELS[c.key]}
                              {c.required && <span className="text-xs text-muted-foreground"> *</span>}
                            </label>
                            <Input
                              className={`h-8 text-xs ${bad ? "border-red-500" : ""}`}
                              placeholder={c.header}
                              value={header}
                              disabled={!checked}
                              maxLength={60}
                              title={bad ? "Ese encabezado revelaría el ajuste de precio: se usará el sugerido" : undefined}
                              onChange={(e) => setColumnHeaders((h) => ({ ...h, [c.key]: e.target.value }))}
                            />
                          </div>
                        )
                      })}
                  </div>
                  <p className="text-xs text-muted-foreground">* Obligatoria para esta plantilla.</p>
                </div>
              </div>
            </Step>
          )}

          {/* PASO: vista previa y exportar */}
          {mode && (mode === "own" || platform) && real && (
            <Step n={mode === "own" ? 3 : 5} title="Revisá y exportá">
              {catalogError ? (
                <p className="text-sm text-red-500">No se pudo leer el catálogo: {catalogError}</p>
              ) : catalogLoading ? (
                <div className="h-64 rounded-xl bg-muted/50 animate-pulse" />
              ) : (
                <ExportPreview
                  mode={mode}
                  priced={tableRows}
                  validation={real.validation}
                  excludedIds={filters.excludedProductIds}
                  onToggleExclude={toggleExclude}
                />
              )}

              <div className={`${card} flex flex-col sm:flex-row sm:items-center gap-3 sticky bottom-2 z-10 shadow-lg`}>
                <div className="flex gap-2">
                  {(["xlsx", "csv"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFormat(f)}
                      className={`rounded-md border px-3 py-1.5 text-sm ${
                        format === f ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground"
                      }`}
                    >
                      {f === "xlsx" ? "Excel (.xlsx)" : "CSV (.csv)"}
                    </button>
                  ))}
                </div>
                <p className="text-sm text-muted-foreground sm:ml-auto">{real.validation.valid.length} productos</p>
                <Button onClick={doExport} disabled={exporting || catalogLoading || real.validation.valid.length === 0} className="font-semibold">
                  {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  <span className="ml-1">Exportar</span>
                </Button>
              </div>
            </Step>
          )}
        </TabsContent>

        <TabsContent value="historial" className="pt-4">
          {kioskoId && <ExportHistory kioskoId={kioskoId} refreshKey={historyKey} />}
        </TabsContent>
      </Tabs>
    </div>
  )
}
