import type { AdminModelConfig, AutoadminRequestContext } from '#layers/autoadmin/server/utils/registry'
import type { SQL, Table } from 'drizzle-orm'
import type { AdminDbType } from './db'
import { sql } from 'drizzle-orm'
import { mergeWhere } from './baseWhere'
import { useAdminDb } from './db'

export type RowAction = 'update' | 'delete'

/** The `update.where` / `delete.where` condition for this request, if the model has one. */
export async function getActionWhere<T extends Table>(cfg: AdminModelConfig<T>, action: RowAction, requestCtx?: AutoadminRequestContext): Promise<SQL | undefined> {
  const where = cfg[action].where
  if (!where) {
    return undefined
  }
  return await where(await useAdminDb(), { config: cfg, event: requestCtx?.event })
}

/** 1 for rows that match the condition, 0 for the rest (a NULL result counts as 0). */
export function matchesSql(condition: SQL) {
  return sql<number>`CASE WHEN ${condition} THEN 1 ELSE 0 END`
}

/** Throws 403 when any row matched by `rowsWhere` fails the action's `where` condition. */
export async function assertActionAllowed<T extends Table>(
  db: AdminDbType,
  cfg: AdminModelConfig<T>,
  action: RowAction,
  actionWhere: SQL | undefined,
  rowsWhere: SQL | undefined,
) {
  if (!actionWhere) {
    return
  }
  const blocked = await db
    .select({ lookup: cfg.lookupColumn })
    .from(cfg.model as Table)
    .where(mergeWhere(rowsWhere, sql`${matchesSql(actionWhere)} = 0`))
  if (blocked.length) {
    const verb = action === 'delete' ? 'deleted' : 'updated'
    throw createError({
      statusCode: 403,
      statusMessage: blocked.length === 1
        ? `Record ${blocked[0]!.lookup} can't be ${verb}.`
        : `Records ${blocked.map(row => row.lookup).join(', ')} can't be ${verb}.`,
    })
  }
}
