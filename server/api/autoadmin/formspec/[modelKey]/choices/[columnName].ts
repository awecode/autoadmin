import { getModelConfig } from '#layers/autoadmin/server/utils/autoadmin'
import { findRelationChoices, queryChoices } from '#layers/autoadmin/server/utils/choices'
import { colKey } from '#layers/autoadmin/server/utils/drizzle'
import { getTableForeignKeysByColumn } from '#layers/autoadmin/server/utils/relation'
import { assertAnyRoleAccessAllowed } from '#layers/autoadmin/server/utils/roleHelpers'

export default defineEventHandler(async (event) => {
  const modelKey = getRouterParam(event, 'modelKey')
  if (!modelKey) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Model key is required.',
    })
  }
  const columnName = getRouterParam(event, 'columnName')
  if (!columnName) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Column name is required.',
    })
  }
  const cfg = getModelConfig(modelKey)
  assertAnyRoleAccessAllowed(event, { roles: cfg.roles }, ['list', 'create', 'update'])
  const relations = getTableForeignKeysByColumn(cfg.model, columnName)
  if (relations.length === 0) {
    throw createError({
      statusCode: 404,
      statusMessage: `No relations found for column ${columnName}.`,
    })
  }
  const fieldChoices = findRelationChoices(cfg, columnName)
  const choices = []
  for (const relation of relations) {
    choices.push(...await queryChoices(event, relation.foreignTable, colKey(relation.foreignColumn), fieldChoices))
  }
  return choices
})
