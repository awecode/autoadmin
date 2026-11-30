import type { Table } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { desc, getTableColumns } from 'drizzle-orm'
import { getLabelColumnFromModel } from './autoadmin'
import { useAdminDb } from './db'
import { buildTextSearchCondition } from './dialect'

const MAX_CHOICES_PAGE_SIZE = 200

/**
 * `{ label, value }` choices for a relation dropdown, selecting only those two columns.
 * With `?limit=` it returns one page (`offset`), newest first, filtered by `q` on the label;
 * without it, every row (as list filters expect).
 */
export async function queryChoices(event: H3Event, table: Table, valueColumnKey: string) {
  const columns = getTableColumns(table)
  const label = columns[getLabelColumnFromModel(table)]!
  const value = columns[valueColumnKey]!
  const db = await useAdminDb()

  const { q, limit, offset } = getQuery(event)
  const pageSize = Math.min(Number(limit) || 0, MAX_CHOICES_PAGE_SIZE)
  if (pageSize <= 0)
    return db.select({ label, value }).from(table)

  const search = typeof q === 'string' ? q.trim() : ''
  return db.select({ label, value })
    .from(table)
    .where(search ? buildTextSearchCondition(label, search) : undefined)
    .orderBy(desc(value))
    .limit(pageSize)
    .offset(Math.max(Number(offset) || 0, 0))
}
