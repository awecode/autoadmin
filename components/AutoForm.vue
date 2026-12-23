<script setup lang="ts">
import type { FormSpec } from '#layers/autoadmin/server/utils/form'
import type { RouteLocationRaw } from 'vue-router'

import type { ZodObject, ZodType } from 'zod'
import { useEditorPendingUploads } from '#layers/autoadmin/components/editor/FileUpload'
import { useWarnOnUnsavedChanges } from '#layers/autoadmin/composables/unsavedWarning'
import { autoadminFormBridgeKey } from '#layers/autoadmin/utils/fileUploadHook'
import { fieldConditionHolds, getErrorMessageFromError, processSchemaForForm } from '#layers/autoadmin/utils/form'
import { slugify } from '#layers/autoadmin/utils/string'

const props = defineProps<{
  spec: FormSpec
  mode: 'create' | 'update'
  cancelPath?: RouteLocationRaw
  redirectPath?: RouteLocationRaw
  endpoint: string
  schema: ZodObject<Record<string, ZodType>>
}>()

const emit = defineEmits<{
  save: [data: Record<string, any>]
}>()

const form = useTemplateRef('form')
const loading = ref(false)
const pendingUploads = useEditorPendingUploads()

// Initialize state with values for update and default values for create
function initializeState() {
  if (props.spec.values) {
    return reactive(props.spec.values) as Record<string, any>
  }

  const initialState: Record<string, any> = {}

  // If mode is create, populate with default values from spec
  if (props.mode === 'create' && props.spec.fields) {
    for (const field of props.spec.fields) {
      if (field.defaultValue !== undefined) {
        initialState[field.name] = field.defaultValue
      }
    }
  }

  return reactive(initialState) as Record<string, any>
}

const state = initializeState()

provide(autoadminFormBridgeKey, {
  modelKey: props.spec.uploadModelKey,
  getFieldValue: name => state[name],
  setFieldValue: (name, value) => {
    state[name] = value
  },
})

// Process schema to only include fields defined in spec
const processedSchema = computed(() => processSchemaForForm(props.schema, props.spec))

interface ApiErrorResponse {
  statusCode: number
  statusMessage: string
  stack: string[]
  data?: {
    message?: string
    errors?: {
      name: string
      message: string
    }[]
  }
}

const toast = useToast()

const { updateOriginalState } = useWarnOnUnsavedChanges(toRef(() => state), props.spec.values, {
  enabled: props.spec.warnOnUnsavedChanges ?? false,
})

// Auto-generate slugs based on slugFields configuration
if (props.mode === 'create' && props.spec.slugFields) {
  for (const [slugField, sourceFields] of Object.entries(props.spec.slugFields)) {
    // Watch the source fields and update the slug field when they change
    watch(
      () => sourceFields?.map(field => state[field]).filter(Boolean),
      async (values) => {
        if (values && values.length > 0) {
          // If any value is a Date, use toIsoDateString, else .toString()
          const slugSource = values.map(v => v instanceof Date && typeof v.toISOString === 'function' ? v.toISOString().split('T')[0] : v.toString()).join(' ')
          const nextSlug = slugify(slugSource)
          if (state[slugField] !== nextSlug) {
            state[slugField] = nextSlug
          }
        }
        else if (state[slugField]) {
          state[slugField] = ''
        }
        // Re-validate the slug field if there is an error
        await form.value?.validate({ name: slugField, silent: true })
      },
      { immediate: true },
    )
  }
}

function handleError(error: Error) {
  if (error instanceof Error) {
    if ('data' in error) {
      const errorData = error.data as ApiErrorResponse
      if (errorData.data?.errors) {
        form.value?.setErrors(errorData.data.errors)
        // Return not to show toast
        // Return only if all values for name key on errors match the name of a field in the form
        // Because the error may not bind to a field in the form and user may not see it
        if (errorData.data.errors.length > 0 && errorData.data.errors.every(error => props.spec.fields?.some(field => field.name === error.name))) {
          return
        }
      }
    }
    toast.add({ title: 'Error', description: `Failed to save: ${getErrorMessageFromError(error)}`, color: 'error' })
  }
}

const router = useRouter()

async function performSave() {
  // A second click or Enter during validation would otherwise save (and create) twice
  if (loading.value) {
    return
  }
  if (pendingUploads.value > 0) {
    toast.add({ title: 'Please wait', description: 'File uploads are still in progress.', color: 'warning' })
    return
  }
  loading.value = true
  try {
    const response = await $fetch<{ success: boolean, data: Record<string, any> }>(props.endpoint, {
      method: props.mode === 'create' ? 'POST' : 'PUT',
      body: state,
    })

    if (response.success) {
      updateOriginalState(state)
      const description = props.mode === 'create' ? 'Created successfully.' : 'Updated successfully.'
      toast.add({ title: 'Success', description, color: 'success' })
      if (props.redirectPath) {
        await router.push(props.redirectPath)
      }
      emit('save', response.data)
    }
  }
  catch (error) {
    handleError(error as Error)
  }
  finally {
    loading.value = false
  }
}

const focusedEl = ref<HTMLElement | null>(null)
const handleFocus = (event: FocusEvent) => focusedEl.value = event.target as HTMLElement
const handleBlur = () => focusedEl.value = null
const isInputFocused = computed(() => ['INPUT', 'TEXTAREA'].includes(focusedEl.value?.tagName || ''))
onMounted(() => {
  window.addEventListener('focusin', handleFocus)
  window.addEventListener('focusout', handleBlur)
})

onUnmounted(() => {
  window.removeEventListener('focusin', handleFocus)
  window.removeEventListener('focusout', handleBlur)
})
</script>

<template>
  <!-- Do not validate on input change when input is focused because it clears any server side validation error messages received from api -->
  <UForm
    ref="form"
    :schema="processedSchema"
    :state="state"
    :validate-on="isInputFocused ? ['blur', 'change', 'input'] : ['change', 'blur']"
    @submit="performSave()"
  >
    <div class="flex flex-wrap">
      <template v-for="field in spec.fields" :key="field.name">
        <AutoFormField
          v-if="!fieldConditionHolds(field.hiddenWhen, state)"
          v-model="state[field.name]"
          :disabled="fieldConditionHolds(field.disabledWhen, state) || !!field.disabledOn?.includes(mode)"
          :field="field"
          :form="form"
        />
      </template>
    </div>
    <div class="flex items-center justify-between mt-8">
      <UButton
        color="neutral"
        type="submit"
        variant="solid"
        :class="{ 'cursor-not-allowed': loading || pendingUploads > 0 || form?.errors?.length }"
        :disabled="loading || pendingUploads > 0 || !!form?.errors?.length"
        :loading="pendingUploads > 0"
      >
        {{ pendingUploads > 0 ? 'Uploading files...' : loading ? mode === 'create' ? 'Creating...' : 'Updating...' : mode === 'create' ? 'Create' : 'Update' }}
      </UButton>
      <UButton
        v-if="cancelPath || redirectPath"
        color="neutral"
        variant="soft"
        :to="cancelPath || redirectPath"
      >
        Cancel
      </UButton>
    </div>
  </UForm>
</template>
