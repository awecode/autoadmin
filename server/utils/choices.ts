import type { AdminModelConfig } from '#layers/autoadmin/server/utils/registry'
import type { Table } from 'drizzle-orm'
import type { H3Event } from 'h3'
import type { FieldSpec, RelationChoices } from './form'
import { and, desc, getTableColumns } from 'drizzle-orm'
import { getLabelColumnFromModel } from './autoadmin'
import { useAdminDb } from './db'
import { buildTextSearchCondition } from './dialect'

const MAX_CHOICES_PAGE_SIZE = 200

/** The `choices` option of a model's field, from `fields` or the create/update `formFields`. */
export function findRelationChoices(cfg: AdminModelConfig, fieldName: string): RelationChoices | undefined {
  const sources = [cfg.fields, cfg.update.formFields, cfg.create.formFields]
  for (const fields of sources) {
    const field = (fields as (string | FieldSpec)[] | undefined)?.find(
      (f): f is FieldSpec => typeof f === 'object' && f !== null && f.name === fieldName && !!f.choices,
    )
    if (field) {
      return field.choices
    }
  }
  return undefined
}

/**
 * `{ label, value }` choices for a relation dropdown, selecting only those two columns.
 * With `?limit=` it returns one page (`offset`), filtered by `q` on the label;
 * without it, every row (as list filters expect).
 * `choices` narrows the rows with `where` and replaces the default newest-first order.
 */
export async function queryChoices(event: H3Event, table: Table, valueColumnKey: string, choices?: RelationChoices) {
  const columns = getTableColumns(table)
  const label = columns[getLabelColumnFromModel(table)]!
  const value = columns[valueColumnKey]!
  const db = await useAdminDb()

  const where = typeof choices?.where === 'function' ? await choices.where({ event }) : choices?.where
  const customOrder = choices?.orderBy === undefined
    ? undefined
    : Array.isArray(choices.orderBy) ? choices.orderBy : [choices.orderBy]

  const { q, limit, offset } = getQuery(event)
  const pageSize = Math.min(Number(limit) || 0, MAX_CHOICES_PAGE_SIZE)
  if (pageSize <= 0) {
    const all = db.select({ label, value }).from(table).where(where)
    return customOrder ? all.orderBy(...customOrder) : all
  }

  const search = typeof q === 'string' ? q.trim() : ''
  return db.select({ label, value })
    .from(table)
    .where(and(where, search ? buildTextSearchCondition(label, search) : undefined))
    .orderBy(...(customOrder ?? [desc(value)]))
    .limit(pageSize)
    .offset(Math.max(Number(offset) || 0, 0))
}
