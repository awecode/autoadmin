<script setup lang="ts">
import type { ZodObject, ZodType } from 'zod'
import { toTitleCase } from '#layers/autoadmin/utils/string'
import { dezerialize } from 'zodex'

const props = defineProps<{
  modelKey: string
  mode: 'create' | 'update'
  lookupValue?: string | number
  onSave: (data: Record<string, any>) => void
}>()

const modelKey = props.modelKey
const config = useRuntimeConfig()
const apiPrefix = config.public.autoadmin.apiPrefix

const fetchEndpoint = props.mode === 'create' ? `${apiPrefix}/formspec/${modelKey}` : `${apiPrefix}/formspec/${modelKey}/update/${props.lookupValue}`
const data = await $fetch<{ spec: FormSpec, values?: Record<string, any> }>(fetchEndpoint)
const formSpec = data.spec

if (!formSpec.schema) {
  throw createError({
    statusCode: 500,
    statusMessage: `Form spec schema must be provided.`,
  })
}

const listTitle = formSpec.listTitle || toTitleCase(modelKey)

const schema = dezerialize(formSpec.schema) as ZodObject<Record<string, ZodType>>
const values = props.mode === 'create' ? {} : data.values

const endpoint = data.spec.endpoint
if (!endpoint) {
  throw createError({
    statusCode: 500,
    statusMessage: `Endpoint must be provided.`,
  })
}

const title = props.mode === 'create' ? `${listTitle} > Create` : `${listTitle} > Update ${formSpec.labelString ?? props.lookupValue}`
</script>

<template>
  <UModal class="max-w-2xl overflow-y-auto border border-neutral-500 rounded-lg p-8" :description="title" :title="title">
    <template #content="{ close }">
      <div class="flex items-start justify-between gap-4 mb-8">
        <div class="text-lg font-bold">
          {{ title }}
        </div>
        <!-- Small screens leave little room outside the modal to tap, so offer an explicit close -->
        <UButton
          aria-label="Close"
          class="-mt-1 -mr-2 shrink-0"
          color="neutral"
          icon="i-lucide-x"
          variant="ghost"
          @click="close"
        />
      </div>
      <AutoForm
        v-if="formSpec"
        class=""
        :endpoint="endpoint"
        :mode="mode"
        :schema="schema"
        :spec="formSpec"
        :values="values"
        @save="onSave"
      />
    </template>
  </UModal>
</template>
