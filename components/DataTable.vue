<script setup lang="ts">
import type { FilterSpec } from '#layers/autoadmin/server/utils/filter'
import type { TableColumn } from '#ui/types'
import type { Column, HeaderContext, Row, Table } from '@tanstack/vue-table'
import type { PropType, VNode } from 'vue'
import DeleteModal from '#layers/autoadmin/components/DeleteModal.vue'
import { getAdminTitle } from '#layers/autoadmin/utils/autoadmin'
import { getErrorMessageFromError } from '#layers/autoadmin/utils/form'
import { getFileNameFromUrl } from '#layers/autoadmin/utils/string'
import { useRouteQuery } from '@vueuse/router'
import { h, resolveComponent } from 'vue'
import { useAdminClient } from '../composables/adminClient'
import { useReorder } from '../composables/useReorder'

const props = withDefaults(defineProps<{
  /** When set, list and bulk-delete use this base (e.g. `/api/autoadmin/json`) instead of `public.autoadmin.apiPrefix`. */
  listApiBaseOverride?: string
  /** Route name for this list (default `autoadmin-list`; use `jsonadmin-array-list` for GitHub JSON arrays). */
  listRouteName?: string
  /** Back path for this list (default `autoadmin-index`). */
  backPath?: { name: string, params?: Record<string, string> }
  /** Back text for this list (default `Home`). */
  backText?: string
}>(), {
  listRouteName: 'autoadmin-list',
  backPath: () => ({ name: 'autoadmin-index' }),
  backText: 'Back',
})
const UButton = resolveComponent('UButton')
const UCheckbox = resolveComponent('UCheckbox')

type T = Record<string, any>

interface ListApiResponse {
  results: T[]
  pagination: {
    count: number
    size: number
    page: number
    pages: number
  }
  aggregates?: {
    [key: string]: {
      label: string
      value: number
    }
  }
  filters?: FilterSpec[]
  spec: {
    endpoint: string
    updatePage?: { name: string, params: { modelKey: string } }
    detailPage?: { name: string, params: { modelKey: string } }
    createPage?: { name: string, params: { modelKey: string } }
    deleteEndpoint?: string
    title: string
    // API return header as string, and an optional sortKey
    columns?: Array<TableColumn<T> & { header: string, sortKey?: string }>
    lookupColumnName: string
    enableDelete: boolean
    enableSearch: boolean
    bulkActions: { label: string, icon?: string }[]
    enableSort: boolean
    searchPlaceholder: string
    searchFields: string[]
    showCreateButton: boolean
    sortField?: string
  }
}

const filters = true
const table = useTemplateRef<{ tableApi: Table<T> } | undefined>('table')
const defaultActions = ['edit', 'delete']

const config = useRuntimeConfig()
const apiPrefix = config.public.autoadmin.apiPrefix
const modelKey = (useRoute().params.modelKey as string).replace(/\/$/, '')

const route = useRoute()
const router = useRouter()
const listBase = (props.listApiBaseOverride || '').replace(/\/$/, '')
const apiBase = (listBase || String(apiPrefix).replace(/\/$/, ''))
const defaultListPath = router.resolve({ name: props.listRouteName, params: { modelKey } }).fullPath

const sort = useRouteQuery<string | undefined, { id: string, desc: boolean }[]>('sort', '', {
  route,
  router,
  mode: 'push',
  transform: {
    get(value: string | undefined) {
      if (!value) {
        return []
      }

      const [column, direction] = value.split(':')
      if (column) {
        return [{
          id: column,
          desc: direction === 'desc',
        }]
      }
      return []
    },
    set(value) {
      if (!value?.length) {
        return undefined
      }
      return `${value[0]!.id}:${value[0]!.desc ? 'desc' : 'asc'}`
    },
  },
})

const paginationConfig = config.public?.pagination
const defaultSize = (paginationConfig && typeof paginationConfig === 'object' && 'defaultSize' in paginationConfig && typeof paginationConfig.defaultSize === 'number' ? paginationConfig.defaultSize : 20)
const size = useRouteQuery('size', defaultSize, { route, router, transform: Number, mode: 'push' })

const filterQuery = useRouteQuery('filters', '', {
  route,
  router,
  transform: {
    get(value: string) {
      if (!value) {
        return {}
      }

      return Object.fromEntries(value.split(';').map((item) => {
        const idx = item.indexOf(':')
        if (idx === -1)
          return [item, '']
        return [item.slice(0, idx), item.slice(idx + 1).replaceAll('%3B', ';')]
      })) as Record<string, string>
    },
    set(value: Record<string, string>) {
      return Object.entries(value).map(([key, val]) => `${key}:${String(val).replaceAll(';', '%3B')}`).join(';')
    },
  },
})

const query = computed(() => ({
  ...((filters ? filterQuery.value : {}) as Record<string, string>),
  ordering: route.query.sort,
  page: route.query.page ?? 1,
  size: size.value,
  search: route.query.q === '' ? undefined : route.query.q,
}))

const endpoint = `${apiBase}/${modelKey}`

const { data, status, error, refresh } = useFetch<ListApiResponse>(endpoint, {
  key: `${apiBase}-${modelKey}-list`,
  query,
  transform: (response: ListApiResponse) => ({
    ...response,
    spec: response?.spec || {},
  }),
})

const spec = computed(() => data.value?.spec || {} as ListApiResponse['spec'])

const title = computed(() => spec.value.title || toTitleCase(modelKey))

const pageActions = computed(() => {
  const actions: { label: string, icon?: string, color?: string, variant?: string, to?: { name: string, params: { modelKey: string } } }[] = []

  if (spec.value.showCreateButton) {
    actions.push({
      label: 'Add New',
      icon: 'i-lucide-plus',
      color: 'neutral',
      variant: 'solid',
      to: spec.value.createPage ?? { name: 'autoadmin-create', params: { modelKey } },
    })
  }
  return actions
})

const toast = useToast()

async function refreshAfterDeletion() {
  await refresh()

  if (error.value?.statusCode === 404 && Number(route.query.page ?? 1) > 1) {
    router.push({
      query: {
        ...route.query,
        page: Number(route.query.page ?? 1) - 1,
      },
    })
  }
}

async function bulkDelete({ rowLookups }: { rowLookups: string[] }) {
  try {
    await $fetch(`${apiBase}/bulk-delete`, {
      method: 'POST',
      body: {
        modelKey,
        rowLookups,
      },
    })
    toast.add({
      title: 'Success',
      description: 'Deleted successfully',
      color: 'success',
    })
    await refreshAfterDeletion()
  }
  catch (err: any) {
    toast.add({
      title: 'Error',
      description: getErrorMessageFromError(err) || 'Failed to delete',
      color: 'error',
    })
  }
}

async function genericBulkAction({ action, rowLookups }: { action: string, rowLookups: string[] }) {
  try {
    const response = await $fetch<{ message: string, refresh?: boolean }>(`${apiPrefix}/bulk-actions`, {
      method: 'POST',
      body: {
        modelKey,
        rowLookups,
        action,
      },
    })
    toast.add({
      title: 'Success',
      description: response.message || 'Action performed successfully',
      color: 'success',
    })
    if (response.refresh) {
      await refreshAfterDeletion()
    }
  }
  catch (err: any) {
    toast.add({
      title: 'Error',
      description: getErrorMessageFromError(err) || 'Failed to perform action',
      color: 'error',
    })
  }
}

const bulkActions = computed(() => {
  const actions: { label: string, icon?: string, action: (props: { action: string, rowLookups: string[], rows: Row<T>[] }) => Promise<void> }[] = []

  if (spec.value.enableDelete) {
    actions.push({
      label: 'Delete',
      icon: 'i-lucide-trash',
      action: bulkDelete,
    })
  }
  if (spec.value.bulkActions.length) {
    const userDefinedActions = spec.value.bulkActions.map(action => ({
      label: action.label,
      icon: action.icon,
      action: genericBulkAction,
    }))
    actions.push(...userDefinedActions)
  }
  return actions
})

function getHeader(column: Column<T>, label?: string, sortKey?: string) {
  const isSorted = column.getIsSorted()

  if (spec.value.enableSort && sortKey) {
    return h(UButton, {
      'color': 'neutral',
      'variant': 'ghost',
      label,
      'icon': isSorted
        ? isSorted === 'asc'
          ? 'i-lucide-arrow-up-narrow-wide'
          : 'i-lucide-arrow-down-wide-narrow'
        : 'i-lucide-arrow-up-down',
      'class': '-mx-2.5',
      'aria-label': `Sort by ${label}`,
      'onClick': () => {
        // Cycle through: no sort → asc → desc → no sort
        if (!isSorted) {
          column.toggleSorting(false) // asc
        }
        else if (isSorted === 'asc') {
          column.toggleSorting(true) // desc
        }
        else {
          column.clearSorting() // no sort
        }
      },
    })
  }
  else {
    return label
  }
}

// Drag-drop reordering + cross-page move actions
const tableWrapper = useTemplateRef<HTMLElement>('tableWrapper')
const { isDragEnabled, isMoving, onDragStart, onDragOver, onDragEnter, onDragEnd, onDrop, getMoveActions } = useReorder({
  sortField: computed(() => spec.value.sortField),
  rows: computed(() => data.value?.results),
  lookupColumnName: computed(() => spec.value.lookupColumnName),
  wrapperRef: tableWrapper,
  currentPage: computed(() => data.value?.pagination?.page ?? 1),
  totalPages: computed(() => data.value?.pagination?.pages ?? 1),
  pageSize: computed(() => data.value?.pagination?.size ?? defaultSize),
  apiPrefix: apiBase,
  modelKey,
  onReordered: () => refresh(),
})

const UIcon = resolveComponent('UIcon')

const hasLeadingCol = computed(() => isDragEnabled.value || bulkActions.value.length > 0)

function computeColumns() {
  const tableColumns = spec.value.columns
  if (!tableColumns) {
    return []
  }
  const parsedColumns = tableColumns.map(col => ({
    ...col,
    header: ({ column }: { column: Column<T> }) => getHeader(column, col.header as string, col.sortKey),
  })) as unknown as (TableColumn<T> & { header?: (props: HeaderContext<T, unknown>) => any })[]

  if (spec.value.updatePage || spec.value.detailPage || spec.value.deleteEndpoint) {
    parsedColumns!.push({
      id: 'actions',
    })
  }

  if (hasLeadingCol.value) {
    const hasBulk = bulkActions.value.length > 0
    parsedColumns!.unshift({
      id: 'row-handle',
      header: hasBulk
        ? ({ table }: { table: Table<T> }) => h(UCheckbox, {
            'color': 'neutral',
            'class': isDragEnabled.value ? 'pl-6' : undefined,
            'modelValue': table.getIsSomePageRowsSelected() ? 'indeterminate' : table.getIsAllPageRowsSelected(),
            'onUpdate:modelValue': (value: boolean | 'indeterminate') => table.toggleAllPageRowsSelected(!!value),
            'aria-label': 'Select all',
          })
        : undefined,
      enableSorting: false,
      enableHiding: false,
    })
  }

  return parsedColumns
}

const computedColumns = computed(() => computeColumns())

function getOptionLabel(options: { label: string, value: string | number }[], value: unknown) {
  return options.find(option => String(option.value) === String(value))?.label ?? value
}

// Keep error for display in template instead of throwing
if (error.value) {
  console.error(error.value)
}

const baseTitle = getAdminTitle()

useHead({
  title: computed(() => `${title.value} | ${baseTitle}`),
})

// TODO: Emit this maybe
async function deleteObj(id: string) {
  if (!spec.value.deleteEndpoint) {
    throw new Error('Delete endpoint not provided')
  }
  await $fetch(`${spec.value.deleteEndpoint}/${id}`, {
    method: 'DELETE',
  })
}

const deleteModal = useOverlay().create(DeleteModal)

async function handleDelete(id: string) {
  const doDelete = async () => {
    try {
      await deleteObj(id)
      // Refresh the data to get updated list
      await refreshAfterDeletion()
      useToast().add({
        title: 'Success',
        description: 'Deleted successfully',
        color: 'success',
      })
    }
    catch (err: any) {
      useToast().add({
        title: 'Error',
        description: getErrorMessageFromError(err) || 'Failed to delete',
        color: 'error',
      })
    }
    finally {
      deleteModal.close()
    }
  }

  deleteModal.open({
    onConfirm: doDelete,
  })
}

const selectedRows = computed(() => table.value?.tableApi?.getFilteredSelectedRowModel().rows ?? [])

const bulkAction = ref<string | undefined>(undefined)

async function performBulkAction() {
  const actionValue = bulkAction.value
  if (actionValue) {
    const rows = selectedRows.value
    const rowLookups = rows.map(row => row.original[spec.value.lookupColumnName])
    await bulkActions.value.find(action => action.label === actionValue)?.action?.({ action: actionValue, rowLookups, rows })
    bulkAction.value = undefined
  }
}

const modelCfg = useAdminClient().get(modelKey)
// find fields with cell in modelCfg?.list.fields and get the accessorKey and prepare a dict with accessorKey as key and cell as value
const cellFunctions = modelCfg?.list?.fields?.filter(field => typeof field === 'object' && 'cell' in field).reduce((acc, def) => {
  if (typeof def === 'object' && 'cell' in def) {
    let accessorKey: string | undefined
    if (typeof def.field === 'string') {
      if (def.field.includes('.')) {
        accessorKey = def.field.replace('.', '__')
      }
      else {
        accessorKey = def.field
      }
    }
    else if (typeof def.field === 'function') {
      accessorKey = def.field.name
    }
    if (accessorKey && def.cell) {
      acc[accessorKey] = def.cell
    }
  }
  return acc
}, {} as Record<string, (row: { row: Record<string, any> }) => string | VNode>)

// Helper component to render cell functions
const CellRenderer = defineComponent({
  props: {
    cellFunction: {
      type: Function as PropType<(cell: any) => any>,
      required: true,
    },
    cell: {
      type: Object,
      required: true,
    },
  },
  setup(props) {
    const result = computed(() => props.cellFunction(props.cell))

    return () => {
      const value = result.value

      if (typeof value === 'string') {
        return h('div', { innerHTML: value })
      }
      else if (typeof value === 'object' && value?.__v_isVNode) {
        return value
      }
      else {
        return String(value)
      }
    }
  },
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <slot name="header">
      <div class="flex items-center justify-between">
        <slot name="title">
          <div class="flex items-center gap-2">
            <UTooltip v-if="backPath" :text="backText">
              <UButton
                color="neutral"
                variant="ghost"
                :to="backPath"
              >
                <UIcon name="i-lucide-chevron-left" />
              </UButton>
            </UTooltip>
            <h1 class="text-2xl font-bold">
              {{ title }}
            </h1>
          </div>
        </slot>
        <slot name="actions">
          <div class="flex items-center gap-2">
            <slot name="actions-prepend" />
            <UButton v-for="action in pageActions" :key="action.label" v-bind="action" />
            <slot name="actions-append" />
          </div>
        </slot>
      </div>
    </slot>

    <slot name="filters">
      <div class="flex flex-wrap items-center gap-x-8 gap-y-4">
        <div class="place-self-end">
          <!-- <div class="text-sm text-dimmed mb-1">
            Search {{ title }}
          </div> -->
          <Search v-if="spec.enableSearch" :placeholder="spec.searchPlaceholder" />
        </div>
        <Filters v-if="data?.filters" :filters="data.filters" />
        <!-- Multi-row Actions -->
        <div v-if="selectedRows.length > 0">
          <div class="text-sm mb-1">
            {{ selectedRows.length }} {{ selectedRows.length === 1 ? 'row' : 'rows' }} selected
          </div>
          <div class="flex items-center gap-2">
            <USelect
              v-model="bulkAction"
              highlight
              class="min-w-44"
              color="neutral"
              placeholder="Select an action"
              value-key="label"
              variant="soft"
              :items="bulkActions"
              :ui="{ content: 'min-w-fit' }"
            />
            <UButton v-if="bulkAction" color="neutral" @click="performBulkAction">
              Confirm
            </UButton>
          </div>
        </div>
      </div>
    </slot>

    <slot name="table" :rows="data?.results">
      <UAlert
        v-if="error"
        color="error"
        icon="i-lucide-triangle-alert"
        variant="subtle"
        :title="error.statusMessage || error.message || 'An error occurred while fetching data'"
      />
      <div v-else-if="status === 'pending'">
        <UProgress animation="swing" color="neutral" />
      </div>
      <div
        v-else-if="data && status === 'success'"
        ref="tableWrapper"
        @dragstart="isDragEnabled && onDragStart($event)"
        @dragover="isDragEnabled && onDragOver($event)"
        @dragenter="isDragEnabled && onDragEnter($event)"
        @drop="isDragEnabled && onDrop($event)"
        @dragend="isDragEnabled && onDragEnd()"
      >
        <UTable
          ref="table"
          v-model:sorting="sort"
          :columns="computedColumns"
          :data="data?.results"
          :sorting-options="{
            manualSorting: true,
          }"
          :ui="{ td: 'whitespace-normal py-1 px-4' }"
          @update:sorting="sort = $event ?? []"
        >
          <!-- Dynamic cell templates for all columns except actions -->
          <template
            v-for="column in computedColumns.filter((col: TableColumn<T>) => !['actions', 'row-handle'].includes(col.id ?? ''))"
            :key="column.id"
            #[`${column.id}-cell`]="{ cell: c }"
          >
            <template v-if="cellFunctions && 'accessorKey' in c.column.columnDef && cellFunctions[c.column.columnDef.accessorKey]">
              <CellRenderer
                :cell="c"
                :cell-function="cellFunctions[c.column.columnDef.accessorKey]!"
              />
            </template>
            <template v-else-if="'options' in c.column.columnDef && Array.isArray(c.column.columnDef.options)">
              {{ getOptionLabel(c.column.columnDef.options, c.getValue()) }}
            </template>
            <template v-else-if="'type' in c.column.columnDef">
              <template v-if="c.column.columnDef.type === 'boolean'">
                <span v-if="c.getValue()">Yes</span>
                <span v-else>No</span>
              </template>
              <template v-else-if="c.column.columnDef.type === 'file' && c.getValue()">
                <!-- Open file in new tab -->
                <NuxtLink class="flex items-center underline" target="_blank" :to="c.getValue() as string">
                  <UIcon class="inline-block mr-1" name="i-lucide-file" />
                  <!-- Show file name -->
                  <span class="text-sm">{{ getFileNameFromUrl(c.getValue() as string) }}</span>
                </NuxtLink>
              </template>
              <template v-else-if="c.column.columnDef.type === 'image' && c.getValue()">
                <NuxtLink target="_blank" :to="c.getValue() as string">
                  <img class="w-10 h-10 rounded-md" :src="c.getValue() as string">
                </NuxtLink>
              </template>

              <template v-else-if="c.column.columnDef.type === 'date'">
                <HumanifyDateTime :value="c.getValue() as string" :include-time="false" />
              </template>
              <template v-else-if="c.column.columnDef.type === 'datetime-local'">
                <HumanifyDateTime :value="c.getValue() as string" />
              </template>
              <template v-else-if="c.column.columnDef.type === 'rich-text'">
                <div :title="(c.getValue() as string || '').replace(/<[^>]*>/g, ' ')" class="max-h-10 overflow-hidden line-clamp-2">
                  {{ (c.getValue() as string || '').replace(/<[^>]*>/g, ' ') }}
                </div>
              </template>
              <template v-else>
                {{ c.getValue() }}
              </template>
            </template>
            <template v-else>
              {{ c.getValue() }}
            </template>
          </template>

          <template #actions-cell="scope">
            <div class="flex items-center gap-2">
              <slot name="actions-cell-prepend" v-bind="scope ?? {}" />
              <slot name="actions-cell" v-bind="scope ?? {}">
                <NuxtLink
                  v-if="spec.detailPage"
                  :to="{
                    ...spec.detailPage,
                    params: { ...spec.detailPage.params, lookupValue: scope.row.original[data.spec.lookupColumnName] },
                  }"
                >
                  <UButton
                    aria-label="View"
                    color="neutral"
                    icon="i-lucide-eye"
                    variant="ghost"
                  />
                </NuxtLink>
                <NuxtLink
                  v-if="defaultActions?.includes('edit') && spec.updatePage && scope.row.original._canUpdate !== false"
                  :to="{
                    ...spec.updatePage,
                    params: { ...spec.updatePage.params, lookupValue: scope.row.original[data.spec.lookupColumnName] },
                    query: route.fullPath === defaultListPath ? undefined : { returnTo: route.fullPath },
                  }"
                >
                  <UButton
                    aria-label="Edit"
                    color="neutral"
                    icon="i-lucide-square-pen"
                    variant="ghost"
                  >
                  <!-- Edit -->
                  </UButton>
                </NuxtLink>
                <UButton
                  v-if="defaultActions?.includes('delete') && spec.deleteEndpoint && spec.enableDelete && scope.row.original._canDelete !== false"
                  aria-label="Delete"
                  color="error"
                  icon="i-lucide-trash"
                  variant="ghost"
                  @click="handleDelete(scope.row.original[spec.lookupColumnName])"
                >
                <!-- Delete -->
                </UButton>
                <UDropdownMenu
                  v-if="getMoveActions(scope.row.original[spec.lookupColumnName]).length"
                  :items="getMoveActions(scope.row.original[spec.lookupColumnName])"
                  :content="{ side: 'left' }"
                  :ui="{ content: 'min-w-40' }"
                >
                  <UButton
                    aria-label="Reorder"
                    color="neutral"
                    icon="i-lucide-arrow-up-down"
                    variant="ghost"
                    :loading="isMoving"
                  />
                </UDropdownMenu>
              </slot>
              <slot name="actions-cell-append" v-bind="scope ?? {}" />
            </div>
          </template>
          <template v-if="hasLeadingCol" #row-handle-cell="{ row }">
            <div class="flex items-center gap-1">
              <div v-if="isDragEnabled" draggable="true" data-drag-handle class="cursor-grab active:cursor-grabbing">
                <UIcon name="i-lucide-grip-vertical" class="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 pointer-events-none h-5 min-w-5" />
              </div>
              <UCheckbox
                v-if="bulkActions.length"
                color="neutral"
                :model-value="row.getIsSelected()"
                aria-label="Select row"
                @update:model-value="(v: boolean | 'indeterminate') => row.toggleSelected(!!v)"
              />
            </div>
          </template>

        <!-- <template v-for="(_, name) in $slots" #[name]="scope">
            <slot :name="name" v-bind="scope ?? {}"></slot>
          </template> -->
        </UTable>
      </div>
    </slot>

    <!-- Aggregates Section -->
    <slot name="aggregates">
      <div v-if="data?.aggregates && Object.keys(data.aggregates).length > 0" class="mt-6 sm:mt-8">
        <div class="flex flex-wrap gap-3 sm:gap-4">
          <div
            v-for="(aggregate, key) in data.aggregates"
            :key="key"
            class="flex-1 min-w-40 sm:min-w-48 max-w-64 bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700 p-3 sm:p-4 shadow-sm hover:shadow-md transition-shadow"
          >
            <div class="flex flex-col">
              <dt class="text-xs sm:text-sm font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                {{ aggregate.label }}
              </dt>
              <dd class="text-lg sm:text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
                {{ typeof aggregate.value === 'number' ? aggregate.value.toLocaleString() : aggregate.value }}
              </dd>
            </div>
          </div>
        </div>
      </div>
    </slot>

    <slot name="footer">
      <Pagination v-if="data?.pagination" :pagination="data.pagination" />
    </slot>
  </div>
</template>
