import type { ZodObject, ZodType } from 'zod'

/**
 * Custom messages of a form schema's checks, by field name and then by check
 * (e.g. `{ title: { min_length: 'Too short', 'format:url': 'Enter a URL' } }`).
 * The schema reaches the browser through zodex, which drops these messages,
 * so the server collects them and the browser puts them back.
 */
export type CheckMessages = Record<string, Record<string, string>>

// Zod v4 internals (`_zod.def`), the same ones zodex reads.
interface ZodInternal { _zod: { def: Record<string, any> } }

function unwrap(type: ZodType): ZodInternal {
  let current = type as unknown as ZodInternal
  while (current._zod.def.innerType) {
    current = current._zod.def.innerType
  }
  return current
}

// A format type like `z.url()` is itself a check, the rest are in `def.checks`
function checksOf(type: ZodInternal): ZodInternal[] {
  const def = type._zod.def
  return [...(def.check ? [type] : []), ...(def.checks ?? [])]
}

function checkKey(check: ZodInternal): string {
  const def = check._zod.def
  return def.check === 'string_format' ? `format:${def.format}` : def.check
}

/** Returns `undefined` when the schema has no custom check messages, so the form spec stays unchanged. */
export function getCheckMessages(schema: ZodObject<Record<string, ZodType>>): CheckMessages | undefined {
  const result: CheckMessages = {}
  for (const [name, field] of Object.entries(schema.shape)) {
    for (const check of checksOf(unwrap(field))) {
      let message: unknown
      try {
        // Message functions that need the issue can't be sent, they stay on the server
        message = check._zod.def.error?.()
      }
      catch {}
      if (typeof message === 'string') {
        result[name] ??= {}
        result[name][checkKey(check)] = message
      }
    }
  }
  return Object.keys(result).length ? result : undefined
}

export function applyCheckMessages(schema: ZodObject<Record<string, ZodType>>, messages: CheckMessages | undefined) {
  for (const [name, fieldMessages] of Object.entries(messages ?? {})) {
    const field = schema.shape[name]
    if (!field)
      continue
    for (const check of checksOf(unwrap(field))) {
      const message = fieldMessages[checkKey(check)]
      if (message) {
        check._zod.def.error = () => message
      }
    }
  }
}
