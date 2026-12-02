import type { AdminModelConfig, AutoadminRequestContext, FilterFieldDef } from '#layers/autoadmin/server/utils/registry'
import type { SQL, Table } from 'drizzle-orm'
import type { AdminDbType } from './db'
import type { Option } from './form'
import type { zodToListSpec } from './list'
import type { TableMetadata } from './metadata'
import { toTitleCase } from '#layers/autoadmin/utils/string'
import { count, eq } from 'drizzle-orm'
import { getLabelColumnFromModel } from './autoadmin'
import { buildBaseWhereContext, getBaseWhereClause } from './baseWhere'
import { colKey } from './drizzle'
import { getLabelledOptions } from './form'
import { getTableForeignKeysByColumn } from './relation'

export type FilterType = 'boolean' | 'text' | 'date' | 'daterange' | 'relation' | 'select'
type ColTypes = ReturnType<typeof zodToListSpec>
export type FilterSpec = Awaited<ReturnType<typeof prepareFilter>>

export interface CustomFilter {
  parameterName: string
  label: string
  type?: FilterType
  // options is optional because it is not required for all types like boolean, date, daterange
  options?: (db: AdminDbType, query: Record<string, any>) => Promise<Option[]>
  /**
   * When true, options are not sent with the list. The filter fetches them from
   * `formspec/:modelKey/filter-choices/:parameterName` only when the dropdown opens
   * (or when a value is already selected, to show its label).
   */
  lazyOptions?: boolean
  queryConditions: (db: AdminDbType, value: any) => Promise<SQL[]>
}

async function prepareCustomFilter<T extends Table>(cfg: AdminModelConfig<T>, db: AdminDbType, columnTypes: ColTypes, filter: CustomFilter, query: Record<string, any>) {
  if (filter.lazyOptions) {
    return {
      field: filter.parameterName,
      label: filter.label,
      type: filter.type || 'select',
      lazy: true,
      choicesEndpoint: `${cfg.apiPrefix}/formspec/${cfg.key}/filter-choices/${encodeURIComponent(filter.parameterName)}`,
      options: undefined,
      queryConditions: filter.queryConditions,
    }
  }
  return {
    field: filter.parameterName,
    label: filter.label,
    type: filter.type || 'text',
    options: filter.options ? await filter.options(db, query) : undefined,
    queryConditions: filter.queryConditions,
  }
}

async function prepareFilter<T extends Table>(
  cfg: AdminModelConfig<T>,
  db: AdminDbType,
  columnTypes: ColTypes,
  field: string,
  label?: string,
  definedType?: string,
  options?: Option[],
  query: Record<string, any> = {},
  requestCtx?: AutoadminRequestContext,
) {
  let type = definedType || columnTypes[field]?.type
  // check if relation
  const relations = getTableForeignKeysByColumn(cfg.model, field)
  if (relations.length) {
    type = 'relation'
  }
  if (type === 'boolean') {
    return {
      field,
      label: label || toTitleCase(field),
      type: 'boolean',
    }
  }
  else if (type === 'date' || type === 'daterange') {
    return {
      field,
      label: label || toTitleCase(field),
      type: definedType || 'daterange', // uses `daterange` for computed `date` type unless type specifically defined as `date`
    }
  }
  else if (type === 'text' || type === 'number') {
    const column = cfg.columns[field]
    if (!column) {
      throw new Error(`Invalid column: ${JSON.stringify(field)}`)
    }
    const baseWhere = await getBaseWhereClause(cfg, buildBaseWhereContext(cfg, 'list', requestCtx, { query }))
    let optionQuery = db.select({ value: column, count: count() }).from(cfg.model)
    if (baseWhere) {
      optionQuery = optionQuery.where(baseWhere) as unknown as typeof optionQuery
    }
    const labelledOptions = getLabelledOptions(cfg, field)
    const filterOptions = options ?? (await optionQuery.groupBy(column)).map(option => labelledOptions
      ? { ...option, label: labelledOptions.find(o => String(o.value) === String(option.value))?.label }
      : option)
    return {
      field,
      label: label || toTitleCase(field),
      type: 'text',
      options: filterOptions,
    }
  }
  else if (type === 'select') {
    const filterOptions = options ?? getLabelledOptions(cfg, field) ?? (columnTypes[field]?.options || [])
    return {
      field,
      label: label || toTitleCase(field),
      type: 'select',
      options: filterOptions,
    }
  }
  else if (type === 'relation') {
    if (relations.length === 0) {
      throw new Error(`Invalid relation: ${JSON.stringify(field)}`)
    }
    const relation = relations[0]!
    let filterOptions: Option[] | undefined
    if (options) {
      filterOptions = options
    }
    else if (query[field]) {
      const rows = await db.select().from(relation.foreignTable).where(eq(relation.foreignColumn, query[field]))
      filterOptions = rows.map(row => ({
        label: row[getLabelColumnFromModel(relation.foreignTable)],
        value: row[colKey(relation.foreignColumn)],
      }))
    }
    return {
      field,
      label: label || toTitleCase(field).replace(/ Id/g, ''),
      type: 'relation',
      choicesEndpoint: options ? undefined : `${cfg.apiPrefix}/formspec/${cfg.key}/choices/${relation.columnName}`,
      options: filterOptions,
    }
  }

  throw new Error(`Invalid filter: ${JSON.stringify(field)}`)
}

async function prepareFilters<T extends Table>(
  cfg: AdminModelConfig<T>,
  db: AdminDbType,
  filters: FilterFieldDef<Table>[],
  columnTypes: ColTypes,
  metadata: TableMetadata,
  query: Record<string, any>,
  requestCtx?: AutoadminRequestContext,
) {
  const parsedFilters = await Promise.all(filters.map(async (filter) => {
    if (typeof filter === 'string') {
      return await prepareFilter(cfg, db, columnTypes, filter, undefined, undefined, undefined, query, requestCtx)
    }
    else if (typeof filter === 'object') {
      if ('parameterName' in filter && 'label' in filter) {
        return await prepareCustomFilter(cfg, db, columnTypes, filter as unknown as CustomFilter, query)
      }
      return await prepareFilter(cfg, db, columnTypes, filter.field, filter.label, filter.type, filter.options, query, requestCtx)
    }
    throw new Error(`Invalid filter: ${JSON.stringify(filter)}`)
  }))
  // change column type to datetime-local if it is a datetime column
  const datetimeColumns = metadata.datetimeColumns.concat(metadata.autoTimestampColumns)
  const parsedFiltersWithOriginalType = parsedFilters.map((filter) => {
    if (datetimeColumns.includes(filter.field)) {
      return { ...filter, originalType: 'datetime-local' }
    }
    return filter
  })
  return parsedFiltersWithOriginalType
}

export async function getFilters<T extends Table>(
  cfg: AdminModelConfig<T>,
  db: AdminDbType,
  columnTypes: ColTypes,
  metadata: TableMetadata,
  query: Record<string, any>,
  requestCtx?: AutoadminRequestContext,
) {
  const filters = cfg.list?.filterFields
  if (filters) {
    return await prepareFilters(cfg, db, filters, columnTypes, metadata, query, requestCtx)
  }
  // get boolean, enum, date
  const booleanColumnNames = Object.keys(columnTypes).filter(column => columnTypes[column]?.type === 'boolean')
  const enumColumnNames = Object.keys(columnTypes).filter(column => columnTypes[column]?.type === 'select')
  const dateColumnNames = Object.keys(columnTypes).filter(column => columnTypes[column]?.type === 'date')
  const defaultFilterColumns = [...booleanColumnNames, ...enumColumnNames, ...dateColumnNames]
  return prepareFilters(cfg, db, defaultFilterColumns, columnTypes, metadata, {}, requestCtx)
}
