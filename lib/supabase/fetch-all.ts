/**
 * Trae todas las filas de a 1000: Supabase corta ahí cada consulta, y un local de
 * ropa (un producto por talle) lo supera fácil. La consulta debe tener un orden
 * estable (terminar en .order("id")) para no repetir ni saltear filas.
 */
export async function fetchAllRows<T = any>(
  page: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>,
): Promise<{ data: T[] | null; error: any }> {
  const size = 1000
  const out: T[] = []
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1)
    if (error) return { data: null, error }
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < size) return { data: out, error: null }
  }
}
