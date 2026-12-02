import type { ZodObject, ZodType } from 'zod'
import { ZodDefault, ZodNullable, ZodOptional } from 'zod'

export function mapZodCheckToRules(check: any): Record<string, unknown> {
  switch (check.kind) {
    case 'min':
      return { minLength: check.value }
    case 'max':
      return { maxLength: check.value }
    case 'email':
      return { isEmail: true }
    case 'url':
      return { isUrl: true }
      // Add more mappings for other Zod checks as needed
    default:
      return {}
  }
}

export function unwrapZodType(zodType: ZodType): {
  innerType: ZodType
  isOptional: boolean
  defaultValue?: unknown
} {
  let currentType = zodType
  let isOptional = false
  let defaultValue: unknown

  while (currentType) {
    if (currentType instanceof ZodOptional || currentType instanceof ZodNullable) {
      currentType = currentType.unwrap() as ZodType
      isOptional = true
    }
    else if (currentType instanceof ZodDefault) {
      isOptional = true
      const val = currentType.def.defaultValue
      defaultValue = typeof val === 'function' ? val() : val
      currentType = currentType.unwrap() as ZodType
    }
    else {
      break
    }
  }

  return {
    innerType: currentType,
    isOptional,
    defaultValue,
  }
}

/**
 * Parses form data, turning Zod issues into a 400 error that AutoForm shows on the matching fields.
 * Issues without a field (e.g. an object-level refine without `path`) are shown in the error toast.
 */
export function parseFormData<T>(schema: ZodObject<Record<string, ZodType>>, data: Record<string, unknown>): T {
  const result = schema.safeParse(data)
  if (result.success)
    return result.data as T

  const errors = result.error.issues.map(issue => ({ name: String(issue.path[0] ?? ''), message: issue.message }))
  throw createError({
    statusCode: 400,
    statusMessage: 'Validation Error',
    data: {
      message: errors.map(e => e.name ? `${e.name}: ${e.message}` : e.message).join('; '),
      errors,
    },
  })
}
