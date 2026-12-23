import { getModelConfig } from '#layers/autoadmin/server/utils/autoadmin'
import { addUploadModelKey, useDefinedFields, zodToFormSpec } from '#layers/autoadmin/server/utils/form'
import { useMetadataOnFormSpec } from '#layers/autoadmin/server/utils/metadata'
import { addForeignKeysToFormSpec, addM2mRelationsToFormSpec, addO2mRelationsToFormSpec, getTableForeignKeys, parseM2mRelations } from '#layers/autoadmin/server/utils/relation'
import { assertRoleAccessAllowed, getAllowedActions } from '#layers/autoadmin/server/utils/roleHelpers'
import { getCheckMessages } from '#layers/autoadmin/utils/zodCheckMessages'
import { zerialize } from 'zodex'

export default defineEventHandler(async (event) => {
  const modelKey = getRouterParam(event, 'modelKey')
  if (!modelKey) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Model key is required.',
    })
  }
  const cfg = getModelConfig(modelKey)
  assertRoleAccessAllowed(event, { roles: cfg.roles }, 'create')
  if (!cfg.create.enabled) {
    throw createError({
      statusCode: 404,
      statusMessage: `Model ${modelKey} does not allow creation.`,
    })
  }
  const model = cfg.model
  const spec = zodToFormSpec(cfg.create.schema)
  const foreignKeys = getTableForeignKeys(model)
  const specWithForeignKeys = await addForeignKeysToFormSpec(spec, cfg, foreignKeys)

  const specWithO2mRelations = cfg.o2m ? await addO2mRelationsToFormSpec(specWithForeignKeys, cfg) : specWithForeignKeys

  const m2mRelations = cfg.m2m ? parseM2mRelations(cfg.model, cfg.m2m) : []
  const specWithM2mRelations = await addM2mRelationsToFormSpec(specWithO2mRelations, cfg, m2mRelations)

  if (cfg.create.formFields || cfg.fields) {
    specWithM2mRelations.fields = useDefinedFields(specWithM2mRelations, cfg)
  }

  const specWithMetadata = await useMetadataOnFormSpec(specWithM2mRelations, cfg.metadata)
  if (cfg.sortField) {
    const sortFieldSpec = specWithMetadata.fields.find(f => f.name === cfg.sortField)
    if (sortFieldSpec && !sortFieldSpec.required) {
      specWithMetadata.fields = specWithMetadata.fields.filter(f => f.name !== cfg.sortField)
    }
  }
  specWithMetadata.warnOnUnsavedChanges = cfg.create.warnOnUnsavedChanges

  const config = useRuntimeConfig()
  const apiPrefix = config.public.autoadmin.apiPrefix
  specWithMetadata.endpoint = cfg.create.endpoint ?? `${apiPrefix}/${modelKey}`
  specWithMetadata.fields = addUploadModelKey(specWithMetadata.fields, modelKey)
  specWithMetadata.listTitle = cfg.list.title ?? cfg.label
  specWithMetadata.canList = getAllowedActions(event, { roles: cfg.roles }).list
  specWithMetadata.schema = zerialize(cfg.create.schema)
  specWithMetadata.checkMessages = getCheckMessages(cfg.create.schema)
  specWithMetadata.slugFields = cfg.slugFields

  return {
    spec: specWithMetadata,
  }
})
