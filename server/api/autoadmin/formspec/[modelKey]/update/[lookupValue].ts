import type { SQL, Table } from 'drizzle-orm'
import { assertActionAllowed, getActionWhere } from '#layers/autoadmin/server/utils/actionWhere'
import { isModelAuditEnabled, isOwnedAuditTable } from '#layers/autoadmin/server/utils/audit'
import { getModelConfig } from '#layers/autoadmin/server/utils/autoadmin'
import { buildBaseWhereContext, whereWithBaseWhere } from '#layers/autoadmin/server/utils/baseWhere'
import { isDateOnlyColumn, isDateTimeColumn, isSQLiteTimestampColumn } from '#layers/autoadmin/server/utils/dialect'
import { addUploadModelKey, useDefinedFields, zodToFormSpec } from '#layers/autoadmin/server/utils/form'
import { useMetadataOnFormSpec } from '#layers/autoadmin/server/utils/metadata'
import { resolveAbsoluteUrl, useAdminRegistry } from '#layers/autoadmin/server/utils/registry'
import { addForeignKeysToFormSpec, addM2mRelationsToFormSpec, addO2mRelationsToFormSpec, getTableForeignKeys, parseM2mRelations } from '#layers/autoadmin/server/utils/relation'
import { assertRoleAccessAllowed, getAllowedActions } from '#layers/autoadmin/server/utils/roleHelpers'
import { encodeAutoadminListFilters } from '#layers/autoadmin/utils/autoadmin'
import { humanifyDateTime } from '#layers/autoadmin/utils/date'
import { getCheckMessages } from '#layers/autoadmin/utils/zodCheckMessages'
import { eq } from 'drizzle-orm'
import { zerialize } from 'zodex'

async function getTableValues(cfg: AdminModelConfig<Table>, spec: FormSpec, rowWhere: SQL | undefined) {
  const db = await useAdminDb()
  const model = cfg.model
  const columns = spec.fields.map(field => field.name)

  // Add label column to select because we need it for the label string in update page header, even if it is not included in form fields
  const labelColumnName = cfg.labelColumnName
  if (labelColumnName && !columns.includes(labelColumnName)) {
    columns.push(labelColumnName)
  }

  const selectObj = Object.fromEntries(
    columns
      .filter(colName => colName in cfg.columns)
      .map(colName => [colName, cfg.columns[colName]!]),
  )

  const result = await db
    .select(selectObj)
    .from(model)
    .where(rowWhere)
  const values = result[0]
  return values
}

export default defineEventHandler(async (event) => {
  const modelKey = getRouterParam(event, 'modelKey')
  if (!modelKey) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Model key is required.',
    })
  }
  const lookupValue = getRouterParam(event, 'lookupValue')
  if (!lookupValue) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Lookup value is required.',
    })
  }
  const cfg = getModelConfig(modelKey)
  assertRoleAccessAllowed(event, { roles: cfg.roles }, 'update')
  if (!cfg.update.enabled) {
    throw createError({
      statusCode: 404,
      statusMessage: `Model "${modelKey}" does not allow updates.`,
    })
  }
  // Same row scope as saving the form: rows outside `baseWhere` are not found
  const rowWhere = await whereWithBaseWhere(cfg, buildBaseWhereContext(cfg, 'update', { event }, { lookupValue }), eq(cfg.lookupColumn, lookupValue))
  const actionWhere = await getActionWhere(cfg, 'update', { event })
  await assertActionAllowed(await useAdminDb(), cfg, 'update', actionWhere, rowWhere)
  const model = cfg.model
  const spec = zodToFormSpec(cfg.update.schema as any)

  spec.values = await getTableValues(cfg, spec, rowWhere)

  if (!spec.values) {
    throw createError({
      statusCode: 404,
      statusMessage: `No instance found for model "${modelKey}" with lookup value "${lookupValue}".`,
    })
  }

  const foreignKeys = getTableForeignKeys(model)
  const specWithForeignKeys = await addForeignKeysToFormSpec(spec, cfg, foreignKeys)

  let specWithO2mRelations: FormSpec
  if (cfg.o2m) {
    specWithO2mRelations = await addO2mRelationsToFormSpec(specWithForeignKeys, cfg)
  }
  else {
    specWithO2mRelations = specWithForeignKeys
  }

  const m2mRelations = cfg.m2m ? parseM2mRelations(cfg.model, cfg.m2m) : []
  const specWithM2mRelations = await addM2mRelationsToFormSpec(specWithO2mRelations, cfg, m2mRelations)

  if (cfg.update.formFields || cfg.fields) {
    specWithM2mRelations.fields = useDefinedFields(specWithM2mRelations, cfg)
  }

  const specWithMetadata = await useMetadataOnFormSpec(specWithM2mRelations, cfg.metadata)
  if (cfg.sortField) {
    const sortFieldSpec = specWithMetadata.fields.find(f => f.name === cfg.sortField)
    if (sortFieldSpec && !sortFieldSpec.required) {
      specWithMetadata.fields = specWithMetadata.fields.filter(f => f.name !== cfg.sortField)
    }
  }
  specWithMetadata.warnOnUnsavedChanges = cfg.update.warnOnUnsavedChanges

  // Remove values that are not in the spec fields
  specWithMetadata.values = Object.fromEntries(
    Object.entries(specWithMetadata.values!).filter(([key]) => specWithMetadata.fields.some(field => field.name === key)),
  )

  const labelColumnName = cfg.labelColumnName
  if (specWithMetadata.values && labelColumnName in specWithMetadata.values) {
    const labelValue = specWithMetadata.values[labelColumnName]
    const labelColumn = cfg.columns[labelColumnName]
    const isTemporalLabel = labelValue instanceof Date
      || (labelColumn && (isDateTimeColumn(labelColumn) || isDateOnlyColumn(labelColumn) || isSQLiteTimestampColumn(labelColumn)))
    if (isTemporalLabel && labelValue) {
      // Date/datetime labels serialize as ISO strings; humanify for the page header
      const labelFieldType = specWithMetadata.fields.find(field => field.name === labelColumnName)?.type
      const dateOnly = (labelColumn && isDateOnlyColumn(labelColumn)) || labelFieldType === 'date'
      specWithMetadata.labelString = humanifyDateTime(labelValue, { includeTime: !dateOnly })
    }
    else {
      specWithMetadata.labelString = labelValue
    }
    // Now remove the label column from the spec values if it is not included in form fields
    if (!specWithMetadata.fields.some(field => field.name === labelColumnName)) {
      delete specWithMetadata.values[labelColumnName]
    }
  }
  const config = useRuntimeConfig()
  const apiPrefix = config.public.autoadmin.apiPrefix
  specWithMetadata.endpoint = cfg.update.endpoint ?? `${apiPrefix}/${modelKey}/${lookupValue}`
  specWithMetadata.fields = addUploadModelKey(specWithMetadata.fields, modelKey)
  specWithMetadata.listTitle = cfg.list.title ?? cfg.label
  specWithMetadata.canList = getAllowedActions(event, { roles: cfg.roles }).list
  specWithMetadata.schema = zerialize(cfg.update.schema)
  specWithMetadata.checkMessages = getCheckMessages(cfg.update.schema)

  if (isModelAuditEnabled(cfg.audit)) {
    const auditListCfg = useAdminRegistry().all().find(c => isOwnedAuditTable(c.model))
    if (auditListCfg && getAllowedActions(event, { roles: auditListCfg.roles }).list) {
      specWithMetadata.historyPath = {
        name: 'autoadmin-list',
        params: { modelKey: auditListCfg.key },
        query: {
          filters: encodeAutoadminListFilters({
            modelKey,
            lookupValue,
          }),
        },
      }
    }
  }

  if (cfg.getAbsoluteUrl) {
    const db = await useAdminDb()
    const rows = await db.select().from(cfg.model).where(eq(cfg.lookupColumn, lookupValue)).limit(1)
    const record = rows[0]
    if (record) {
      const link = resolveAbsoluteUrl(cfg, record)
      if (link) {
        specWithMetadata.viewOnSiteUrl = link.url
        specWithMetadata.viewOnSiteLabel = link.label
      }
    }
  }

  return {
    spec: specWithMetadata,
  }
})
