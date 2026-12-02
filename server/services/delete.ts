import type { AdminModelConfig, AutoadminRequestContext } from '#layers/autoadmin/server/utils/registry'
import type { InferSelectModel, Table } from 'drizzle-orm'
import { eq, inArray } from 'drizzle-orm'
import { assertActionAllowed, getActionWhere } from '../utils/actionWhere'
import { maybeEmitModelAudit } from '../utils/auditEmit'
import { getModelConfig } from '../utils/autoadmin'
import { buildBaseWhereContext, mergeWhere, whereWithBaseWhere } from '../utils/baseWhere'
import { useAdminDb } from '../utils/db'
import { handleDrizzleError } from '../utils/drizzle'

export async function deleteRecord<T extends Table>(
  cfg: AdminModelConfig<T>,
  lookupValue: string,
  requestCtx?: AutoadminRequestContext,
): Promise<any> {
  const modelKey = cfg.key
  if (!cfg.delete.enabled) {
    throw createError({
      statusCode: 404,
      statusMessage: `Model "${modelKey}" does not allow deletion.`,
    })
  }
  const model = cfg.model
  const db = await useAdminDb()
  const lookupColumn = cfg.lookupColumn
  const baseWhereCtx = buildBaseWhereContext(cfg, 'delete', requestCtx, { lookupValue })
  const rowWhere = await whereWithBaseWhere(cfg, baseWhereCtx, eq(lookupColumn, lookupValue))
  const actionWhere = await getActionWhere(cfg, 'delete', requestCtx)
  await assertActionAllowed(db, cfg, 'delete', actionWhere, rowWhere)

  await cfg.delete.before?.(db, {
    config: cfg,
    lookupValue,
  })

  const deleteWhere = mergeWhere(rowWhere, actionWhere)

  let deletedRecord
  try {
    let deleteQuery = db.delete(model)
    if (deleteWhere) {
      deleteQuery = deleteQuery.where(deleteWhere) as typeof deleteQuery
    }
    const deleted = await deleteQuery.returning()
    if (!deleted.length) {
      throw createError({
        statusCode: 404,
        statusMessage: `No instance found for model "${modelKey}" with lookup value "${lookupValue}".`,
      })
    }
    deletedRecord = deleted[0]
  }
  catch (error) {
    throw createError(handleDrizzleError(error))
  }

  await cfg.delete.after?.(db, {
    config: cfg,
    lookupValue,
    record: deletedRecord! as unknown as InferSelectModel<T>,
  })

  await maybeEmitModelAudit({
    cfg,
    action: 'delete',
    requestCtx,
    lookupValue,
    beforeRecord: deletedRecord as Record<string, unknown>,
  })

  return {
    success: true,
    message: `${modelKey} ${lookupValue} deleted successfully`,
  }
}

export async function bulkDelete(
  modelKey: string,
  rowLookups: (string | number)[],
  requestCtx?: AutoadminRequestContext,
) {
  const cfg = getModelConfig(modelKey)
  if (!cfg.delete.enabled) {
    throw createError({
      statusCode: 404,
      statusMessage: `Model "${modelKey}" does not allow deletion.`,
    })
  }
  const model = cfg.model
  const db = await useAdminDb()
  const lookupColumn = cfg.lookupColumn
  const baseWhereCtx = buildBaseWhereContext(cfg, 'bulkDelete', requestCtx, { lookupValues: rowLookups })
  const rowsWhere = await whereWithBaseWhere(cfg, baseWhereCtx, inArray(lookupColumn, rowLookups))
  const actionWhere = await getActionWhere(cfg, 'delete', requestCtx)
  await assertActionAllowed(db, cfg, 'delete', actionWhere, rowsWhere)
  const deleteWhere = mergeWhere(rowsWhere, actionWhere)
  try {
    let deleteQuery = db.delete(model)
    if (deleteWhere) {
      deleteQuery = deleteQuery.where(deleteWhere) as typeof deleteQuery
    }
    const deleted = await deleteQuery.returning()
    if (deleted.length !== rowLookups.length) {
      throw createError({
        statusCode: 404,
        statusMessage: `One or more records are not available for model "${modelKey}".`,
      })
    }
  }
  catch (error) {
    throw createError(handleDrizzleError(error))
  }

  await maybeEmitModelAudit({
    cfg,
    action: 'bulkDelete',
    requestCtx,
    meta: { lookupValues: rowLookups },
  })

  return {
    success: true,
    message: `${modelKey} ${rowLookups.length} rows deleted successfully`,
  }
}
