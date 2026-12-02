import type { InferSelectModel, SQL, Table } from 'drizzle-orm'
import type { H3Event } from 'h3'
import type { VNode } from 'vue'
import type { ZodObject, ZodType } from 'zod'
import type { AuditGlobalConfig, AuditModelConfig } from './audit'
import type { BaseWhereFn } from './baseWhere'
import type { AdminDbType } from './db'
import type { CustomFilter, FilterType } from './filter'
import type { FieldSpec, Option } from './form'
import type { TableMetadata } from './metadata'
import type { AutoadminRolesConfig } from './roleAccess'
import { getLabelColumnFromColumns } from '#layers/autoadmin/utils/autoadmin'
import { createNoSpaceString, toTitleCase } from '#layers/autoadmin/utils/string'
import { defu } from 'defu'
import { eq, getTableColumns, getTableName } from 'drizzle-orm'
import { createInsertSchema } from 'drizzle-zod'
import { getAuditConfig, configureAudit as setAuditConfig } from './audit'
import { jsonResourceKeyFromAuditModelKey } from './jsonAudit'
import { useJsonResourceRegistry } from './jsonResourceRegistry'
import { assertValidListOrdering } from './listOrdering'
import { getTableMetadata } from './metadata'
import { normalizeAutoadminRolesInput } from './roleHelpers'

/** List/view options for the audit log admin model (create/update/delete stay disabled). */
export type AuditLogUiOptions<T extends Table = Table> = Omit<
  AdminModelOptions<T>,
  'create' | 'update' | 'delete' | 'audit' | 'formFields' | 'schema'
>

/**
 * Audit sink + optional admin UI.
 * Omitting `table` (and `write`) uses AutoAdmin's shipped dialect table.
 * List/view UI registers automatically unless `ui: false`.
 */
export type ConfigureAuditOptions<T extends Table = Table> = AuditGlobalConfig & {
  /**
   * Admin list/view for the audit table.
   * Defaults to `true` when a table is available (default or explicit).
   * Use `false` for headless logging, or an object for `roles` / label / list overrides.
   */
  ui?: boolean | AuditLogUiOptions<T>
}

export interface AutoadminRequestContext {
  event?: H3Event
}

// Represents a column name of table T
export type ColKey<T extends Table> = Extract<keyof T['_']['columns'], string>
// Represents a column name or relation string
type ColField<T extends Table> = ColKey<T> | `${ColKey<T>}.${string}`
// Represent a table column
export type ColOfTable<T extends Table> = T['_']['columns'][ColKey<T>]

export type CustomSelections = Record<string, { sql: SQL, isAggregate?: boolean, label?: string }>
// Represents a simple column name or relation string or a callable function (e.g., 'id', 'preferredLocationId.name', (model: InferSelectModel<T>) => any)
type ListField<T extends Table, C extends CustomSelections> = ColField<T> | ((db: AdminDbType, model: InferSelectModel<T> & { [K in keyof C]?: unknown }) => Promise<any>)
// Represents a sort key for a column or relation string
type SortKey<T extends Table> = ColField<T> | `${ColField<T>}.${string}` | false
// type TableWithColumns<T extends Table = Table> = T & { [K in ColKey<T>]: T['_']['columns'][K] }

export type FieldType = 'text' | 'email' | 'url' | 'number' | 'boolean' | 'date' | 'datetime-local' | 'select' | 'json' | 'file' | 'blob' | 'image' | 'textarea' | 'rich-text' | 'relation' | 'relation-many'

export type FilterFieldDef<T extends Table> = ColKey<T> | {
  field: ColKey<T>
  label?: string
  type?: FilterType
  options?: Option[]
  choicesEndpoint?: string
} | CustomFilter

export type ListFieldDef<T extends Table, C extends CustomSelections = CustomSelections>
  = ListField<T, C>
    | { // Represents a detailed field configuration object
      field: ListField<T, C> // Can be a column/relation string OR a callable function
      label?: string // Optional: custom display label for the field
      type?: FieldType // Optional: type hint (e.g., 'string', 'number', 'boolean', 'date')
      sortKey?: SortKey<T>
      cell?: ({ row }: { row: InferSelectModel<T> }) => string | VNode
    }
export interface ListColumnDef<T extends Table> {
  id?: string
  accessorKey: string
  header?: string
  accessorFn?: (db: AdminDbType, model: InferSelectModel<T>) => Promise<any>
  type?: FieldType
  sortKey?: SortKey<T>
  /** Labelled options from `fields`, so the cell shows the label instead of the stored value */
  options?: { label: string, value: string | number }[]
}

// TODO: Make this configurable - maybe global config?
const defaultLookupColumnName = 'id'

export const aggregateFunctions = ['avg', 'sum', 'min', 'max', 'count'] as const

export interface CreateBeforeHookContext<T extends Table = Table> {
  config: AdminModelConfig<T>
  data: Record<string, any>
}

export interface CreateAfterHookContext<T extends Table = Table> {
  config: AdminModelConfig<T>
  data: Record<string, any>
  validatedData: Record<string, any>
  record: InferSelectModel<T>
}

export interface UpdateBeforeHookContext<T extends Table = Table> {
  config: AdminModelConfig<T>
  lookupValue: string
  data: Record<string, any>
}

export interface UpdateAfterHookContext<T extends Table = Table> {
  config: AdminModelConfig<T>
  lookupValue: string
  data: Record<string, any>
  validatedData: Record<string, any>
  record: InferSelectModel<T>
}

export interface DeleteBeforeHookContext<T extends Table = Table> {
  config: AdminModelConfig<T>
  lookupValue: string
}

export interface DeleteAfterHookContext<T extends Table = Table> {
  config: AdminModelConfig<T>
  lookupValue: string
  record: InferSelectModel<T>
}

export type CrudBeforeHook<TContext = unknown>
  = (db: AdminDbType, ctx: TContext) => Promise<void | Record<string, any>> | void | Record<string, any>

export type CrudAfterHook<TContext = unknown>
  = (db: AdminDbType, ctx: TContext) => Promise<void> | void

interface ListOptions<T extends Table = Table, C extends CustomSelections = CustomSelections> {
  showCreateButton: boolean
  enableSearch: boolean
  enableSort: boolean
  enableFilter: boolean
  searchPlaceholder?: string
  searchFields: ColField<T>[]
  customSelections?: C
  aggregates?: Record<string, { function: (typeof aggregateFunctions)[number], column: ColKey<T> | ColOfTable<T>, label?: string }>
  bulkActions: {
    label: string
    icon?: string
    action: (db: AdminDbType, rowIds: string[] | number[]) => Promise<{ message?: string, refresh?: boolean }>
  }[]
  title?: string
  endpoint?: string
  filterFields?: FilterFieldDef<T>[]
  fields?: Array<ListFieldDef<T, C>>
  /** Default ordering by column (format: `columnName:asc` or `columnName:desc`). */
  defaultOrdering?: string
  // Do not allow both fields and columns to be set at the same time
}

export interface CreateOptions<T extends Table = Table> {
  enabled: boolean // added by staticDefaultOptions
  endpoint?: string
  route?: {
    name: string
    params?: {
      modelKey: string
    }
  }
  schema: ZodObject<Record<string, ZodType>> // added by generateDefaultOptions
  warnOnUnsavedChanges: boolean
  formFields?: (ColKey<T> | FieldSpec)[]
  before?: CrudBeforeHook<CreateBeforeHookContext<T>>
  after?: CrudAfterHook<CreateAfterHookContext<T>>
}

export interface UpdateOptions<T extends Table = Table> {
  enabled: boolean // added by staticDefaultOptions
  endpoint?: string
  // showDeleteButton: boolean
  route?: {
    name: string
    params?: {
      modelKey: string
    }
  }
  schema: ZodObject<Record<string, ZodType>> // added by generateDefaultOptions
  warnOnUnsavedChanges: boolean
  formFields?: (ColKey<T> | FieldSpec)[]
  where?: ActionWhereFn<T>
  before?: CrudBeforeHook<UpdateBeforeHookContext<T>>
  after?: CrudAfterHook<UpdateAfterHookContext<T>>
}

/**
 * Rows an action is allowed on, as a Drizzle condition. The list hides the action's button on other rows,
 * and the server refuses the action on them.
 */
export type ActionWhereFn<T extends Table = Table> = (
  db: AdminDbType,
  ctx: { config: AdminModelConfig<T>, event?: H3Event },
) => Promise<SQL | undefined> | SQL | undefined

export interface DeleteOptions<T extends Table = Table> {
  enabled: boolean // added by staticDefaultOptions
  endpoint?: string
  where?: ActionWhereFn<T>
  before?: CrudBeforeHook<DeleteBeforeHookContext<T>>
  after?: CrudAfterHook<DeleteAfterHookContext<T>>
}

/** AdminModelOptions is the options passed to the register function */
export interface AdminModelOptions<T extends Table = Table, C extends CustomSelections = CustomSelections> {
  /** A unique identifier for the model. If not provided, the table name will be used. Must not contain any space characters. */
  key?: string
  label?: string
  icon?: string
  /** Example: { slug: ["title", "date"] } */
  slugFields?: Partial<Record<ColKey<T>, ColKey<T>[]>>
  /** Slugs that cannot be used as-is (case-insensitive). A reserved slug gets a suffix like a taken one. Example: ["admin", "new"] */
  reservedSlugs?: string[]
  enableIndex?: boolean
  labelColumnName?: ColKey<T>
  lookupColumnName?: ColKey<T>
  /** An integer column used for drag-and-drop ordering. When set, the list view enables drag-drop reordering and defaults to sorting by this field ascending. */
  sortField?: ColKey<T>
  /**
   * Display order in the sidebar and dashboard index. Lower numbers come first.
   * Models without an explicit `order` are treated as `0`; use a negative number to
   * float to the top or a positive one to push down. Ties preserve registration order.
   */
  order?: number
  // searchFields?: ColKey<T>[]
  list?: Partial<ListOptions<T, C>>
  create?: Partial<CreateOptions<T>>
  update?: Partial<UpdateOptions<T>>
  delete?: Partial<DeleteOptions<T>>
  m2m?: Record<string, Table>
  o2m?: Record<string, Table>
  fields?: Omit<FieldSpec, 'type'>[] & { name: ColKey<T> | `___${string}___${string}Id`, type?: FieldType }[]
  warnOnUnsavedChanges?: boolean
  formFields?: (ColKey<T> | FieldSpec)[]
  /** Validation schema for both create and update forms. `create.schema` / `update.schema` take precedence. */
  schema?: ZodObject<Record<string, ZodType>>
  /**
   * Role allowlists: `string[]` or `{ full?: string[], list?: string[], view?: string[], create?: string[], update?: string[], delete?: string[] }`.
   */
  roles?: string[] | AutoadminRolesConfig
  /**
   * Persistent row filter (Drizzle `SQL`) AND-ed onto list, detail, update, delete, bulk-delete, and reorder.
   * Example: [eq(posts.status, 'published')]
   */
  baseWhere?: BaseWhereFn<T>
  /**
   * Audit logging for this model. Requires `configureAudit` (table is auto-resolved
   * unless you pass a custom `write`).
   * - Omit to inherit `configureAudit({ enabled: true })`
   * - `true` / `{ excludeFields }` to enable (or override field lists)
   * - `false` / `{ enabled: false }` to opt out when auditing is global
   */
  audit?: AuditModelConfig
  /**
   * Public URL for a record.
   * Return a path or absolute URL; omit / return empty to hide the button.
   * Return `{ url, label }` to rename the button for that record (e.g. "Preview" for drafts).
   */
  getAbsoluteUrl?: (record: InferSelectModel<T>) => AbsoluteUrl | null | undefined
}

// AdminModelConfig is the config available in the registry after processing AdminModelOptions
export interface AdminModelConfig<T extends Table = Table, C extends CustomSelections = CustomSelections> {
  // model: TableWithColumns<T>
  model: T
  key: string
  label: string
  icon?: string
  enableIndex: boolean
  labelColumnName: ColKey<T>
  lookupColumnName: ColKey<T>
  lookupColumn: T['_']['columns'][ColKey<T>]
  sortField?: string
  order: number
  list: ListOptions<T, C>
  create: CreateOptions<T>
  update: UpdateOptions<T>
  delete: DeleteOptions<T>
  m2m?: Record<string, Table>
  o2m?: Record<string, Table>
  fields?: FieldSpec[] & { name: ColKey<T>, type: FieldType }[]
  warnOnUnsavedChanges: boolean
  // store
  columns: ReturnType<typeof getTableColumns<T>>
  metadata: TableMetadata
  apiPrefix: string
  slugFields?: Partial<Record<ColKey<T>, ColKey<T>[]>>
  reservedSlugs?: string[]
  /** Normalized from `AdminModelOptions.roles` (array → `{ full }`). */
  roles?: AutoadminRolesConfig
  baseWhere?: BaseWhereFn<T>
  /** Resolved from `AdminModelOptions.audit`. */
  audit?: AuditModelConfig
  /** Public URL builder for “View on site” on update forms. */
  getAbsoluteUrl?: (record: InferSelectModel<T>) => AbsoluteUrl | null | undefined
}

/** A public URL, optionally with its own button label. */
export type AbsoluteUrl = string | { url: string, label?: string }

/** Resolve `getAbsoluteUrl` for a record; undefined hides the button. */
export function resolveAbsoluteUrl<T extends Table>(
  cfg: Pick<AdminModelConfig<T>, 'getAbsoluteUrl'>,
  record: InferSelectModel<T>,
): { url: string, label?: string } | undefined {
  const result = cfg.getAbsoluteUrl?.(record)
  if (!result) {
    return undefined
  }
  if (typeof result === 'string') {
    return { url: result }
  }
  return result.url ? result : undefined
}

function getStaticDefaultOptions() {
  return {
    enableIndex: true,
    lookupColumnName: defaultLookupColumnName,
    list: {
      enableSort: true,
      enableFilter: true,
      showCreateButton: true,
      enableSearch: true,
      searchPlaceholder: 'Search ...',
      bulkActions: [],
    },
    update: {
      enabled: true,
    // showDeleteButton: true,
    },
    delete: { enabled: true },
    create: { enabled: true },
    fields: undefined,
    warnOnUnsavedChanges: false,
  }
}

function generateDefaultOptions<T extends Table, C extends CustomSelections = CustomSelections>(model: T, label: string, key: string, apiPrefix: string, opts: AdminModelOptions<T, C>) {
  const dct = defu(getStaticDefaultOptions(), {
    list: {
      title: toTitleCase(label),
      endpoint: `${apiPrefix}/${key}`,
    },
    update: { route: opts.update?.route ?? { name: 'autoadmin-update', params: { modelKey: key } } },
    create: { route: opts.create?.route ?? { name: 'autoadmin-create', params: { modelKey: key } } },
    delete: { endpoint: `${apiPrefix}/${key}` },
  }) as unknown as AdminModelConfig<T, C>
  if ((typeof opts.list?.enableSearch === 'undefined' || opts.list?.enableSearch === true) && !opts.list?.searchFields) {
    dct.list.searchFields = [opts.labelColumnName || dct.labelColumnName]
  }
  else if (!opts.list?.searchFields) {
    dct.list.searchFields = []
  }
  if (!opts.create?.schema) {
    dct.create.schema = opts.schema ?? createInsertSchema(model)
  }
  if (!opts.update?.schema) {
    dct.update.schema = opts.schema ?? createInsertSchema(model)
  }
  dct.warnOnUnsavedChanges = opts.warnOnUnsavedChanges ?? dct.warnOnUnsavedChanges
  dct.create.warnOnUnsavedChanges = opts.create?.warnOnUnsavedChanges ?? dct.warnOnUnsavedChanges
  dct.update.warnOnUnsavedChanges = opts.update?.warnOnUnsavedChanges ?? dct.warnOnUnsavedChanges
  dct.create.formFields = opts.create?.formFields ?? opts.formFields
  dct.update.formFields = opts.update?.formFields ?? opts.formFields
  return dct
}

// Registry maintains state across the application
// TODO May be use memory storage instead of globalThis
function getRegistry(): Map<string, AdminModelConfig<Table, CustomSelections>> {
  // @ts-expect-error - globalThis is not typed
  if (!globalThis.autoadminRegistry) {
    // @ts-expect-error - globalThis is not typed
    globalThis.autoadminRegistry = new Map()
  }
  // @ts-expect-error - globalThis is not typed
  return globalThis.autoadminRegistry as Map<string, AdminModelConfig>
}

export function useAdminRegistry() {
  const registry = getRegistry()
  const config = useRuntimeConfig()
  const apiPrefix = config.public.autoadmin.apiPrefix

  function configure<T extends Table, C extends CustomSelections = CustomSelections>(
    model: T,
    opts: AdminModelOptions<T, C> = {},
  ) {
    const key = opts.key ? createNoSpaceString(opts.key) : getTableName(model)
    const label = opts.label ?? toTitleCase(key)

    const columns = getTableColumns(model)
    if (!opts.labelColumnName) {
      opts.labelColumnName = getLabelColumnFromColumns(columns) as ColKey<T>
    }

    const cfg = defu(
      opts,
      generateDefaultOptions(model, label, key, apiPrefix, opts),
      { model, key, label },
    ) as AdminModelConfig<T, C>

    cfg.columns = columns
    cfg.apiPrefix = apiPrefix

    const lookupColumnName = cfg.lookupColumnName
    // Validate that lookupColumnName exists on the model's columns
    const lookupColumn = cfg.columns[lookupColumnName]
    if (!lookupColumn) {
      if (lookupColumnName === defaultLookupColumnName) {
        throw new Error(
          `The default lookup field "${lookupColumnName}" does not exist on the table "${getTableName(model)}". Pass a different "lookupColumnName" value during registration. Available columns: ${Object.keys(cfg.columns).join(', ')}`,
        )
      }
      else {
        throw new Error(
          `Invalid lookupColumnName "${lookupColumnName}" provided for model "${label}". Field does not exist on the table. Available columns: ${Object.keys(cfg.columns).join(', ')}`,
        )
      }
    }
    // Check if lookupColumnName is either primary or unique
    if (!lookupColumn.primary && !lookupColumn.isUnique) {
      throw new Error(
        `The lookup field "${lookupColumnName}" is not a primary or unique column on the table "${getTableName(model)}". Pass a different "lookupColumnName" value during registration.`,
      )
    }

    cfg.lookupColumn = cfg.columns[lookupColumnName] as T['_']['columns'][ColKey<T>]

    if (cfg.sortField) {
      const sortFieldColumn = cfg.columns[cfg.sortField]
      if (!sortFieldColumn) {
        throw new Error(
          `Invalid sortField "${cfg.sortField}" provided for model "${label}". Field does not exist on the table. Available columns: ${Object.keys(cfg.columns).join(', ')}`,
        )
      }
    }

    if (cfg.list.defaultOrdering) {
      if (cfg.sortField) {
        throw new Error(
          `Model "${label}": list.defaultOrdering cannot be used together with sortField (drag-drop ordering).`,
        )
      }
      assertValidListOrdering(cfg.list.defaultOrdering, `list.defaultOrdering for model "${label}"`)
    }

    cfg.metadata = getTableMetadata(cfg.columns)
    cfg.roles = normalizeAutoadminRolesInput(opts.roles)
    cfg.baseWhere = opts.baseWhere
    cfg.audit = opts.audit
    cfg.getAbsoluteUrl = opts.getAbsoluteUrl
    cfg.order = opts.order ?? 0
    return cfg
  }

  function register<T extends Table, C extends CustomSelections = CustomSelections>(
    model: T,
    opts: AdminModelOptions<T, C> = {},
  ): void {
    if (import.meta.server) {
      const cfg = configure(model, opts)
      registry.set(cfg.key, cfg as unknown as AdminModelConfig<Table, C>)
    }
  }

  /**
   * Register the audit log table as an append-only admin model (list/view only).
   */
  function registerAuditLogModel<T extends Table>(
    model: T,
    opts: AuditLogUiOptions<T> = {},
  ): void {
    register(model, {
      key: opts.key ?? 'audit-logs',
      label: opts.label ?? 'Audit Logs',
      icon: opts.icon ?? 'i-lucide-scroll-text',
      labelColumnName: (opts.labelColumnName ?? 'action') as ColKey<T>,
      order: opts.order ?? 100,
      roles: opts.roles,
      baseWhere: opts.baseWhere,
      list: defu(opts.list, {
        showCreateButton: false,
        enableSort: true,
        defaultOrdering: 'createdAt:desc',
        searchFields: ['modelKey', 'lookupValue', 'actorLabel', 'actorId'] as ColKey<T>[],
        filterFields: [
          'action' as ColKey<T>,
          { field: 'modelKey' as ColKey<T>, label: 'Type' },
          { field: 'actorLabel' as ColKey<T>, label: 'Actor' },
          { field: 'actorRole' as ColKey<T>, label: 'Role' },
          {
            parameterName: 'lookupValue',
            label: 'Lookup',
            type: 'text',
            queryConditions: async (_db, value) => {
              const cols = getTableColumns(model)
              const column = cols.lookupValue
              if (!column) {
                return []
              }
              return [eq(column, value)]
            },
          } satisfies CustomFilter,
          { field: 'createdAt' as ColKey<T>, label: 'Date/time' },
        ] as FilterFieldDef<T>[],
        fields: [
          { field: 'createdAt' as ColKey<T>, label: 'Date/time' },
          {
            field: async function action(_db: AdminDbType, row: InferSelectModel<T>) {
              const raw = String((row as { action?: string }).action ?? '')
              return toTitleCase(raw.replace(/\./g, ' '))
            },
            label: 'Action',
            sortKey: 'action' as ColKey<T>,
          },
          {
            field: async function modelLabel(_db: AdminDbType, row: InferSelectModel<T>) {
              const key = String((row as { modelKey?: string }).modelKey ?? '')
              const jsonKey = jsonResourceKeyFromAuditModelKey(key)
              if (jsonKey !== undefined) {
                return useJsonResourceRegistry().get(jsonKey)?.label ?? toTitleCase(jsonKey.replace(/-/g, ' '))
              }
              const registered = getRegistry().get(key) as AdminModelConfig | undefined
              return registered?.label ?? toTitleCase(key.replace(/-/g, ' '))
            },
            label: 'Type',
            sortKey: 'modelKey' as ColKey<T>,
          },
          'lookupValue' as ColKey<T>,
          { field: 'actorLabel' as ColKey<T>, label: 'Actor' },
          'actorRole' as ColKey<T>,
        ] as ListFieldDef<T>[],
      } as Partial<ListOptions<T>>),
      create: { enabled: false },
      update: { enabled: false },
      delete: { enabled: false },
      fields: opts.fields,
      warnOnUnsavedChanges: false,
    })
  }

  /**
   * Configure the audit sink. Resolves AutoAdmin's shipped table when neither
   * `table` nor `write` is set. Registers the list/view admin UI unless `ui: false`
   * (or when only a custom `write` is used with no table).
   */
  function configureAudit<T extends Table>(config: ConfigureAuditOptions<T>): void {
    const { ui, ...auditConfig } = config
    setAuditConfig(auditConfig)

    const resolved = getAuditConfig()
    if (resolved.table && ui !== false) {
      const uiOpts = typeof ui === 'object' ? ui : {}
      registerAuditLogModel(resolved.table as T, uiOpts)
    }
  }

  /**
   * Ensure `table` is the audit sink and register the list/view UI.
   * Prefer `configureAudit({ enabled: true })` for the common case.
   * Use this when you configured a custom `write` with `ui: false` and only need the admin model.
   */
  function registerAuditLog<T extends Table>(
    model: T,
    opts: AuditLogUiOptions<T> & Pick<AuditGlobalConfig, 'enabled' | 'excludeFields' | 'write' | 'getActor'> = {},
  ): void {
    const { enabled, excludeFields, write, getActor, ...uiOpts } = opts
    const current = getAuditConfig()
    setAuditConfig({
      ...current,
      table: model,
      ...(enabled !== undefined ? { enabled } : {}),
      ...(excludeFields !== undefined ? { excludeFields } : {}),
      ...(write !== undefined ? { write } : {}),
      ...(getActor !== undefined ? { getActor } : {}),
    })
    registerAuditLogModel(model, uiOpts)
  }

  function getModelConfig<T extends Table>(
    key: string,
  ): AdminModelConfig<T> | undefined {
    return registry.get(key) as AdminModelConfig<T> | undefined
  }

  return {
    all: () => Array.from(registry.values()) as AdminModelConfig<Table>[],
    map: () => registry,
    get: getModelConfig,
    configure,
    register,
    configureAudit,
    registerAuditLog,
  }
}
