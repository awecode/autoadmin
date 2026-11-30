<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import type { ZodObject, ZodType } from 'zod'
import { getAdminTitle } from '#layers/autoadmin/utils/autoadmin'
import { dezerialize } from 'zodex'

const route = useRoute()
const modelKey = (route.params.modelKey as string).replace(/\/$/, '')
const config = useRuntimeConfig()
const apiPrefix = config.public.autoadmin.apiPrefix
const returnTo = route.query.returnTo
const lookupValue = (route.params.lookupValue as string).replace(/\/$/, '')

const { data, error } = await useFetch<{ spec: FormSpec, values?: Record<string, any> }>(`${apiPrefix}/formspec/${modelKey}/update/${lookupValue}`, {
  key: `formspec-update-${modelKey}-${lookupValue}`,
})

if (error.value) {
  throw createError({
    statusCode: error.value.statusCode,
    statusMessage: error.value.statusMessage,
  })
}
const formSpec = data.value?.spec as FormSpec
const values = data.value?.values as Record<string, any>

if (!formSpec.schema) {
  throw createError({
    statusCode: 500,
    statusMessage: `Form spec schema must be provided.`,
  })
}
const schema = dezerialize(formSpec.schema) as ZodObject<Record<string, ZodType>>
const endpoint = formSpec.endpoint
if (!endpoint) {
  throw createError({
    statusCode: 500,
    statusMessage: `Endpoint must be provided.`,
  })
}

useHead({
  title: `${formSpec.listTitle} > Update ${formSpec.labelString ?? lookupValue} | ${getAdminTitle()}`,
})

const listPath = { name: 'autoadmin-list', params: { modelKey } } as const
const indexPath = { name: 'autoadmin-index' } as const
const hasSafeReturnTo = typeof returnTo === 'string' && returnTo.startsWith('/') && !returnTo.startsWith('//')
const redirectPath: RouteLocationRaw = formSpec.canList
  ? hasSafeReturnTo ? returnTo : listPath
  : indexPath
const backText = formSpec.canList ? `Back to ${formSpec.listTitle}` : 'Back to Dashboard'
</script>

<template>
  <AutoAdmin>
    <div class="flex items-center mb-6 gap-2">
      <UTooltip :text="backText">
        <UButton
          class="mr-1"
          color="neutral"
          variant="ghost"
          :to="redirectPath"
        >
          <UIcon name="i-lucide-chevron-left" />
        </UButton>
      </UTooltip>

      <h1 class="text-3xl font-bold min-w-0 truncate">
        Update {{ formSpec.labelString ?? lookupValue }}
      </h1>

      <div class="flex-1" />

      <UButton
        v-if="formSpec.viewOnSiteUrl"
        color="neutral"
        variant="outline"
        icon="i-lucide-external-link"
        :label="formSpec.viewOnSiteLabel || 'View on site'"
        :to="formSpec.viewOnSiteUrl"
        target="_blank"
        external
      />

      <UButton
        v-if="formSpec.historyPath"
        color="neutral"
        variant="outline"
        icon="i-lucide-history"
        label="History"
        :to="formSpec.historyPath"
      />
    </div>

    <AutoForm
      v-if="formSpec"
      class="space-y-4"
      mode="update"
      :endpoint="endpoint"
      :redirect-path="redirectPath"
      :schema="schema"
      :spec="formSpec"
      :values="values"
    />
  </AutoAdmin>
</template>
