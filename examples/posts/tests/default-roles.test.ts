import type { H3Event } from 'h3'
import { assertFileUploadAllowed, assertRoleAccessAllowed, getAllowedActions, normalizeAutoadminRolesInput } from '#layers/autoadmin/server/utils/roleHelpers'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

let config: Record<string, unknown> = {}
vi.stubGlobal('useRuntimeConfig', () => ({ autoadmin: config }))
vi.spyOn(console, 'warn').mockImplementation(() => {})

const access = { teamDomain: 'https://example.cloudflareaccess.com', aud: 'aud' }

function eventWithRole(role?: string) {
  return { context: role ? { auth: { user: { role } } } : {} } as unknown as H3Event
}

function canUpdate(role?: string, roles?: string[]) {
  return getAllowedActions(eventWithRole(role), { roles: normalizeAutoadminRolesInput(roles) }).update
}

function canUpload(role?: string) {
  try {
    assertFileUploadAllowed(eventWithRole(role))
    return true
  }
  catch {
    return false
  }
}

beforeEach(() => {
  config = { fileUploadRoles: [], defaultRoles: [], allowUnauthenticated: false, cloudflareAccess: { teamDomain: '', aud: '' } }
})

afterAll(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('resources without roles', () => {
  it('are for admins only by default', () => {
    expect(canUpdate()).toBe(false)
    expect(canUpdate('user')).toBe(false)
    expect(canUpdate('admin')).toBe(true)
    expect(canUpdate(undefined, [])).toBe(false)
    expect(() => assertRoleAccessAllowed(eventWithRole(), {}, 'list')).toThrow('Forbidden')
  })

  it('use defaultRoles instead of admin when it is set', () => {
    for (const defaultRoles of [['owner', 'editor'], 'owner, editor']) {
      config.defaultRoles = defaultRoles
      expect(canUpdate('editor')).toBe(true)
      expect(canUpdate('admin')).toBe(false)
    }
  })

  it('are open with allowUnauthenticated', () => {
    config.allowUnauthenticated = true
    expect(canUpdate()).toBe(true)
  })

  it('stay closed with allowUnauthenticated when Cloudflare Access is set, even partly', () => {
    config.allowUnauthenticated = true
    for (const cloudflareAccess of [access, { ...access, aud: '' }, { ...access, teamDomain: '' }]) {
      config.cloudflareAccess = cloudflareAccess
      expect(canUpdate()).toBe(false)
    }
  })
})

describe('resources with roles', () => {
  it('are not changed by defaultRoles or allowUnauthenticated', () => {
    config.defaultRoles = ['owner']
    config.allowUnauthenticated = true
    expect(canUpdate('editor', ['editor'])).toBe(true)
    expect(canUpdate('owner', ['editor'])).toBe(false)
    expect(canUpdate(undefined, ['editor'])).toBe(false)
  })
})

describe('file uploads', () => {
  it('follow fileUploadRoles, then the default roles', () => {
    expect(canUpload()).toBe(false)
    expect(canUpload('admin')).toBe(true)
    config.fileUploadRoles = 'editor,author'
    expect(canUpload('author')).toBe(true)
    expect(canUpload('admin')).toBe(false)
    config.allowUnauthenticated = true
    expect(canUpload()).toBe(false)
    config.fileUploadRoles = []
    expect(canUpload()).toBe(true)
  })
})
