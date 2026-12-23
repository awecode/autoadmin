<script setup lang="ts">
import type { AutoadminUploadTarget } from '#layers/autoadmin/utils/fileUploadHook'
import type { Editor } from '@tiptap/vue-3'
import { getAltFromFilename, getAltFromUrl, handleFiles } from './FileUpload'

const props = defineProps<{
  editor: Editor
  autoOpen?: boolean
  uploadPrefix?: string
  uploadTarget?: AutoadminUploadTarget
}>()

function getImageDimensions(src: string): Promise<{ width: number, height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** Fill missing width/height from natural size; scale the other axis when only one is set. */
function resolveImageSize(
  widthInput: number | null,
  heightInput: number | null,
  natural: { width: number, height: number },
): { width: number | null, height: number | null } {
  const hasWidth = widthInput != null && !Number.isNaN(widthInput)
  const hasHeight = heightInput != null && !Number.isNaN(heightInput)
  if (!hasWidth && !hasHeight)
    return { width: natural.width, height: natural.height }
  if (natural.width <= 0 || natural.height <= 0)
    return { width: hasWidth ? widthInput : natural.width, height: hasHeight ? heightInput : natural.height }
  if (hasWidth && !hasHeight)
    return { width: widthInput, height: Math.round(widthInput * natural.height / natural.width) }
  if (!hasWidth && hasHeight)
    return { width: Math.round(heightInput * natural.width / natural.height), height: heightInput }
  return { width: widthInput, height: heightInput }
}

const open = ref(false)
const url = ref('')
const alt = ref('')
const caption = ref('')
const width = ref('')
const height = ref('')
const file = ref<File | null>(null)
const isUploading = ref(false)

const syncFromSelectionRef = ref<(() => void) | null>(null)

const active = computed(() => props.editor.isActive('image') || props.editor.isActive('figure'))

const disabled = computed(() => {
  if (!props.editor.isEditable)
    return true
  return false
})

watch(() => props.editor, (editor, _, onCleanup) => {
  if (!editor)
    return

  const syncFromSelection = () => {
    if (editor.isActive('figure')) {
      const attrs = editor.getAttributes('figure')
      url.value = attrs.src || ''
      alt.value = attrs.alt || ''
      width.value = attrs.width != null ? String(attrs.width) : ''
      height.value = attrs.height != null ? String(attrs.height) : ''
      caption.value = ''
      const { state } = editor
      const { selection } = state
      const sel = selection as { node?: { type?: { name?: string }, textContent?: string } }
      if (sel?.node?.type?.name === 'figure') {
        caption.value = sel.node.textContent ?? ''
      }
      else {
        const { $from } = selection
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name === 'figure') {
            caption.value = $from.node(d).textContent
            break
          }
        }
      }
    }
    else if (editor.isActive('image')) {
      const attrs = editor.getAttributes('image')
      url.value = attrs.src || ''
      alt.value = attrs.alt || ''
      width.value = attrs.width != null ? String(attrs.width) : ''
      height.value = attrs.height != null ? String(attrs.height) : ''
      caption.value = ''
    }
    else {
      url.value = ''
      alt.value = ''
      caption.value = ''
      width.value = ''
      height.value = ''
    }
  }

  syncFromSelectionRef.value = syncFromSelection
  syncFromSelection()
  editor.on('selectionUpdate', syncFromSelection)

  onCleanup(() => {
    syncFromSelectionRef.value = null
    editor.off('selectionUpdate', syncFromSelection)
  })
}, { immediate: true })

watch(open, (isOpen) => {
  if (isOpen && syncFromSelectionRef.value)
    nextTick(syncFromSelectionRef.value)
})

async function setImageFromUrl() {
  if (!url.value)
    return
  if (!alt.value.trim())
    alt.value = getAltFromUrl(url.value)
  const hasCaption = caption.value.trim().length > 0
  const altVal = alt.value.trim() || null
  let widthVal: number | null = (width.value === '' || width.value == null) ? null : Number(width.value)
  let heightVal: number | null = (height.value === '' || height.value == null) ? null : Number(height.value)
  const needDims = (widthVal == null || heightVal == null || Number.isNaN(widthVal) || Number.isNaN(heightVal))
  if (needDims && url.value) {
    const dims = await getImageDimensions(url.value)
    if (dims) {
      const resolved = resolveImageSize(
        widthVal == null || Number.isNaN(widthVal) ? null : widthVal,
        heightVal == null || Number.isNaN(heightVal) ? null : heightVal,
        dims,
      )
      widthVal = resolved.width
      heightVal = resolved.height
    }
  }
  const sizeAttrs = {
    ...(widthVal != null && !Number.isNaN(widthVal) ? { width: widthVal } : {}),
    ...(heightVal != null && !Number.isNaN(heightVal) ? { height: heightVal } : {}),
  }

  if (props.editor.isActive('figure')) {
    props.editor.chain().focus().updateAttributes('figure', { src: url.value, alt: altVal, ...sizeAttrs }).run()
    props.editor.chain().focus().updateFigureCaption(caption.value.trim()).run()
  }
  else if (props.editor.isActive('image')) {
    if (hasCaption) {
      props.editor.chain().focus().imageToFigure({ caption: caption.value.trim() }).run()
      props.editor.chain().focus().updateAttributes('figure', { src: url.value, alt: altVal, ...sizeAttrs }).run()
    }
    else {
      props.editor.chain().focus().updateAttributes('image', { src: url.value, alt: altVal, ...sizeAttrs }).run()
    }
  }
  else if (hasCaption) {
    props.editor.chain().focus().setFigure({ src: url.value, caption: caption.value.trim(), alt: altVal ?? undefined, ...sizeAttrs }).run()
  }
  else {
    props.editor
      .chain()
      .focus()
      .insertContent({ type: 'image', attrs: { src: url.value, alt: altVal ?? undefined, ...sizeAttrs } })
      .run()
  }

  url.value = ''
  alt.value = ''
  caption.value = ''
  width.value = ''
  height.value = ''
  open.value = false
}

function openLink() {
  if (!url.value)
    return
  window.open(url.value, '_blank', 'noopener,noreferrer')
}

function handleKeyDown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    setImageFromUrl()
  }
}

watch(file, async (newFile) => {
  if (!newFile)
    return
  if (!alt.value.trim())
    alt.value = getAltFromFilename(newFile.name)
  const pendingAlt = alt.value.trim() || null
  const pendingCaption = caption.value.trim() || null
  isUploading.value = true
  const imagePos = await handleFiles([newFile], props.editor, props.uploadPrefix, undefined, {
    alt: pendingAlt,
    caption: pendingCaption,
    uploadTarget: props.uploadTarget,
  })
  isUploading.value = false
  file.value = null
  if (imagePos != null) {
    props.editor.chain().focus().setNodeSelection(imagePos).run()
    await nextTick()
    const isFig = props.editor.isActive('figure')
    const attrs = props.editor.getAttributes(isFig ? 'figure' : 'image')
    url.value = attrs.src ?? ''
    alt.value = attrs.alt ?? ''
    width.value = attrs.width != null ? String(attrs.width) : ''
    height.value = attrs.height != null ? String(attrs.height) : ''
    caption.value = isFig ? ((props.editor.state.selection as { node?: { textContent?: string } }).node?.textContent ?? '') : ''
    const src = attrs.src
    if (src && (attrs.width == null || attrs.height == null)) {
      const dims = await getImageDimensions(src)
      if (dims) {
        const w = attrs.width != null ? Number(attrs.width) : null
        const h = attrs.height != null ? Number(attrs.height) : null
        const resolved = resolveImageSize(
          w == null || Number.isNaN(w) ? null : w,
          h == null || Number.isNaN(h) ? null : h,
          dims,
        )
        const nodeType = isFig ? 'figure' : 'image'
        props.editor.chain().focus().updateAttributes(nodeType, {
          width: resolved.width,
          height: resolved.height,
        }).run()
        width.value = resolved.width != null ? String(resolved.width) : ''
        height.value = resolved.height != null ? String(resolved.height) : ''
      }
    }
  }
  if (imagePos == null)
    open.value = false
})
</script>

<template>
  <UPopover
    v-model:open="open"
    :ui="{ content: 'p-0.5' }"
  >
    <UTooltip text="Image">
      <UButton
        icon="i-lucide-image"
        color="neutral"
        active-color="primary"
        variant="ghost"
        active-variant="soft"
        size="sm"
        :active="active"
        :disabled="disabled"
      />
    </UTooltip>

    <template #content>
      <div
        v-if="isUploading"
        class="flex flex-col items-center justify-center gap-4 h-36"
      >
        <UIcon
          name="i-lucide-loader-circle"
          class="animate-spin"
        />
        <div class="text-sm font-medium">
          Uploading...
        </div>
        <div class="text-sm text-neutral-500">
          {{ file?.name }}
        </div>
      </div>
      <UFileUpload
        v-else
        v-model="file"
        icon="i-lucide-image"
        accept="image/*"
        class="cursor-pointer"
        label="Click to upload an image or drag and drop here"
        :preview="false"
      />
      <div class="flex flex-col gap-2 p-2 min-w-64">
        <template v-if="!active">
          <UFormField>
            <UInput
              v-model="url"
              class="w-full"
              name="url"
              type="url"
              placeholder="Or paste image URL..."
              @keydown="handleKeyDown"
            >
              <div class="flex items-center mr-0.5">
                <UButton
                  icon="i-lucide-corner-down-left"
                  variant="ghost"
                  size="sm"
                  :disabled="!url"
                  title="Insert image"
                  @click="setImageFromUrl"
                />

                <USeparator
                  orientation="vertical"
                  class="h-6 mx-1"
                />

                <UButton
                  icon="i-lucide-external-link"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  :disabled="!url"
                  title="Open in new window"
                  @click="openLink"
                />
              </div>
            </UInput>
          </UFormField>
        </template>
        <div class="flex flex-col gap-2">
          <span class="text-xs font-medium text-dimmed">Optional fields</span>
          <UFormField label="Description (Alt text)">
            <UInput
              v-model="alt"
              name="alt"
              class="w-full"
              variant="outline"
              placeholder="Describe the image for screen readers"
              @keydown.enter.prevent="setImageFromUrl"
            />
          </UFormField>
          <UFormField label="Caption">
            <UInput
              v-model="caption"
              name="caption"
              class="w-full"
              variant="outline"
              placeholder="Add a caption for the image"
              @keydown.enter.prevent="setImageFromUrl"
            />
          </UFormField>
          <div class="grid grid-cols-2 gap-2">
            <UFormField label="Width">
              <UInput
                v-model="width"
                name="width"
                type="number"
                class="w-full"
                variant="outline"
                placeholder="Auto"
                min="1"
                @keydown.enter.prevent="setImageFromUrl"
              />
            </UFormField>
            <UFormField label="Height">
              <UInput
                v-model="height"
                name="height"
                type="number"
                class="w-full"
                variant="outline"
                placeholder="Auto"
                min="1"
                @keydown.enter.prevent="setImageFromUrl"
              />
            </UFormField>
          </div>
        </div>
      </div>
    </template>
  </UPopover>
</template>
