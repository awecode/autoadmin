import type { AdminModelConfig, AutoadminRequestContext } from '#layers/autoadmin/server/utils/registry'
import type { InferInsertModel, InferSelectModel, Table } from 'drizzle-orm'
import { maybeEmitModelAudit } from '../utils/auditEmit'
import { useAdminDb } from '../utils/db'
import { colKey, handleDrizzleError } from '../utils/drizzle'
import { parseM2mRelations, saveM2mRelation, saveO2mRelation } from '../utils/relation'
import { avoidReservedSlugs, ensureUniqueSlugs, isSlugUniqueViolation } from '../utils/slug'
import { parseFormData, unwrapZodType } from '../utils/zod'

export async function createRecord<T extends Table>(
  cfg: AdminModelConfig<T>,
  data: any,
  requestCtx?: AutoadminRequestContext,
): Promise<any> {
  const modelKey = cfg.key
  if (!cfg.create.enabled) {
    throw createError({
      statusCode: 404,
      statusMessage: `Model "${modelKey}" does not allow creation.`,
    })
  }
  const model = cfg.model
  const db = await useAdminDb()
  let inputData = typeof data === 'object' && data !== null ? { ...data } : {}

  const beforeData = await cfg.create.before?.(db, {
    config: cfg,
    data: { ...inputData },
  })

  if (typeof beforeData !== 'undefined') {
    inputData = beforeData
  }

  const schema = cfg.create.schema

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

  const validatedData = parseFormData<InferInsertModel<T>>(schema, preprocessed)

  await avoidReservedSlugs(cfg, validatedData as Record<string, any>)

  let result
  try {
    result = await db.insert(model).values(validatedData).returning()
  }
  catch (error) {
    if (isSlugUniqueViolation(cfg, error)) {
      await ensureUniqueSlugs(cfg, validatedData as Record<string, any>)
      try {
        result = await db.insert(model).values(validatedData).returning()
      }
      catch (retryError) {
        throw createError(handleDrizzleError(retryError))
      }
    }
    else {
      throw createError(handleDrizzleError(error))
    }
  }

  const record = result[0]! as unknown as InferSelectModel<T>
  const lookupValue = record[cfg.lookupColumnName as keyof typeof record] as string | number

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

  await cfg.create.after?.(db, {
    config: cfg,
    data: { ...inputData },
    validatedData: { ...validatedData as Record<string, any> },
    record,
  })

  await maybeEmitModelAudit({
    cfg,
    action: 'create',
    requestCtx,
    lookupValue,
    afterRecord: record as Record<string, unknown>,
  })

  return {
    success: true,
    message: `${modelKey} created successfully`,
    data: result[0],
  }
}
