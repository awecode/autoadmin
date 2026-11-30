import type { AutoadminRequestContext } from '#layers/autoadmin/server/utils/registry'
import type { AuditAction, AuditChanges, AuditModelConfig } from './audit'
import {
  diffAuditRecords,
  emitAuditEvent,
  getAuditConfig,
  isModelAuditEnabled,
  resolveModelAuditOptions,
  sanitizeAuditRecord,
} from './audit'

export async function maybeEmitModelAudit(options: {
  /** A registered model, or any keyed resource with an `audit` setting (e.g. a JSON resource). */
  cfg: { key: string, audit?: AuditModelConfig }
  action: AuditAction
  requestCtx?: AutoadminRequestContext
  lookupValue?: string | number
  changes?: AuditChanges
  meta?: Record<string, unknown>
  beforeRecord?: Record<string, unknown> | null
  afterRecord?: Record<string, unknown> | null
}): Promise<void> {
  if (!isModelAuditEnabled(options.cfg.audit)) {
    return
  }
  const globalConfig = getAuditConfig()
  if (!globalConfig.write && !globalConfig.table) {
    console.warn(
      `[autoadmin] Model "${options.cfg.key}" has audit enabled, but configureAudit was not called (or has no table/write). Skipping audit entry.`,
    )
    return
  }

  const modelOpts = resolveModelAuditOptions(options.cfg.audit)
  const sanitizeOpts = {
    excludeFields: modelOpts?.excludeFields,
    includeFields: modelOpts?.includeFields,
    globalExcludeFields: globalConfig.excludeFields,
  }

  let changes: AuditChanges | undefined = options.changes ?? {
    before: sanitizeAuditRecord(options.beforeRecord ?? undefined, sanitizeOpts),
    after: sanitizeAuditRecord(options.afterRecord ?? undefined, sanitizeOpts),
  }

  // Updates store only keys that actually changed (create/delete keep full snapshots).
  if (options.action === 'update') {
    changes = diffAuditRecords(changes.before, changes.after)
    if (!changes) {
      return
    }
  }

  const hasChanges = changes.before || changes.after
  await emitAuditEvent({
    action: options.action,
    modelKey: options.cfg.key,
    lookupValue: options.lookupValue,
    event: options.requestCtx?.event,
    changes: hasChanges ? changes : undefined,
    meta: options.meta,
  })
}
