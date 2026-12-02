import type { AdminModelConfig, AutoadminRequestContext } from '#layers/autoadmin/server/utils/registry'
import type { AutoadminAllowedActions } from '#layers/autoadmin/server/utils/roleHelpers'
import type { AnyColumn, SQL, Table } from 'drizzle-orm'
import { aggregateFunctions } from '#layers/autoadmin/server/utils/registry'
import { toTitleCase } from '#layers/autoadmin/utils/string'
import { asc, count, desc, eq, getTableColumns, or, sql } from 'drizzle-orm'
import { createInsertSchema } from 'drizzle-zod'
import { getActionWhere, matchesSql } from '../utils/actionWhere'
import { isOwnedAuditTable } from '../utils/audit'
import { buildBaseWhereContext, getBaseWhereClause, mergeWhere } from '../utils/baseWhere'
import { createDateFilterCondition, createDateRangeFilterCondition } from '../utils/dateFilter'
import { aliasRelationTable, buildAggregateExpression, buildTextSearchCondition } from '../utils/dialect'
import { colKey, getPaginatedResults } from '../utils/drizzle'
import { getFilters } from '../utils/filter'
import { getListColumns, zodToListSpec } from '../utils/list'
import { resolveListOrdering } from '../utils/listOrdering'
import { getPrimaryKeyColumn, getTableForeignKeysByColumn } from '../utils/relation'

export async function listRecords<T extends Table>(
  cfg: AdminModelConfig<T>,
  query: Record<string, any> = {},
  returnSpec: boolean = true,
  /** Missing entries default to `true` (no restriction). See `#autoadmin/roleAccess.getAllowedActions`. */
  allowedActions: Partial<AutoadminAllowedActions> = {},
  requestCtx?: AutoadminRequestContext,
) {
  const model = cfg.model
  const tableColumns = cfg.columns
  // TODO Maybe move the following two lines to registry, have it computed once instead of on each ssr
  // Column types come from the table, not `create.schema`, which may leave out or change columns
  const columnTypes = zodToListSpec(createInsertSchema(model))
  const { columns, toJoin } = getListColumns(cfg, tableColumns, columnTypes, cfg.metadata)
  const db = await useAdminDb()
  const baseWhereCtx = buildBaseWhereContext(cfg, 'list', requestCtx, { query })
  const baseWhereClause = await getBaseWhereClause(cfg, baseWhereCtx)
  const filters = cfg.list.enableFilter ? await getFilters(cfg, db, columnTypes, cfg.metadata, query, requestCtx) : undefined

  const enableSort = cfg.list.enableSort

  // Join alias map: required for self-referential FKs and multi-FK-to-same-table.
  interface RelationJoin {
    table: Table
    on: SQL
    columns: ReturnType<typeof getTableColumns>
  }
  const relationJoins = new Map<string, RelationJoin>()

  function ensureRelationJoin(
    fk: string,
    foreignKey: { foreignTable: Table, foreignColumn: AnyColumn },
  ): RelationJoin {
    const joinKey = `${fk}_${colKey(foreignKey.foreignColumn)}`
    const existing = relationJoins.get(joinKey)
    if (existing) {
      return existing
    }
    if (!(fk in tableColumns)) {
      throw new Error(`Invalid foreign key field: ${fk}`)
    }
    const aliasedTable = aliasRelationTable(foreignKey.foreignTable, joinKey)
    const aliasedColumns = getTableColumns(aliasedTable)
    const foreignPkKey = colKey(foreignKey.foreignColumn)
    const entry: RelationJoin = {
      table: aliasedTable,
      on: eq(tableColumns[fk]!, aliasedColumns[foreignPkKey]!),
      columns: aliasedColumns,
    }
    relationJoins.set(joinKey, entry)
    return entry
  }

  // Build joins and foreign column selections
  const foreignColumnSelections: Record<string, any> = {}

  for (const [relation, field] of toJoin) {
    const [fk, foreignColumnName] = field.split('.')
    if (!fk || !foreignColumnName) {
      throw new Error(`Invalid field definition: ${JSON.stringify(field)}`)
    }
    const join = ensureRelationJoin(fk, relation)
    const accessorKey = `${fk}__${foreignColumnName}`
    if (join.columns[foreignColumnName]) {
      foreignColumnSelections[accessorKey] = join.columns[foreignColumnName]
    }
  }

  let selections = foreignColumnSelections
  let aggregates: { key: string, label: string }[] = []
  if (cfg.list.customSelections) {
    const customSelections = Object.fromEntries(
      Object.entries(cfg.list.customSelections).map(([key, value]) => [
        key,
        value.sql,
      ]),
    )
    aggregates = Object.entries(cfg.list.customSelections).filter(([_key, value]) => value.isAggregate).map(([key, value]) => ({
      key,
      label: value.label ?? toTitleCase(key),
    }))
    selections = { ...selections, ...customSelections }
  }

  if (cfg.list.aggregates) {
    const customAggregates = Object.fromEntries(
      Object.entries(cfg.list.aggregates).map(([key, value]) => {
        let colName: string
        if (typeof value.column === 'string') {
          colName = value.column
          // column = tableColumns[value.column]
          // if (!column) {
          //   throw new Error(`Invalid aggregate column: ${value.column}`)
          // }
        }
        else {
          colName = value.column.name
        }
        if (!value.function) {
          throw new Error(`Aggregate function is required for ${key}`)
        }
        if (!aggregateFunctions.includes(value.function)) {
          throw new Error('Invalid function')
        }
        // if (!column) {
        //   throw new Error(`Invalid aggregate column: ${String(value.column)}`)
        // }
        const sqlExpression = buildAggregateExpression(value.function, colName, key)
        return [key, sqlExpression]
      }),
    )
    selections = { ...selections, ...customAggregates }
    aggregates.push(...Object.entries(cfg.list.aggregates).map(([key, value]) => {
      return {
        key,
        label: value.label ?? toTitleCase(key),
      }
    }))
  }

  // Per-row `_canUpdate` / `_canDelete` flags from `update.where` / `delete.where`, computed in the same query
  const rowActionFlags: string[] = []
  for (const action of ['update', 'delete'] as const) {
    if (!cfg[action].enabled || allowedActions[action] === false) {
      continue
    }
    const actionWhere = await getActionWhere(cfg, action, requestCtx)
    if (actionWhere) {
      const flag = action === 'update' ? '_canUpdate' : '_canDelete'
      selections = { ...selections, [flag]: matchesSql(actionWhere).mapWith(value => Number(value) === 1) }
      rowActionFlags.push(flag)
    }
  }

  let baseQuery
  // We need to select all columns from the table if we have accessor functions because the accessor functions may need to access other columns
  const shouldSelectAllColumns = columns.some(column => column.accessorFn)
  if (shouldSelectAllColumns) {
    selections = { ...tableColumns, ...selections }
    baseQuery = db.select(selections).from(model)
  }
  else {
    const columnNames = columns.map(column => column.accessorKey)
    // only select the required column names from the table, not all columns
    const columnselections = Object.fromEntries(
      columnNames
        .filter(key => key in tableColumns)
        .map(key => [key, tableColumns[key]!]),
    )
    // add lookup column to the selected columns if it does not exist
    if (!(cfg.lookupColumnName in selections)) {
      selections[cfg.lookupColumnName] = tableColumns[cfg.lookupColumnName]!
    }
    selections = { ...selections, ...columnselections }
    baseQuery = db.select(selections).from(model)
  }

  // Handle search query
  const searchQuery = query.search
  const searchFields = cfg.list?.searchFields || []
  let searchCondition: SQL | undefined
  if (cfg.list.enableSearch && searchQuery && searchFields.length > 0) {
    const searchConditions = []

    // Handle search fields (both direct fields and foreign key fields)
    for (const field of searchFields) {
      if (field in tableColumns) {
        // Direct column search
        searchConditions.push(buildTextSearchCondition(tableColumns[field]!, searchQuery))
      }
      else if (field.includes('.')) {
        // Foreign key field search (e.g., preferredLocationId.name)
        const [fk, foreignColumnName] = field.split('.')
        if (fk && foreignColumnName && fk in tableColumns) {
          const foreignKeys = getTableForeignKeysByColumn(cfg.model, fk)
          if (foreignKeys.length > 0) {
            const foreignKey = foreignKeys[0]!
            const join = ensureRelationJoin(fk, foreignKey)

            if (foreignColumnName in join.columns) {
              searchConditions.push(buildTextSearchCondition(join.columns[foreignColumnName]!, searchQuery))
            }
          }
        }
      }
    }

    if (searchConditions.length > 0) {
      searchCondition = or(...searchConditions)
    }
  }
  // Handle filter conditions
  const filterConditions: SQL[] = []
  if (cfg.list.enableFilter && filters && filters.length > 0) {
    for (const filter of filters) {
      // Skip if filter is a string (shouldn't happen after prepareFilters, but type safety)
      if (typeof filter === 'string')
        continue

      const filterValue = query[filter.field]
      if (filterValue !== undefined && filterValue !== null && filterValue !== '') {
        if ('queryConditions' in filter) {
          if (filter.type === 'boolean') {
            const boolValue = filterValue === 'true' || filterValue === true
            const conditions = await filter.queryConditions(db, boolValue)
            filterConditions.push(...conditions)
          }
          else {
            const conditions = await filter.queryConditions(db, filterValue)
            filterConditions.push(...conditions)
          }
        }
        else {
          const column = tableColumns[filter.field]
          if (!column) {
            throw new Error(`Invalid filter field: ${filter.field}`)
          }
          if (filter.type === 'boolean') {
            // Handle boolean filters
            const boolValue = filterValue === 'true' || filterValue === true
            filterConditions.push(eq(column, boolValue))
          }
          else if (filter.type === 'daterange') {
            const condition = createDateRangeFilterCondition(
              column,
              filterValue,
              'originalType' in filter && filter.originalType === 'datetime-local',
            )
            if (condition) {
              filterConditions.push(condition)
            }
          }
          else if (filter.type === 'date') {
            const condition = createDateFilterCondition(
              column,
              filterValue,
              'originalType' in filter && filter.originalType === 'datetime-local',
            )
            if (condition) {
              filterConditions.push(condition)
            }
          }
          else if (filter.type === 'text' || filter.type === 'relation' || filter.type === 'select') {
            filterConditions.push(eq(column, filterValue))
          }
        }
      }
    }
  }

  // Combine search and filter conditions
  let combinedConditions: SQL | undefined
  if (searchCondition && filterConditions.length > 0) {
    combinedConditions = sql`${searchCondition} AND ${sql.join(filterConditions, sql` AND `)}`
  }
  else if (searchCondition) {
    combinedConditions = searchCondition
  }
  else if (filterConditions.length > 0) {
    combinedConditions = sql.join(filterConditions, sql` AND `)
  }

  // Resolve FK sort join before applying joins (so sort can share the same alias).
  let pendingRelationOrder: { column: AnyColumn, direction: 'asc' | 'desc' } | undefined
  const ordering = resolveListOrdering(query.ordering, cfg.list.defaultOrdering, {
    enableSort,
    hasSortField: !!cfg.sortField,
  })
  if (enableSort && ordering) {
    const [columnAccessorKey, direction] = ordering.split(':')
    const column = columns.find(column => column.accessorKey === columnAccessorKey)

    if (column?.sortKey && (direction === 'asc' || direction === 'desc')) {
      if (column.sortKey.includes('.')) {
        const [fk, foreignColumnName] = column.sortKey.split('.')
        if (!fk || !foreignColumnName) {
          throw new Error(`Invalid ordering field: ${JSON.stringify(column.sortKey)}`)
        }
        const foreignKeys = getTableForeignKeysByColumn(cfg.model, fk)
        if (foreignKeys.length > 0) {
          const join = ensureRelationJoin(fk, foreignKeys[0]!)
          if (foreignColumnName in join.columns) {
            pendingRelationOrder = {
              column: join.columns[foreignColumnName]!,
              direction,
            }
          }
        }
      }
    }
  }

  // Add joins to the query and prepare ordering
  for (const join of relationJoins.values()) {
    baseQuery = baseQuery.leftJoin(join.table, join.on)
  }

  // Apply baseWhere + search/filter conditions
  const listWhere = mergeWhere(baseWhereClause, combinedConditions)
  if (listWhere) {
    baseQuery = baseQuery.where(listWhere)
  }

  // Handle ordering (after joins are applied)
  let orderApplied = false
  if (enableSort && ordering) {
    const [columnAccessorKey, direction] = ordering.split(':')
    const column = columns.find(column => column.accessorKey === columnAccessorKey)

    if (column?.sortKey && (direction === 'asc' || direction === 'desc')) {
      const orderFn = direction === 'desc' ? desc : asc

      if (pendingRelationOrder) {
        baseQuery = baseQuery.orderBy(orderFn(pendingRelationOrder.column))
        orderApplied = true
      }
      else if (!column.sortKey.includes('.') && column.sortKey in tableColumns) {
        baseQuery = baseQuery.orderBy(orderFn(tableColumns[column.sortKey]!))
        orderApplied = true
      }
    }
  }
  if (!orderApplied) {
    if (cfg.sortField && cfg.sortField in tableColumns) {
      baseQuery = (baseQuery as any).orderBy(asc(tableColumns[cfg.sortField]!))
    }
    else {
      const primaryKeyColumn = getPrimaryKeyColumn(model)
      baseQuery = (baseQuery as any).orderBy(desc(primaryKeyColumn))
    }
  }

  // Build count query with combined conditions
  let countQuery = db.select({ resultCount: count() }).from(model) as any
  for (const join of relationJoins.values()) {
    countQuery = countQuery.leftJoin(join.table, join.on)
  }
  if (listWhere) {
    countQuery = countQuery.where(listWhere)
  }

  const response = await getPaginatedResults<typeof model>(baseQuery, countQuery, query)

  if (aggregates.length > 0 && response.results.length > 0) {
    response.aggregates = response.results.reduce((acc: Record<string, any>, result: any) => {
      aggregates.forEach((aggregate) => {
        acc[aggregate.key] = {
          label: aggregate.label,
          value: result[aggregate.key],
        }
      })
      return acc
    }, {})

    // Remove aggregate columns from response results, if shouldSelectAllColumns is true, it will be handled in the next step
    if (!shouldSelectAllColumns) {
      response.results = response.results.map((result: any) => {
        return Object.fromEntries(
          Object.entries(result).filter(([key]) => !aggregates.some(aggregate => aggregate.key === key)),
        )
      })
    }
  }

  if (shouldSelectAllColumns) {
    // run the columns through the accessor functions
    response.results = await Promise.all(response.results.map(async (result: any) => {
      // loop through the columns and run the accessor functions
      for (const column of columns) {
        if (column.accessorFn) {
          result[column.accessorKey] = await column.accessorFn(db, result)
        }
      }
      return result
    }))

    // only return the columns that have accessor keys or the lookup column
    response.results = response.results.map((result) => {
      return Object.fromEntries(
        Object.entries(result).filter(([key]) => columns.some(column => column.accessorKey === key) || key === cfg.lookupColumnName || rowActionFlags.includes(key)),
      )
    })
  }

  if (returnSpec) {
    const canCreate = allowedActions.create !== false
    const canUpdate = allowedActions.update !== false
    const canDelete = allowedActions.delete !== false
    // Drag-drop reorder requires update access; fall back to column-header sort when masked.
    const effectiveSortField = (cfg.sortField && canUpdate) ? cfg.sortField : undefined
    const canDetail = allowedActions.detail !== false
    const detailPage = (!cfg.update.enabled && canDetail && isOwnedAuditTable(cfg.model))
      ? { name: 'autoadmin-detail', params: { modelKey: cfg.key } }
      : undefined
    const spec = {
      endpoint: cfg.list.endpoint,
      updatePage: (cfg.update.enabled && canUpdate) ? cfg.update.route : undefined,
      detailPage,
      createPage: (cfg.create.enabled && canCreate) ? cfg.create.route : undefined,
      deleteEndpoint: (cfg.delete.enabled && canDelete) ? cfg.delete.endpoint : undefined,
      enableDelete: cfg.delete.enabled && canDelete,
      // Custom bulk actions run as `update` server-side; hide when the user lacks that.
      bulkActions: canUpdate
        ? cfg.list.bulkActions.map(action => ({
            label: action.label,
            icon: action.icon,
          }))
        : [],
      title: cfg.list.title,
      showCreateButton: cfg.create.enabled && cfg.list.showCreateButton && canCreate,
      enableSort: effectiveSortField ? false : cfg.list.enableSort,
      enableSearch: cfg.list.enableSearch,
      searchPlaceholder: cfg.list.enableSearch ? cfg.list.searchPlaceholder : undefined,
      searchFields: cfg.list.enableSearch ? cfg.list.searchFields : undefined,
      columns,
      lookupColumnName: cfg.lookupColumnName,
      sortField: effectiveSortField,
    }
    return {
      ...response,
      filters,
      spec,
    }
  }
  else {
    return {
      ...response,
      filters,
    }
  }
}
