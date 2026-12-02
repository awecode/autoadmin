<script setup lang="ts">
import type { AuditDiffSegment, AuditLogEntry, RichTextDiffMode } from '#layers/autoadmin/utils/auditLogViewer'
import {
  auditChangeFieldKeys,
  diffAuditValues,
  formatAuditValue,
  formatAuditValueForType,
  getRichTextDiffState,
  isHttpUrl,
} from '#layers/autoadmin/utils/auditLogViewer'
import { toTitleCase } from '#layers/autoadmin/utils/string'
import { computed, reactive } from 'vue'

const props = defineProps<{
  entry: AuditLogEntry
  /** Registered admin label for `entry.modelKey` when known. */
  modelLabel?: string
}>()

const actionLabel = computed(() => toTitleCase(props.entry.action.replace(/\./g, ' ')))
const displayModelLabel = computed(() => props.modelLabel || props.entry.modelKey)

const lookupLabel = computed(() => {
  const value = props.entry.lookupValue
  if (value == null || value === '') {
    return '—'
  }
  return String(value)
})

const actorLabel = computed(() => props.entry.actorLabel || '—')
const actorIdLabel = computed(() => props.entry.actorId || '—')
const actorRoleLabel = computed(() => props.entry.actorRole || '—')

const diffKeys = computed(() => auditChangeFieldKeys(props.entry.changes))

function fieldType(key: string): string | undefined {
  return props.entry.fieldMeta?.[key]?.type
}

function fieldLabel(key: string): string {
  return props.entry.fieldMeta?.[key]?.label || key
}

function isRichTextField(key: string): boolean {
  return fieldType(key) === 'rich-text'
}

const richTextStates = computed(() => {
  const changes = props.entry.changes
  const map = new Map<string, ReturnType<typeof getRichTextDiffState>>()
  for (const key of diffKeys.value) {
    if (!isRichTextField(key)) {
      continue
    }
    map.set(key, getRichTextDiffState(changes?.before?.[key], changes?.after?.[key]))
  }
  return map
})

/** User overrides for Text vs HTML source; unset keys use defaultMode. */
const richTextModeOverrides = reactive<Record<string, RichTextDiffMode>>({})

function richTextMode(key: string): RichTextDiffMode {
  return richTextModeOverrides[key] || richTextStates.value.get(key)?.defaultMode || 'text'
}

function setRichTextMode(key: string, mode: RichTextDiffMode) {
  richTextModeOverrides[key] = mode
}

const fieldDiffs = computed(() => {
  const changes = props.entry.changes
  const map = new Map<string, { before: AuditDiffSegment[], after: AuditDiffSegment[] }>()
  for (const key of diffKeys.value) {
    if (isRichTextField(key)) {
      const state = richTextStates.value.get(key)
      if (state) {
        map.set(key, richTextMode(key) === 'html' ? state.html : state.text)
        continue
      }
    }
    map.set(key, diffAuditValues(changes?.before?.[key], changes?.after?.[key], fieldType(key)))
  }
  return map
})

function segmentClass(type: AuditDiffSegment['type']): string {
  if (type === 'remove') {
    return 'bg-error/20 text-error rounded-sm'
  }
  if (type === 'add') {
    return 'bg-success/20 text-success rounded-sm'
  }
  return ''
}

function imageUrlFromSegments(segments: AuditDiffSegment[] | undefined): string | null {
  const text = segments?.map(s => s.text).join('') ?? ''
  if (text && text !== '—' && isHttpUrl(text)) {
    return text
  }
  return null
}

function isImageField(key: string): boolean {
  return fieldType(key) === 'image'
}

function isDateTimeField(key: string): boolean {
  const type = fieldType(key)
  return type === 'date' || type === 'datetime-local'
}

/** Native tooltip with stored DB value when display formatting differs. */
function rawDbTitle(value: unknown, type?: string): string | undefined {
  if (!type || type === 'rich-text' || type === 'text' || type === 'textarea' || type === 'email' || type === 'url' || type === 'number') {
    return undefined
  }
  const raw = formatAuditValue(value)
  const displayed = formatAuditValueForType(value, type)
  if (raw === displayed || raw === '—') {
    return undefined
  }
  return raw
}

const snapshot = computed(() => {
  const action = props.entry.action
  if (action === 'create') {
    return { label: 'Created values', record: props.entry.changes?.after }
  }
  if (action === 'delete') {
    return { label: 'Deleted values', record: props.entry.changes?.before }
  }
  return null
})

const snapshotKeys = computed(() => {
  const record = snapshot.value?.record
  if (!record) {
    return []
  }
  return Object.keys(record).sort()
})

const relationMeta = computed(() => {
  const meta = props.entry.meta
  if (!meta) {
    return null
  }
  if (props.entry.action !== 'relation.m2m' && props.entry.action !== 'relation.o2m') {
    return null
  }
  return {
    field: meta.field,
    added: meta.added,
    removed: meta.removed,
  }
})

const bulkLookupValues = computed(() => {
  if (props.entry.action !== 'bulkDelete') {
    return null
  }
  const values = props.entry.meta?.lookupValues
  return Array.isArray(values) ? values : null
})

const leftoverMeta = computed(() => {
  const meta = props.entry.meta
  if (!meta || !Object.keys(meta).length) {
    return null
  }
  if (relationMeta.value || bulkLookupValues.value) {
    return null
  }
  return meta
})
</script>

<template>
  <div class="space-y-8">
    <div class="grid gap-6 sm:gap-8 lg:grid-cols-2 text-sm">
      <dl class="space-y-2">
        <div class="grid grid-cols-[minmax(7rem,9rem)_1fr] gap-x-3 gap-y-2">
          <dt class="text-muted">
            Action
          </dt>
          <dd class="text-highlighted font-medium">
            {{ actionLabel }}
          </dd>
          <dt class="text-muted">
            Entity Type
          </dt>
          <dd class="text-highlighted">
            {{ displayModelLabel }}
          </dd>
          <dt class="text-muted">
            Entity ID
          </dt>
          <dd class="text-highlighted font-mono text-xs sm:text-sm break-all">
            <span class="inline-flex flex-wrap items-center gap-2">
              <span>{{ lookupLabel }}</span>
              <UButton
                v-if="entry.viewOnSiteUrl"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-external-link"
                :label="entry.viewOnSiteLabel || 'View on site'"
                :to="entry.viewOnSiteUrl"
                target="_blank"
                external
              />
              <UButton
                v-if="entry.objectPath"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-square-pen"
                label="Edit"
                :to="entry.objectPath"
              />
            </span>
          </dd>
          <dt class="text-muted">
            Date/time
          </dt>
          <dd class="text-highlighted">
            <HumanifyDateTime
              v-if="entry.createdAt != null"
              :value="entry.createdAt"
            />
            <template v-else>
              —
            </template>
          </dd>
        </div>
      </dl>
      <dl class="space-y-2">
        <div class="grid grid-cols-[minmax(7rem,9rem)_1fr] gap-x-3 gap-y-2">
          <dt class="text-muted">
            Actor
          </dt>
          <dd class="text-highlighted break-all">
            {{ actorLabel }}
          </dd>
          <dt class="text-muted">
            Actor ID
          </dt>
          <dd class="text-highlighted font-mono text-xs sm:text-sm break-all">
            {{ actorIdLabel }}
          </dd>
          <dt class="text-muted">
            Role
          </dt>
          <dd class="text-highlighted">
            {{ actorRoleLabel }}
          </dd>
        </div>
      </dl>
    </div>

    <section
      v-if="entry.action === 'update' && diffKeys.length"
      class="space-y-3"
    >
      <h2 class="text-sm font-semibold uppercase tracking-wide text-muted">
        Changed fields
      </h2>
      <div class="overflow-x-auto rounded-lg border border-default">
        <table class="w-full text-sm">
          <thead class="bg-elevated text-left">
            <tr>
              <th class="px-3 py-2 font-medium">
                Field
              </th>
              <th class="px-3 py-2 font-medium">
                Before
              </th>
              <th class="px-3 py-2 font-medium">
                After
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="key in diffKeys"
              :key="key"
              class="border-t border-default align-top"
            >
              <td class="px-3 py-2 whitespace-nowrap">
                <div class="text-sm text-highlighted">
                  {{ fieldLabel(key) }}
                </div>
                <div
                  v-if="fieldLabel(key) !== key"
                  class="font-mono text-xs text-muted"
                >
                  {{ key }}
                </div>
                <div
                  v-if="isRichTextField(key)"
                  class="mt-2 space-y-1"
                >
                  <div class="flex gap-1">
                    <UButton
                      size="xs"
                      :variant="richTextMode(key) === 'text' ? 'soft' : 'ghost'"
                      color="neutral"
                      label="Text"
                      @click="setRichTextMode(key, 'text')"
                    />
                    <UButton
                      size="xs"
                      :variant="richTextMode(key) === 'html' ? 'soft' : 'ghost'"
                      color="neutral"
                      label="HTML"
                      @click="setRichTextMode(key, 'html')"
                    />
                  </div>
                  <p
                    v-if="richTextStates.get(key)?.markupOnly"
                    class="text-xs text-muted max-w-40 whitespace-normal"
                  >
                    Markup changed (text unchanged)
                  </p>
                </div>
              </td>
              <td class="px-3 py-2">
                <div
                  v-if="isImageField(key) && imageUrlFromSegments(fieldDiffs.get(key)?.before)"
                  class="mb-2"
                >
                  <img
                    :src="imageUrlFromSegments(fieldDiffs.get(key)?.before)!"
                    alt=""
                    class="max-h-24 max-w-full rounded border border-default object-contain"
                  >
                </div>
                <HumanifyDateTime
                  v-if="isDateTimeField(key) && entry.changes?.before?.[key] != null && entry.changes?.before?.[key] !== ''"
                  :value="entry.changes!.before![key] as string"
                  :include-time="fieldType(key) !== 'date'"
                />
                <template v-else-if="isDateTimeField(key)">
                  —
                </template>
                <pre
                  v-else
                  class="whitespace-pre-wrap wrap-break-word font-mono text-xs"
                  :title="rawDbTitle(entry.changes?.before?.[key], fieldType(key))"
                ><span
                  v-for="(seg, i) in fieldDiffs.get(key)?.before ?? []"
                  :key="`b-${i}`"
                  :class="segmentClass(seg.type)"
                >{{ seg.text }}</span></pre>
              </td>
              <td class="px-3 py-2">
                <div
                  v-if="isImageField(key) && imageUrlFromSegments(fieldDiffs.get(key)?.after)"
                  class="mb-2"
                >
                  <img
                    :src="imageUrlFromSegments(fieldDiffs.get(key)?.after)!"
                    alt=""
                    class="max-h-24 max-w-full rounded border border-default object-contain"
                  >
                </div>
                <HumanifyDateTime
                  v-if="isDateTimeField(key) && entry.changes?.after?.[key] != null && entry.changes?.after?.[key] !== ''"
                  :value="entry.changes!.after![key] as string"
                  :include-time="fieldType(key) !== 'date'"
                />
                <template v-else-if="isDateTimeField(key)">
                  —
                </template>
                <pre
                  v-else
                  class="whitespace-pre-wrap wrap-break-word font-mono text-xs"
                  :title="rawDbTitle(entry.changes?.after?.[key], fieldType(key))"
                ><span
                  v-for="(seg, i) in fieldDiffs.get(key)?.after ?? []"
                  :key="`a-${i}`"
                  :class="segmentClass(seg.type)"
                >{{ seg.text }}</span></pre>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section
      v-else-if="snapshot && snapshotKeys.length"
      class="space-y-3"
    >
      <h2 class="text-sm font-semibold uppercase tracking-wide text-muted">
        {{ snapshot.label }}
      </h2>
      <div class="overflow-x-auto rounded-lg border border-default">
        <table class="w-full text-sm">
          <tbody>
            <tr
              v-for="key in snapshotKeys"
              :key="key"
              class="border-t border-default first:border-t-0 align-top"
            >
              <td class="px-3 py-2 whitespace-nowrap w-40 bg-elevated">
                <div class="text-sm text-highlighted">
                  {{ fieldLabel(key) }}
                </div>
                <div
                  v-if="fieldLabel(key) !== key"
                  class="font-mono text-xs text-muted"
                >
                  {{ key }}
                </div>
              </td>
              <td class="px-3 py-2">
                <div
                  v-if="isImageField(key) && typeof snapshot.record?.[key] === 'string' && isHttpUrl(String(snapshot.record[key]))"
                  class="mb-2"
                >
                  <img
                    :src="String(snapshot.record?.[key])"
                    alt=""
                    class="max-h-24 max-w-full rounded border border-default object-contain"
                  >
                </div>
                <HumanifyDateTime
                  v-if="isDateTimeField(key) && snapshot.record?.[key] != null && snapshot.record?.[key] !== ''"
                  :value="snapshot.record![key] as string"
                  :include-time="fieldType(key) !== 'date'"
                />
                <template v-else-if="isDateTimeField(key)">
                  —
                </template>
                <pre
                  v-else
                  class="whitespace-pre-wrap wrap-break-word font-mono text-xs"
                  :title="rawDbTitle(snapshot.record?.[key], fieldType(key))"
                >{{ formatAuditValueForType(snapshot.record?.[key], fieldType(key)) }}</pre>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section
      v-if="relationMeta"
      class="space-y-3"
    >
      <h2 class="text-sm font-semibold uppercase tracking-wide text-muted">
        Relation change
      </h2>
      <dl class="grid gap-3 sm:grid-cols-3 text-sm">
        <div class="rounded-lg border border-default p-3">
          <dt class="text-muted text-xs uppercase">
            Field
          </dt>
          <dd class="mt-1 font-mono">
            {{ formatAuditValue(relationMeta.field) }}
          </dd>
        </div>
        <div class="rounded-lg border border-default p-3">
          <dt class="text-muted text-xs uppercase">
            Added
          </dt>
          <dd class="mt-1">
            <pre class="whitespace-pre-wrap wrap-break-word font-mono text-xs">{{ formatAuditValue(relationMeta.added) }}</pre>
          </dd>
        </div>
        <div class="rounded-lg border border-default p-3">
          <dt class="text-muted text-xs uppercase">
            Removed
          </dt>
          <dd class="mt-1">
            <pre class="whitespace-pre-wrap wrap-break-word font-mono text-xs">{{ formatAuditValue(relationMeta.removed) }}</pre>
          </dd>
        </div>
      </dl>
    </section>

    <section
      v-if="bulkLookupValues"
      class="space-y-3"
    >
      <h2 class="text-sm font-semibold uppercase tracking-wide text-muted">
        Bulk deleted lookups
      </h2>
      <pre class="rounded-lg border border-default p-3 font-mono text-xs whitespace-pre-wrap">{{ formatAuditValue(bulkLookupValues) }}</pre>
    </section>

    <section
      v-if="leftoverMeta"
      class="space-y-3"
    >
      <h2 class="text-sm font-semibold uppercase tracking-wide text-muted">
        Meta
      </h2>
      <pre class="rounded-lg border border-default p-3 font-mono text-xs whitespace-pre-wrap">{{ formatAuditValue(leftoverMeta) }}</pre>
    </section>
  </div>
</template>
