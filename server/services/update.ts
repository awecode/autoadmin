import type { AdminModelConfig, AutoadminRequestContext } from '#layers/autoadmin/server/utils/registry'
import type { InferSelectModel, Table } from 'drizzle-orm'
import { eq } from 'drizzle-orm'
import { assertActionAllowed, getActionWhere } from '../utils/actionWhere'
import { maybeEmitModelAudit } from '../utils/auditEmit'
import { buildBaseWhereContext, mergeWhere, whereWithBaseWhere } from '../utils/baseWhere'
import { useAdminDb } from '../utils/db'
import { colKey, handleDrizzleError } from '../utils/drizzle'
import { parseM2mRelations, saveM2mRelation, saveO2mRelation } from '../utils/relation'
import { avoidReservedSlugs, ensureUniqueSlugs, isSlugUniqueViolation } from '../utils/slug'
import { parseFormData, unwrapZodType } from '../utils/zod'

export async function updateRecord<T extends Table>(
  cfg: AdminModelConfig<T>,
  lookupValue: string,
  data: any,
  requestCtx?: AutoadminRequestContext,
): Promise<any> {
  const modelKey = cfg.key
  if (!cfg.update.enabled) {
    throw createError({
      statusCode: 404,
      statusMessage: `Model "${modelKey}" does not allow updates.`,
    })
  }
  const model = cfg.model
  const db = await useAdminDb()
  let inputData = typeof data === 'object' && data !== null ? { ...data } : {}

  const baseWhereCtx = buildBaseWhereContext(cfg, 'update', requestCtx, { lookupValue })
  const rowWhere = await whereWithBaseWhere(cfg, baseWhereCtx, eq(cfg.lookupColumn, lookupValue))
  const actionWhere = await getActionWhere(cfg, 'update', requestCtx)
  await assertActionAllowed(db, cfg, 'update', actionWhere, rowWhere)

  const beforeData = await cfg.update.before?.(db, {
    config: cfg,
    lookupValue,
    data: { ...inputData },
  })

  if (typeof beforeData !== 'undefined') {
    inputData = beforeData
  }

  const schema = cfg.update.schema

  const shape = schema.shape

  // Preprocess string values into Date for date fields
  const preprocessed = { ...inputData }
  for (const key in shape) {
    const fieldSchema = unwrapZodType(shape[key]!)
    if (fieldSchema.innerType.def.type === 'date' && typeof preprocessed[key] === 'string') {
      const maybeDate = new Date(preprocessed[key])
      if (!Number.isNaN(maybeDate.getTime())) {
        preprocessed[key] = maybeDate
      }
    }
  }

  const validatedData = parseFormData<Record<string, any>>(schema, preprocessed)

  const updateWhere = mergeWhere(rowWhere, actionWhere)

  let beforeRecord: Record<string, unknown> | undefined
  try {
    let beforeQuery = db.select().from(model)
    if (updateWhere) {
      beforeQuery = beforeQuery.where(updateWhere) as unknown as typeof beforeQuery
    }
    const beforeRows = await beforeQuery.limit(1)
    beforeRecord = beforeRows[0] as Record<string, unknown> | undefined
  }
  catch {
    beforeRecord = undefined
  }

  await avoidReservedSlugs(cfg, validatedData as Record<string, any>, lookupValue, beforeRecord)

  let result
  try {
    let updateQuery = db.update(model).set(validatedData)
    if (updateWhere) {
      updateQuery = updateQuery.where(updateWhere) as typeof updateQuery
    }
    result = await updateQuery.returning()
  }
  catch (error) {
    if (isSlugUniqueViolation(cfg, error)) {
      await ensureUniqueSlugs(cfg, validatedData as Record<string, any>, lookupValue, beforeRecord)
      try {
        let updateQuery = db.update(model).set(validatedData)
        if (updateWhere) {
          updateQuery = updateQuery.where(updateWhere) as typeof updateQuery
        }
        result = await updateQuery.returning()
      }
      catch (retryError) {
        throw createError(handleDrizzleError(retryError))
      }
    }
    else {
      throw createError(handleDrizzleError(error))
    }
  }

  if (!result.length) {
    throw createError({
      statusCode: 404,
      statusMessage: `${modelKey} with lookup value "${lookupValue}" not found.`,
    })
  }

  const record = result[0]! as unknown as InferSelectModel<T>

  if (cfg.m2m) {
    const relations = parseM2mRelations(model, cfg.m2m)
    for (const relation of relations) {
      const fieldName = `___${relation.name}___${colKey(relation.otherColumn)}`
      if (preprocessed[fieldName]) {
        const selfValue = result[0]![colKey(relation.selfForeignColumn)]
        await saveM2mRelation(db, relation, selfValue, preprocessed[fieldName], {
          cfg,
          lookupValue: selfValue,
          requestCtx,
        })
      }
    }
  }

  await saveO2mRelation(db, cfg, preprocessed, result, requestCtx)

  await cfg.update.after?.(db, {
    config: cfg,
    lookupValue,
    data: { ...inputData },
    validatedData: { ...validatedData as Record<string, any> },
    record,
  })

  await maybeEmitModelAudit({
    cfg,
    action: 'update',
    requestCtx,
    lookupValue,
    beforeRecord,
    afterRecord: record as Record<string, unknown>,
  })

  return {
    success: true,
    message: `${modelKey} updated successfully`,
    data: result[0],
  }
}
