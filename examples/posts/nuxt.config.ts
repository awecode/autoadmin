// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  modules: ['@nuxt/test-utils/module'],
  extends: ['../../'],
  // extends: [
  //   ['github:awecode/autoadmin', { install: true }],
  // ],
  runtimeConfig: {
    autoadmin: {
      // This example has no login. Never do this in an app that is reachable by others.
      allowUnauthenticated: true,
    },
  },
  vite: {
    optimizeDeps: {
      include: [
        '@nuxt/ui > prosemirror-state',
        '@nuxt/ui > prosemirror-transform',
        '@nuxt/ui > prosemirror-model',
        '@nuxt/ui > prosemirror-view',
        '@nuxt/ui > prosemirror-gapcursor',
      ],
    },
  },
})
