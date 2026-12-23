import type { H3Event } from 'h3'
import { createError, defineEventHandler } from 'h3'
import { isCloudflareAccessConfigured, verifyCloudflareAccessToken } from '../utils/cloudflareAccess'

function isAdminPath(event: H3Event): boolean {
  const { apiPrefix, pathPrefix, jsonadmin } = useRuntimeConfig(event).public.autoadmin
  let path = event.path.split('?')[0]!
  try {
    path = decodeURIComponent(path)
  }
  catch {}
  path = path.replace(/\/+/g, '/').toLowerCase()
  return ['/api/autoadmin', apiPrefix, pathPrefix, jsonadmin?.jsonApiPrefix].some((value) => {
    const prefix = value?.toLowerCase().replace(/\/+$/, '')
    return value && (path === prefix || path.startsWith(`${prefix}/`))
  })
}

/**
 * Uses Cloudflare Access as the login for the admin, when `runtimeConfig.autoadmin.cloudflareAccess` is set.
 * A path this misses is still refused by the role check, because no user is set for it.
 */
export default defineEventHandler(async (event) => {
  if (!isCloudflareAccessConfigured(event) || !isAdminPath(event)) {
    return
  }
  // Access is not in front of the local dev server.
  if (import.meta.dev) {
    event.context.auth = { user: { name: 'Local development', role: 'admin' } }
    return
  }
  const payload = await verifyCloudflareAccessToken(event)
  if (!payload) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  }
  event.context.auth = {
    user: {
      id: payload.sub || undefined,
      email: payload.email,
      name: payload.common_name, // service tokens have a name instead of an email
      role: 'admin',
    },
  }
})
