import 'server-only'

import type { createClient } from '@/lib/supabase/server'

type Client = Awaited<ReturnType<typeof createClient>>
type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

/** PostgREST returns at most 1000 rows a request (Supabase's max_rows). */
const PAGE_SIZE = 1000
const MAX_ROWS = 50_000

/**
 * Every row of an ordered query, page by page. `page(from, to)` must apply `.range(from, to)`
 * to a query with a stable `.order()`, or rows can repeat or go missing between pages.
 */
export async function fetchAll<T>(page: (from: number, to: number) => Page<T>): Promise<{ data: T[]; error: string | null }> {
  const rows: T[] = []
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1)
    if (error) return { data: rows, error: error.message }
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE_SIZE) return { data: rows, error: null }
  }
  return { data: rows, error: `more than ${MAX_ROWS} rows` }
}

export interface ItemInfo {
  id: number
  name: string
  quality: number | null
  classId: number | null
  subclassId: number | null
}

/** Names and classes of the given items, as the player's client reported them (RLS-scoped). */
export async function itemInfos(supabase: Client, ids: Iterable<number>): Promise<Map<number, ItemInfo>> {
  const unique = [...new Set(ids)]
  const infos = new Map<number, ItemInfo>()
  // Chunks keep the `in.(…)` filter well inside URL length limits.
  for (let i = 0; i < unique.length; i += 300) {
    const { data } = await supabase
      .from('wfs_items')
      .select('item_id, name, quality, class_id, subclass_id')
      .in('item_id', unique.slice(i, i + 300))
    for (const row of data ?? []) {
      infos.set(row.item_id, {
        id: row.item_id,
        name: row.name,
        quality: row.quality,
        classId: row.class_id,
        subclassId: row.subclass_id,
      })
    }
  }
  return infos
}
