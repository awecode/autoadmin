<script setup lang="ts">
import type { FormSpec, Option } from '#layers/autoadmin/server/utils/form'
import { autoadminFormBridgeKey } from '#layers/autoadmin/utils/fileUploadHook'
import { normalizeOptions, sortOptionsWithSelectedFirst, transformErrorMessage } from '#layers/autoadmin/utils/form'
import { useInfiniteScroll, watchDebounced } from '@vueuse/core'
import { useAdminClient } from '../composables/adminClient'
import AutoFormModal from './AutoFormModal.vue'

const props = defineProps<{
  field: FormSpec['fields'][number]
  modelValue: any
  form?: any
  /** From the field's `disabledWhen` */
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: any]
}>()

// The field's input attributes, disabled while its `disabledWhen` holds
const inputAttrs = computed(() => {
  if (!props.disabled)
    return props.field.inputAttrs
  return { ...props.field.inputAttrs, disabled: true, ...(props.field.type === 'rich-text' ? { editable: false } : {}) }
})

const modelKey = (useRoute().params.modelKey as string | undefined)?.replace(/\/$/, '')
const uploadModelKey = inject(autoadminFormBridgeKey, undefined)?.modelKey
const richTextClientConfig = computed(() => {
  if (props.field.type !== 'rich-text' || !modelKey)
    return undefined
  return useAdminClient().getRichTextConfig(modelKey, props.field.name)
})

// Rich-text editors use contenteditable which doesn't fire native DOM events
// that UForm relies on for re-validation. Manually re-validate when the value
// changes and there's an existing error for this field.
if (props.field.type === 'rich-text') {
  watch(() => props.modelValue, () => {
    const errors = props.form?.errors
    const errorList = (Array.isArray(errors) ? errors : errors?.value) as { name?: string }[] | undefined
    if (errorList?.some(e => e.name === props.field.name)) {
      nextTick(() => props.form?.validate({ name: props.field.name, silent: true }))
    }
  })
}

// Helper function to format Date to datetime-local string using local time
function formatDateToLocal(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${year}-${month}-${day}T${hours}:${minutes}`
}

// Helper function to format Date to date string (yyyy-MM-dd)
function formatDateToDateString(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const fieldValue = computed({
  get: () => {
    if (props.field.type === 'datetime-local' || props.field.type === 'date') {
      const formatter = props.field.type === 'datetime-local' ? formatDateToLocal : formatDateToDateString
      if (props.modelValue instanceof Date) {
        return formatter(props.modelValue)
      }
      else if (typeof props.modelValue === 'string' && props.modelValue.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.\d{3}Z$/)) {
        return formatter(new Date(props.modelValue))
      }
      return props.modelValue
    }
    else if (props.field.type === 'json') {
      return JSON.stringify(props.modelValue, null, 2)
    }
    return props.modelValue
  },
  set: (value) => {
    // Coerce to Date object for datetime-local and date fields
    if ((props.field.type === 'datetime-local' || props.field.type === 'date') && value) {
      emit('update:modelValue', new Date(value))
    }
    else if (props.field.type === 'number') {
      if (value === '' || value === null || value === undefined) {
        emit('update:modelValue', props.field.required ? value : null)
        return
      }

      const numericValue = typeof value === 'number' ? value : Number(value)
      emit('update:modelValue', Number.isNaN(numericValue) ? value : numericValue)
    }
    else if (props.field.type === 'json') {
      try {
        emit('update:modelValue', JSON.parse(value))
      }
      catch {
        // Keep raw string while the user is still typing valid JSON
      }
    }
    else {
      emit('update:modelValue', value)
    }
  },
})

// Ensure initial datetime-local and date values are converted to Date objects
if ((props.field.type === 'datetime-local' || props.field.type === 'date') && props.modelValue && typeof props.modelValue === 'string') {
  emit('update:modelValue', new Date(props.modelValue))
}

type ChoiceItem = ReturnType<typeof normalizeOptions>[number]

// Relation choices load a page at a time from the server, searched there, with more pages on scroll.
const CHOICES_PAGE_SIZE = 50
const choicesEndpoint = props.field.relationConfig?.choicesEndpoint
// Without an endpoint these are the field's static options, otherwise the pages loaded so far
const loadedItems = ref<ChoiceItem[]>(!choicesEndpoint && props.field.options ? normalizeOptions(props.field.options) : [])
// Labels for every value seen (initial options, loaded pages, modal saves), so selected values keep theirs
const knownItems = reactive(new Map<string, ChoiceItem>())
for (const item of normalizeOptions(props.field.options ?? []))
  knownItems.set(String(item.value), item)

const selectMenuItems = computed(() => {
  if (!choicesEndpoint) {
    return props.field.type === 'relation-many'
      ? sortOptionsWithSelectedFirst(loadedItems.value, props.modelValue)
      : loadedItems.value
  }
  const selectedValues = Array.isArray(props.modelValue)
    ? props.modelValue
    : (props.modelValue === null || props.modelValue === undefined || props.modelValue === '' ? [] : [props.modelValue])
  const selectedKeys = new Set(selectedValues.map(v => String(v)))
  const selected = selectedValues
    .map(v => knownItems.get(String(v)))
    .filter((item): item is ChoiceItem => !!item)
  return [...selected, ...loadedItems.value.filter(item => !selectedKeys.has(String(item.value)))]
})

// Inputs are capped at max-w-2xl unless the field's class asks for w-full (also md:w-full etc.)
const fullWidthInput = computed(() => {
  const cls = props.field.fieldAttrs?.class
  return typeof cls === 'string' && /(?:^|\s)(?:[\w-]+:)*w-full(?:\s|$)/.test(cls)
})

const relationManySelectedList = computed(() =>
  props.field.type === 'relation-many' && !!props.field.selectedList,
)

const searchTerm = ref('')
const isMenuOpen = ref(false)
const isLoadingChoices = ref(false)
const hasMoreChoices = ref(true)
// Search term the loaded pages belong to; undefined until the first page loads
const loadedSearch = ref<string>()
let choicesRequestId = 0

async function loadChoices(reset: boolean) {
  if (!choicesEndpoint)
    return
  const search = searchTerm.value.trim()
  if (reset) {
    loadedItems.value = []
    hasMoreChoices.value = true
  }
  const requestId = ++choicesRequestId
  isLoadingChoices.value = true
  try {
    const page = normalizeOptions(await $fetch<Option[]>(choicesEndpoint, {
      query: { q: search || undefined, limit: CHOICES_PAGE_SIZE, offset: loadedItems.value.length },
    }))
    if (requestId !== choicesRequestId)
      return
    for (const item of page)
      knownItems.set(String(item.value), item)
    loadedItems.value = [...loadedItems.value, ...page]
    hasMoreChoices.value = page.length === CHOICES_PAGE_SIZE
    loadedSearch.value = search
  }
  catch {
    if (requestId === choicesRequestId)
      hasMoreChoices.value = false
  }
  finally {
    if (requestId === choicesRequestId)
      isLoadingChoices.value = false
  }
}

function onSelectMenuOpen(open: boolean) {
  isMenuOpen.value = open
  if (open && loadedSearch.value !== searchTerm.value.trim())
    loadChoices(true)
}

// The menu clears the search on close; the next open reloads for the empty search then
watchDebounced(searchTerm, (value) => {
  if (isMenuOpen.value && loadedSearch.value !== value.trim())
    loadChoices(true)
}, { debounce: 300 })

const selectMenuRef = useTemplateRef<{ viewportRef?: HTMLElement | null }>('selectMenu')
useInfiniteScroll(() => selectMenuRef.value?.viewportRef, () => loadChoices(false), {
  distance: 200,
  canLoadMore: () => isMenuOpen.value
    && hasMoreChoices.value
    && !isLoadingChoices.value
    && loadedSearch.value === searchTerm.value.trim(),
})

const selectedRelationManyItems = computed(() => {
  if (props.field.type !== 'relation-many' || !Array.isArray(fieldValue.value))
    return []
  const itemByValue = new Map(selectMenuItems.value.map(item => [String(item.value), item]))
  return fieldValue.value.map((value) => {
    const item = itemByValue.get(String(value))
    return item ?? { label: String(value), value }
  })
})

function removeRelationManyItem(value: string | number) {
  if (!Array.isArray(fieldValue.value))
    return
  fieldValue.value = fieldValue.value.filter(v => String(v) !== String(value))
}

const overlay = useOverlay()

async function openRelationModal(mode: 'create' | 'update', lookupValue?: string | number) {
  const relationConfig = props.field.relationConfig
  if (!relationConfig) {
    return
  }
  const relatedConfigKey = relationConfig.relatedConfigKey
  const modal = overlay.create(AutoFormModal, {
    props: {
      modelKey: relatedConfigKey!,
      mode,
      lookupValue,
      onSave: (data) => {
        const value = data[relationConfig.foreignRelatedColumnName!]
        const option = {
          label: data[relationConfig.foreignLabelColumnName!],
          value,
        }
        const [item] = normalizeOptions([option])
        knownItems.set(String(value), item!)
        if (mode === 'create') {
          loadedItems.value = [...loadedItems.value, item!]
        }
        else {
          loadedItems.value = loadedItems.value.map(existing => existing.value === lookupValue ? item! : existing)
        }
        if (props.field.type === 'relation-many') {
          // Only add the value if it's not already in the array
          if (!fieldValue.value || !fieldValue.value.includes(value)) {
            fieldValue.value = [...(fieldValue.value ?? []), value]
          }
        }
        else {
          fieldValue.value = value
        }
        // Clear any validation errors for this field after programmatic value change
        props.form?.setErrors([], props.field.name)
        modal.close()
      },
    },
  })
  modal.open()
}
</script>

<template>
  <UFormField
    class="w-full p-2"
    :description="field.description"
    :help="field.help"
    :hint="field.hint"
    :label="field.label"
    :name="field.name"
    :required="field.required"
    v-bind="field.fieldAttrs"
  >
    <!-- Error slot with error message transformation -->
    <template #error="{ error }">
      <span v-if="error && typeof error === 'string'">
        {{ transformErrorMessage(error, field.type) }}
      </span>
      <span v-else-if="field.help" class="mt-2 text-muted">
        {{ field.help }}
      </span>
    </template>

    <template #default>
      <div :class="fullWidthInput ? 'w-full' : 'max-w-2xl'">
        <!-- Relation (single select) -->
        <div v-if="field.type === 'relation'" class="flex items-center">
          <USelectMenu
            v-bind="inputAttrs"
            ref="selectMenu"
            v-model="fieldValue"
            v-model:search-term="searchTerm"
            trailing
            class="w-full"
            label-key="label"
            value-key="value"
            :ignore-filter="!!choicesEndpoint"
            :virtualize="!!choicesEndpoint || selectMenuItems.length > 100"
            :items="selectMenuItems ?? []"
            :loading="isLoadingChoices"
            @update:open="onSelectMenuOpen"
          >
            <template #empty>
              {{ isLoadingChoices ? 'Loading...' : 'No data' }}
            </template>
            <template #trailing>
              <ClientOnly>
                <UIcon
                  v-if="fieldValue && !disabled"
                  class="text-dimmed px-2 hover:text-red-300"
                  name="i-lucide-x"
                  @click.stop="() => { fieldValue = null }"
                />
                <UIcon class="text-dimmed" name="i-lucide-chevron-down" />
              </ClientOnly>
            </template>
          </USelectMenu>
          <UButton
            v-if="field.relationConfig?.enableCreate"
            class="ml-1"
            color="neutral"
            icon="i-lucide-square-plus"
            variant="soft"
            :disabled="disabled"
            @click.prevent="openRelationModal('create')"
          />
          <UButton
            v-if="field.relationConfig?.enableUpdate && fieldValue"
            color="neutral"
            icon="i-lucide-edit"
            variant="soft"
            @click.prevent="openRelationModal('update', fieldValue)"
          />
          <span v-else class="ml-6" />
        </div>

        <!-- Relation (multi-select) -->
        <div
          v-else-if="field.type === 'relation-many'"
          class="flex w-full flex-col gap-2"
        >
          <div class="flex items-center">
            <USelectMenu
              v-bind="inputAttrs"
              ref="selectMenu"
              v-model="fieldValue"
              v-model:search-term="searchTerm"
              multiple
              trailing
              class="w-full"
              label-key="label"
              value-key="value"
              :ignore-filter="!!choicesEndpoint"
              :virtualize="!!choicesEndpoint || selectMenuItems.length > 100"
              :items="selectMenuItems ?? []"
              :loading="isLoadingChoices"
              @update:open="onSelectMenuOpen"
            >
              <template v-if="relationManySelectedList" #default="{ modelValue: selectedItems }">
                <span class="truncate text-dimmed">
                  {{
                    Array.isArray(selectedItems) && selectedItems.length
                      ? `${selectedItems.length} selected`
                      : (field.inputAttrs?.placeholder ?? 'Select…')
                  }}
                </span>
              </template>
              <template #empty>
                {{ isLoadingChoices ? 'Loading...' : 'No data' }}
              </template>
              <template #trailing>
                <ClientOnly>
                  <UIcon
                    v-if="fieldValue && Array.isArray(fieldValue) && fieldValue.length && !disabled"
                    class="text-dimmed px-2 hover:text-red-300"
                    name="i-lucide-x"
                    @click.stop="() => { fieldValue = [] }"
                  />
                  <UIcon class="text-dimmed size-5" name="i-lucide-chevron-down" />
                </ClientOnly>
              </template>
            </USelectMenu>
            <UButton
              v-if="field.relationConfig?.enableCreate"
              class="ml-1 shrink-0"
              color="neutral"
              icon="i-lucide-square-plus"
              variant="soft"
              :disabled="disabled"
              @click.prevent="openRelationModal('create')"
            />
            <UButton
              v-if="field.relationConfig?.enableUpdate && fieldValue && Array.isArray(fieldValue) && fieldValue.length === 1"
              class="shrink-0"
              color="neutral"
              icon="i-lucide-edit"
              variant="soft"
              @click.prevent="openRelationModal('update', fieldValue[0])"
            />
            <span v-else class="ml-6 shrink-0" />
          </div>
          <ul
            v-if="relationManySelectedList && selectedRelationManyItems.length"
            class="flex flex-col gap-1 rounded-md border border-muted p-2"
          >
            <li
              v-for="item in selectedRelationManyItems"
              :key="String(item.value)"
              class="flex min-w-0 items-start gap-2 rounded-sm px-1 py-0.5 hover:bg-elevated/50"
            >
              <span class="min-w-0 flex-1 text-sm leading-snug wrap-break-word">{{ item.label }}</span>
              <UButton
                class="shrink-0"
                color="neutral"
                icon="i-lucide-x"
                size="xs"
                variant="ghost"
                :disabled="disabled"
                @click="removeRelationManyItem(item.value)"
              />
            </li>
          </ul>
        </div>

        <!-- Select dropdown -->
        <USelect
          v-else-if="field.type === 'select'"
          v-model="fieldValue"
          class="w-full"
          v-bind="inputAttrs"
          :items="field.options"
        />

        <!-- JSON textarea -->
        <UTextarea
          v-else-if="field.type === 'json'"
          v-model="fieldValue"
          class="w-full font-mono"
          color="neutral"
          placeholder="{}"
          spellcheck="false"
          v-bind="inputAttrs"
          :rows="6"
        />

        <!-- Date picker -->
        <DatePicker
          v-else-if="field.type === 'date'"
          v-bind="inputAttrs"
          v-model="fieldValue"
        />

        <!-- Checkbox -->
        <UCheckbox
          v-else-if="field.type === 'boolean'"
          v-bind="inputAttrs"
          v-model="fieldValue"
          color="neutral"
        />

        <!-- Text input with nullable modifier -->
        <UInput
          v-else-if="field.type === 'text'"
          v-model.nullable="fieldValue"
          v-bind="inputAttrs"
          class="w-full"
          color="neutral"
          type="text"
        />

        <!-- URL input with nullable modifier -->
        <UInput
          v-else-if="field.type === 'url'"
          v-model.nullable="fieldValue"
          v-bind="inputAttrs"
          class="w-full"
          color="neutral"
          type="url"
        />

        <!-- Textarea input with nullable modifier -->
        <UTextarea
          v-else-if="field.type === 'textarea'"
          v-model.nullable="fieldValue"
          v-bind="inputAttrs"
          class="w-full"
          color="neutral"
        />

        <EditorRichText
          v-else-if="field.type === 'rich-text'"
          v-model="fieldValue"
          class="w-full border border-muted rounded-md p-1"
          :attrs="inputAttrs"
          :client-config="richTextClientConfig"
          :upload-target="uploadModelKey ? { modelKey: uploadModelKey, field: field.name } : undefined"
        />

        <Uploader
          v-else-if="field.type === 'image'"
          v-model="fieldValue"
          type="image"
          :attrs="inputAttrs"
          :config="field.fileConfig"
          :label="field.label ?? ''"
          :name="field.name"
          :readonly="field.readonly || disabled"
        />

        <Uploader
          v-else-if="field.type === 'file'"
          v-model="fieldValue"
          type="file"
          :attrs="inputAttrs"
          :config="field.fileConfig"
          :label="field.label ?? ''"
          :name="field.name"
          :readonly="field.readonly || disabled"
        />

        <UInput
          v-else-if="field.type === 'blob'"
          v-model="fieldValue"
          v-bind="inputAttrs"
          class="w-full"
          type="file"
          :accept="field.inputAttrs?.accept"
        />

        <UInput
          v-else-if="field.type === 'number'"
          v-model="fieldValue"
          v-bind="inputAttrs"
          class="w-full"
          step="any"
          type="number"
          :max="field.rules?.max"
          :min="field.rules?.min"
        />

        <!-- Default input (datetime-local, etc.) -->
        <UInput
          v-else
          v-model="fieldValue"
          class="w-full"
          color="neutral"
          :type="field.type"
        />
      </div>
    </template>
  </UFormField>
</template>
