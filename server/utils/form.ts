import type { AdminModelConfig, FieldType } from '#layers/autoadmin/server/utils/registry'
import type { CheckMessages } from '#layers/autoadmin/utils/zodCheckMessages'
import type { AnyColumn, SQL, Table } from 'drizzle-orm'
import type { H3Event } from 'h3'
import type { ZodObject, ZodType } from 'zod'
import type { SzType } from 'zodex'
import { defu } from 'defu'
import { ZodEnum, ZodNumber, ZodUnion } from 'zod'
import { colKey } from './drizzle'
import { getPrimaryKeyColumn } from './relation'
import { mapZodCheckToRules, unwrapZodType } from './zod'

interface Rules {
  min?: number
  max?: number
  [key: string]: unknown
}
export type Option = string | number | { label?: string, value: string | number, count?: number }

/**
 * A condition on another field's current value in the form, for `disabledWhen`
 * and `hiddenWhen`. Every key given must hold. Empty means undefined, null, ''
 * or [].
 */
export interface FieldCondition {
  /** The other field's name */
  field: string
  /** Holds when the value is one of these */
  in?: unknown[]
  /** Holds when the value is none of these */
  notIn?: unknown[]
  /** true: holds when the value is empty; false: when it is not */
  empty?: boolean
}

/** Narrows and orders a relation field's dropdown choices, in forms and list filters. Server-only. */
export interface RelationChoices {
  /** Extra condition on the related table, e.g. `eq(authors.active, true)`. */
  where?: SQL | ((ctx: { event: H3Event }) => SQL | undefined | Promise<SQL | undefined>)
  /** Order of the choices, e.g. `asc(authors.name)`. Defaults to newest first. */
  orderBy?: SQL | AnyColumn | (SQL | AnyColumn)[]
}

export interface FieldSpec {
  name: string
  label?: string
  type: FieldType
  required?: boolean
  rules?: Rules
  options?: Option[]
  defaultValue?: unknown
  /** Attributes for the field wrapper (UFormField), mainly its width in the form, e.g. `{ class: 'md:w-1/2' }`. */
  fieldAttrs?: Record<string, any>
  /** Attributes and props for the input component (UInput, USelectMenu, the rich text editor, …), e.g. `placeholder`. */
  inputAttrs?: Record<string, any>
  /** 'relation-many' fields only: list the selected items one per line below the dropdown. */
  selectedList?: boolean
  help?: string
  hint?: string
  description?: string
  /** Show the current value without letting the admin change it. Supported for 'file' and 'image' fields. */
  readonly?: boolean
  /** Disables the field while the condition holds. Its value is kept and still submitted. */
  disabledWhen?: FieldCondition
  /** Disables the field in these form modes, e.g. ['create'] to allow editing only after creation. */
  disabledOn?: ('create' | 'update')[]
  /** Hides the field while the condition holds. Its value is kept and still submitted. */
  hiddenWhen?: FieldCondition
  /** Configuration for file/image upload fields. Only applicable when type is 'file' or 'image' */
  fileConfig?: {
    /** Accept is a list of file extensions, e.g. ['.jpg', '.jpeg', '.png', '.svg'] */
    accept?: `.${string}`[]
    /** Prefix is a path that will be added used to store the file in the object storage bucket, e.g. 'uploads/' */
    prefix?: string
    /** Max size is the maximum size of the file in bytes, e.g. 1024 * 1024 for 1MB */
    maxSize?: number
    /** Set by AutoAdmin in form specs and sent with uploads, so the server can find this field. `json:<key>` for JSON resources. */
    modelKey?: string
  }
  /** Relation fields only: limit and order the dropdown choices. Never sent to the browser. */
  choices?: RelationChoices
  /** Configuration for relation fields, automatically generated */
  relationConfig?: {
    /** The endpoint to fetch the choices for the relation */
    choicesEndpoint?: string
    /** The key of the related model */
    relatedConfigKey?: string
    /** Whether to enable the create button for the relation */
    enableCreate?: boolean
    /** Whether to enable the edit button for the relation */
    enableUpdate?: boolean
    /** The name of the foreign column */
    foreignRelatedColumnName?: string
    /** The name of the foreign label column */
    foreignLabelColumnName?: string
    // /** Whether to enable the delete button for the relation */
    // enableDelete?: boolean
    // /** Whether to enable the view button for the relation */
    // enableView?: boolean
    // /** Whether to enable the search button for the relation */
  }
  _defined?: boolean
}
export interface FormSpec<T extends Table = Table> {
  fields: FieldSpec[]
  values?: Record<string, any>
  warnOnUnsavedChanges?: boolean
  labelString?: string
  endpoint?: string
  listTitle?: string
  canList?: boolean
  schema?: SzType
  /** Custom check messages that `schema` loses on the way to the browser. */
  checkMessages?: CheckMessages
  slugFields?: Partial<Record<ColKey<T>, ColKey<T>[]>>
  /** Link to filtered audit log list for this record. */
  historyPath?: {
    name: string
    params: { modelKey: string }
    query: { filters: string }
  }
  /** Public site URL for this record (from `getAbsoluteUrl`). */
  viewOnSiteUrl?: string
  /** Button label for `viewOnSiteUrl`; defaults to "View on site". */
  viewOnSiteLabel?: string
}

export function zodToFormSpec(schema: ZodObject<Record<string, ZodType>>): FormSpec {
  const shape = schema.shape

  const fields: FieldSpec[] = Object.entries(shape).map(([name, zodType]) => {
    const { innerType, isOptional, defaultValue } = unwrapZodType(zodType)

    const definition = innerType.def
    const definitionTypeKey = definition?.type

    let type: FieldType = 'text'
    const rules: Rules = {}
    let options

    switch (definitionTypeKey) {
      case 'string':
        type = 'text'
        break
      case 'number':
        type = 'number'
        if (definition.checks) {
          for (const check of definition.checks) {
            Object.assign(rules, mapZodCheckToRules(check))
          }
        }
        // Check for top-level minValue and maxValue on the innerType object itself,
        // which is where they appear in the provided schema structure.
        if (innerType instanceof ZodNumber) {
          if (innerType.minValue != null) {
            rules.min = innerType.minValue
          }
          if (innerType.maxValue != null) {
            rules.max = innerType.maxValue
          }
        }
        break
      case 'boolean':
        type = 'boolean'
        break
      case 'enum':
        type = 'select'
        if (innerType instanceof ZodEnum) {
          options = innerType.options
        }
        break
      case 'date':
        type = 'date'
        break
      case 'bigint':
        type = 'number' // HTML inputs do not have a 'bigint' type, so 'number' is the closest, separate from number because no min/max
        break
      case 'custom':
        // Drizzle-zod uses a custom type for blobs, which we'll map to 'file'.
        type = 'blob'
        break
      case 'record':
        type = 'json'
        break
      case 'union':
        // If a union contains a record type, it's likely a JSON field from drizzle-zod.
        if (innerType instanceof ZodUnion) {
          if (innerType.options?.some((opt) => {
            return opt._zod.def.type === 'record'
          })) {
            type = 'json'
          }
        }
        break
    }

    return {
      name,
      label: name.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase()),
      type,
      required: !isOptional,
      rules,
      options,
      defaultValue,
    }
  })

  return { fields }
}

/** A field's `options` from `fields`, when at least one has a label. Plain values would only repeat what is stored. */
export function getLabelledOptions(cfg: AdminModelConfig, name: string) {
  const options = cfg.fields?.find(field => field.name === name)?.options
  if (!options?.some(option => typeof option === 'object' && option.label))
    return undefined
  return options.map(option => typeof option === 'object'
    ? { label: option.label ?? String(option.value), value: option.value }
    : { label: String(option), value: option })
}

export function useDefinedFields(spec: FormSpec, cfg: AdminModelConfig) {
  let definedFieldSpecs: FieldSpec[] = []
  if (cfg.update.formFields) {
    definedFieldSpecs = cfg.update.formFields.map((field) => {
      if (typeof field === 'string') {
        const fieldSpec = spec.fields.find(f => f.name === field)
        if (fieldSpec) {
          return { ...fieldSpec, _defined: true }
        }
      }
      else if (typeof field === 'object' && field !== null && 'name' in field) {
        const fieldSpec = spec.fields.find(f => f.name === field.name)
        if (fieldSpec) {
          return { ...defu(field, fieldSpec), _defined: true }
        }
      }
      throw createError({
        statusCode: 500,
        statusMessage: `Invalid form field: ${typeof field === 'object' && 'name' in field ? field.name : field}`,
      })
    })
    // Also add the fields with type 'relation-many' that are not in the cfg.update.formFields but are in the spec.fields and are not already in the definedFieldSpecs
    const relationManyFields = spec.fields.filter(f => f.type === 'relation-many' && !definedFieldSpecs.some(df => df.name === f.name))
    definedFieldSpecs = [...definedFieldSpecs, ...relationManyFields]
  }
  else {
    definedFieldSpecs = spec.fields
  }
  if (typeof cfg.fields !== 'undefined') {
    definedFieldSpecs = definedFieldSpecs.map((field) => {
      const fieldSpec = cfg.fields!.find(f => f.name === field.name)
      if (fieldSpec) {
        return { ...defu(fieldSpec, field), _defined: true }
      }
      return field
    })
  }
  if (cfg.o2m || cfg.m2m) {
    // If the primary key is not in the form fields, add it to the end of the form fields for o2m/m2m relations
    const pkColumnName = colKey(getPrimaryKeyColumn(cfg.model))
    if (!definedFieldSpecs.some(f => f.name === pkColumnName)) {
      const pkFieldSpec = spec.fields.find(f => f.name === pkColumnName)
      // TODO: Check for bug:
      //       useDefinedFields mutates shared spec.fields
      // Lines:
      //       spec.fields = definedFieldSpecs
      // When cfg.o2m or cfg.m2m is set and the PK is missing from form fields, spec.fields is reassigned to the narrowed definedFieldSpecs. Any caller still holding a reference to spec sees a truncated field list. This can drop hidden/computed fields from the spec.
      // Reproduce: Register a model with O2M/M2M relations and custom hidden form fields not in the defined field list; observe missing fields in the response.
      spec.fields = definedFieldSpecs
      if (pkFieldSpec) {
        definedFieldSpecs.push(pkFieldSpec)
      }
    }
  }
  // `choices` holds server-side SQL and functions
  return definedFieldSpecs.map(({ choices: _choices, ...field }) => field)
}

export const uploadFieldTypes: FieldType[] = ['image', 'file', 'rich-text']

/** Tells the upload fields of a form which model they belong to, for `checkFileUpload`. */
export function addUploadModelKey(fields: FieldSpec[], modelKey: string): FieldSpec[] {
  return fields.map(field => uploadFieldTypes.includes(field.type)
    ? { ...field, fileConfig: { ...field.fileConfig, modelKey } }
    : field)
}

/** Field overrides for JSON admin. */
export interface JsonFormFieldSource {
  fields?: FieldSpec[]
  create?: { formFields?: (string | FieldSpec)[] }
  update?: { formFields?: (string | FieldSpec)[] }
}

export function useDefinedFieldsJson(spec: FormSpec, source: JsonFormFieldSource, mode: 'create' | 'update'): FieldSpec[] {
  const formFields = mode === 'create'
    ? source.create?.formFields
    : source.update?.formFields

  let definedFieldSpecs: FieldSpec[] = []
  if (formFields?.length) {
    definedFieldSpecs = formFields.map((field) => {
      if (typeof field === 'string') {
        const fieldSpec = spec.fields.find(f => f.name === field)
        if (fieldSpec) {
          return { ...fieldSpec, _defined: true }
        }
      }
      else if (typeof field === 'object' && field !== null && 'name' in field) {
        const fieldSpec = spec.fields.find(f => f.name === field.name)
        if (fieldSpec) {
          return { ...defu(field, fieldSpec), _defined: true }
        }
      }
      throw createError({
        statusCode: 500,
        statusMessage: `Invalid JSON form field: ${typeof field === 'object' && field !== null && 'name' in field ? (field as FieldSpec).name : field}`,
      })
    })
  }
  else {
    definedFieldSpecs = spec.fields
  }
  if (typeof source.fields !== 'undefined') {
    definedFieldSpecs = definedFieldSpecs.map((field) => {
      const fieldSpec = source.fields!.find(f => f.name === field.name)
      if (fieldSpec) {
        return { ...defu(fieldSpec, field), _defined: true }
      }
      return field
    })
  }
  return definedFieldSpecs
}
