import type { AuditAction } from '#layers/autoadmin/server/utils/audit'
import type { AuditFieldMeta } from '#layers/autoadmin/server/utils/auditFieldMeta'
import type { FormSpec } from '#layers/autoadmin/server/utils/form'
import type { JsonResourceConfig } from '#layers/autoadmin/server/utils/jsonResourceRegistry'
import type { AutoadminRequestContext, FieldType } from '#layers/autoadmin/server/utils/registry'
import type { H3Event } from 'h3'
import { isModelAuditEnabled, isOwnedAuditTable } from '#layers/autoadmin/server/utils/audit'
import { maybeEmitModelAudit } from '#layers/autoadmin/server/utils/auditEmit'
import { zodToFormSpec } from '#layers/autoadmin/server/utils/form'
import { JSON_ARRAY_ROW_ID } from '#layers/autoadmin/server/utils/jsonResourceRegistry'
import { useAdminRegistry } from '#layers/autoadmin/server/utils/registry'
import { getAllowedActions } from '#layers/autoadmin/server/utils/roleHelpers'
import { encodeAutoadminListFilters } from '#layers/autoadmin/utils/autoadmin'
import { toTitleCase } from '#layers/autoadmin/utils/string'

/** Audit `modelKey` prefix for JSON resources, so they never collide with database model keys. */
const JSON_AUDIT_KEY_PREFIX = 'json:'

export function jsonAuditModelKey(resourceKey: string): string {
  return `${JSON_AUDIT_KEY_PREFIX}${resourceKey}`
}

/** JSON resource key for an audit `modelKey`, or undefined for database models. */
export function jsonResourceKeyFromAuditModelKey(modelKey: string): string | undefined {
  return modelKey.startsWith(JSON_AUDIT_KEY_PREFIX) ? modelKey.slice(JSON_AUDIT_KEY_PREFIX.length) : undefined
}

/** The internal row id is the audit lookup value, so it is left out of the logged values. */
function withoutRowId(record: Record<string, unknown> | null | undefined) {
  if (!record) {
    return record
  }
  const { [JSON_ARRAY_ROW_ID]: _id, ...rest } = record
  return rest
}

/** Log a JSON resource write, like `maybeEmitModelAudit` does for database models. */
export async function maybeEmitJsonAudit(options: {
  cfg: JsonResourceConfig
  action: AuditAction
  requestCtx?: AutoadminRequestContext
  lookupValue?: string
  beforeRecord?: Record<string, unknown> | null
  afterRecord?: Record<string, unknown> | null
  meta?: Record<string, unknown>
}): Promise<void> {
  await maybeEmitModelAudit({
    ...options,
    cfg: { key: jsonAuditModelKey(options.cfg.key), audit: options.cfg.audit },
    beforeRecord: withoutRowId(options.beforeRecord),
    afterRecord: withoutRowId(options.afterRecord),
  })
}

/** Display type and label for each field of a JSON resource (audit detail diffs). */
export function getJsonAuditFieldMeta(cfg: JsonResourceConfig): Record<string, AuditFieldMeta> {
  const schema = cfg.kind === 'array' ? cfg.elementSchema : cfg.schema
  const result: Record<string, AuditFieldMeta> = {}
  for (const field of zodToFormSpec(schema).fields) {
    if (field.name === JSON_ARRAY_ROW_ID) {
      continue
    }
    const override = cfg.fields?.find(f => f.name === field.name)
    result[field.name] = {
      type: (override?.type || field.type) as FieldType,
      label: override?.label || field.label || toTitleCase(field.name),
    }
  }
  return result
}

/** Audit log list filtered to one JSON row (or object), for the History button. */
export function jsonAuditHistoryPath(
  event: H3Event,
  cfg: JsonResourceConfig,
  lookupValue: string,
): FormSpec['historyPath'] {
  if (!isModelAuditEnabled(cfg.audit)) {
    return undefined
  }
  const auditListCfg = useAdminRegistry().all().find(c => isOwnedAuditTable(c.model))
  if (!auditListCfg || !getAllowedActions(event, { roles: auditListCfg.roles }).list) {
    return undefined
  }
  return {
    name: 'autoadmin-list',
    params: { modelKey: auditListCfg.key },
    query: {
      filters: encodeAutoadminListFilters({
        modelKey: jsonAuditModelKey(cfg.key),
        lookupValue,
      }),
    },
  }
}
