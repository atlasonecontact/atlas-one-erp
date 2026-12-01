# Exportación inteligente de catálogo

Pantalla: **Productos → Exportar catálogo** (`/dashboard/productos/exportar`), también desde el botón
"Exportar productos" en Catálogo.

## Qué hace

- **Uso propio:** Excel/CSV del catálogo con los precios originales (incluye proveedor si se elige).
- **Plataformas y delivery:** lista para Rappi, PedidosYa, Mercado Libre, tienda online, otra o formato
  personalizado, con precios ajustados por porcentaje y redondeo.

Los precios de `products` **nunca se modifican**: el cálculo trabaja sobre una copia en memoria.

## Reglas de precio

Prioridad (la primera que exista gana):

1. Producto (`product_rules[product_id]`)
2. Subcategoría (`subcategory_rules["categoria::subcategoria"]`, en minúsculas)
3. Categoría (`category_rules["Bebidas"]`, sin distinguir mayúsculas)
4. General (`general_markup_percentage`)
5. Sin regla → precio original, sin redondear

Porcentajes válidos: 0 a 1000. Un 0% explícito en un producto es una regla (lo saca del aumento general).

Redondeo, después del aumento: sin redondeo (2 decimales), entero más cercano, hacia arriba a múltiplo de
$10 / $50 / $100, o hacia arriba a un múltiplo personalizado. Ej: $1.837 con múltiplo de $100 → $1.900.

## Qué NO va en el archivo para plataformas

- Ninguna columna de aumento, recargo, comisión, porcentaje, markup o margen. Si el usuario renombra un
  encabezado con esas palabras, se usa el encabezado sugerido.
- Ni comentarios, ni fórmulas (solo valores), ni hojas extra, ni propiedades del documento.
- La columna Proveedor (dato interno; solo disponible en Uso propio).

Esto está cubierto por tests en `lib/catalog-export/catalog-export.test.ts`.

## Plantillas

Rappi, PedidosYa y Mercado Libre **no publican un formato abierto** de importación (Rappi/PedidosYa
entregan su planilla desde el portal de partners; Mercado Libre tiene una por categoría). Las plantillas
de `lib/catalog-export/templates.ts` son **orientativas** y la pantalla lo aclara. Cada una define columnas
sugeridas, obligatorias y si pide código de barras; el usuario puede renombrar encabezados para que
coincidan con su planilla. Cuando haya una especificación oficial, se ajusta solo ese archivo.

## Validaciones

- Se excluyen: precio original ≤ 0, vacío o no numérico; precio final no numérico.
- Se advierte: falta código de barras (si la plantilla lo pide), código de barras o SKU repetido, sin
  categoría, campo obligatorio vacío.
- Filtros: inactivos (excluidos por defecto), sin stock, categorías, marcas, proveedores, exclusión manual
  desde la vista previa. Los productos borrados no existen (Atlas los borra físicamente).

## Arquitectura

| Archivo | Rol |
|---|---|
| `lib/catalog-export/pricing.ts` | `getExportableProducts`, `calculateExportPrice`, `apply*Markup`, `applyPriceRounding`, resumen |
| `lib/catalog-export/templates.ts` | Plantillas por plataforma y resolución de columnas |
| `lib/catalog-export/validation.ts` | `validateExportTemplate` |
| `lib/catalog-export/file.ts` | `generateExcelExport`, `generateCSVExport` |
| `lib/catalog-export/products.ts` | Lectura paginada del catálogo y `buildExport` |
| `lib/catalog-export/access.ts` | Permisos del lado del servidor |
| `app/api/catalog-export/generate` | Genera el archivo y guarda el historial (`saveExportHistory`) |
| `app/api/catalog-export/history/[id]/download` | Re-descarga idéntica |

La vista previa usa las mismas funciones en el navegador, pero **el archivo lo genera el servidor**,
releyendo los precios desde la base. El navegador solo envía la configuración (validada con zod). Un
empleado sin permiso de precios solo puede exportar con una configuración guardada, y las reglas se
leen de la base.

## Base de datos (`scripts/242_catalog_export.sql`)

- `catalog_export_profiles`: una configuración por plataforma (reglas en JSONB porque las categorías
  son texto libre en `products`), redondeo, formato, columnas, encabezados, filtros y la marca de
  configuración principal.
- `catalog_export_history`: snapshot de la configuración (interno), encabezados y filas exactas del
  archivo, para re-descargarlo igual aunque después cambien los precios. Es inmutable.
- RLS activado con `catalog_export_has_access(kiosko_id, manage)`.

## Permisos

| Spec | Atlas (`employees.permissions`) |
|---|---|
| `catalog.export.view`, `.create`, `.download`, `.view_history` | `can_export_catalog` |
| `catalog.export.manage_pricing`, `.manage_templates` | `can_manage_export_pricing` |

El dueño tiene todo. El rol Encargado puede exportar pero no definir precios. Se configuran en
Empleados → Permisos.

## Pendiente o fuera de alcance

- Precio promocional por producto: en Atlas las promociones son combos, no hay un precio promocional por
  producto que exportar.
- Plantillas oficiales: hay que cargarlas cuando haya una planilla real de cada portal.
