import { getLabelColumnFromModel, getModelConfig } from '#layers/autoadmin/server/utils/autoadmin'
import { colKey } from '#layers/autoadmin/server/utils/drizzle'
import { parseM2mRelations } from '#layers/autoadmin/server/utils/relation'
import { assertAnyRoleAccessAllowed } from '#layers/autoadmin/server/utils/roleHelpers'
import { getTableColumns } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const modelKey = getRouterParam(event, 'modelKey')
  if (!modelKey) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Model key is required.',
    })
  }
  const columnDef = getRouterParam(event, 'columnDef')
  if (!columnDef) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Column definition is required.',
    })
  }
  const cfg = getModelConfig(modelKey)
  assertAnyRoleAccessAllowed(event, { roles: cfg.roles }, ['list', 'create', 'update'])
  if (!cfg.m2m) {
    throw createError({
      statusCode: 404,
      statusMessage: `No many-to-many relations provided for model ${modelKey} during registration.`,
    })
  }
  const relations = parseM2mRelations(cfg.model, cfg.m2m)
  // columnDef is in the format of ___relationName___columnName
  const [_, relationName, columnName] = columnDef.split('___')
  if (!relationName || !columnName) {
    throw createError({
      statusCode: 404,
      statusMessage: `Invalid column definition ${columnDef}.`,
    })
  }
  const relation = relations.find(r => r.name === relationName && colKey(r.otherColumn) === columnName)
  if (!relation) {
    throw createError({
      statusCode: 404,
      statusMessage: `No relation found for column ${columnDef}.`,
    })
  }
  const db = await useAdminDb()
  const columns = getTableColumns(relation.otherTable)
  // Only the label and value columns: full rows can be very large (e.g. article bodies).
  return db.select({
    label: columns[getLabelColumnFromModel(relation.otherTable)]!,
    value: columns[colKey(relation.otherForeignColumn)]!,
  }).from(relation.otherTable)
})
