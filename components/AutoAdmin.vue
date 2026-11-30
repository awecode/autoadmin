<script setup lang="ts">
import { portalTargetInjectionKey } from '#ui/composables/usePortal'
import { inject, resolveComponent } from 'vue'

// Apps often wrap app.vue in UApp already; a second UApp would render every toast and popup twice
const insideUApp = inject(portalTargetInjectionKey, undefined) !== undefined
const UApp = resolveComponent('UApp')
</script>

<template>
  <component :is="insideUApp ? 'div' : UApp">
    <div class="container max-w-none">
      <div class="flex-col flex md:!flex-row gap-4">
        <NavMenu />
        <div class="flex-1 min-w-0 p-4">
          <slot />
        </div>
      </div>
    </div>
  </component>
</template>
