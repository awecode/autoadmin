// @vitest-environment node

import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core'
import { describe, expect, it } from 'vitest'
import { buildAggregateExpression } from '../../../server/utils/dialect'

function toSql(fn: string, colName: string, key: string) {
  return new SQLiteSyncDialect().sqlToQuery(buildAggregateExpression(fn, colName, key)).sql
}

describe('buildAggregateExpression', () => {
  it('quotes the column and the key', () => {
    expect(toSql('sum', 'views', 'totalViews')).toBe('CAST(sum("views") OVER () AS REAL) AS "totalViews"')
    expect(toSql('count', 'views', 'withViews')).toContain('CASE WHEN "views" IS NOT NULL')
  })

  it('escapes quotes so a name cannot end early', () => {
    expect(toSql('sum', 'a") + 1 --', 'b" --')).toBe('CAST(sum("a"") + 1 --") OVER () AS REAL) AS "b"" --"')
    expect(toSql('count', 'a"b', 'k')).toContain('CASE WHEN "a""b" IS NOT NULL AND CAST("a""b" AS TEXT)')
  })

  it('rejects unknown functions', () => {
    expect(() => toSql('drop', 'views', 'k')).toThrow('Invalid aggregate function')
  })
})
