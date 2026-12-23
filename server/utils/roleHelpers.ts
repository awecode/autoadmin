import type { AutoadminAction, AutoadminRoleKey, AutoadminRolesConfig } from '#autoadmin/roleAccess'
import type { H3Event } from 'h3'
import { getUserRoleFromEvent, isAccessAllowed, ROLE_KEYS } from '#autoadmin/roleAccess'
import { createError } from 'h3'
import { isCloudflareAccessConfigured } from './cloudflareAccess'

export interface AutoadminRolePolicy {
  roles?: AutoadminRolesConfig
}

/** Map of `AutoadminAction` → whether the current user may perform that action. */
export type AutoadminAllowedActions = Record<AutoadminAction, boolean>

/**
 * Roles to enforce when a resource has no `roles` of its own: `defaultRoles`, or `admin` when that is empty.
 * `undefined` means open to everyone, only with `allowUnauthenticated` and without Cloudflare Access.
 */
function getDefaultRoles(event: H3Event): string[] | undefined {
  const config = useRuntimeConfig(event).autoadmin
  if (config.allowUnauthenticated === true && !isCloudflareAccessConfigured(event)) {
    return undefined
  }
  return normalizeRuntimeRoleAllowlist(config.defaultRoles) ?? ['admin']
}

function resolveRoles(event: H3Event, policy: AutoadminRolePolicy): AutoadminRolesConfig | undefined {
  if (policy.roles) {
    return policy.roles
  }
  const full = getDefaultRoles(event)
  return full && { full }
}

let warnedAboutMissingRole = false

function forbidden(event: H3Event) {
  if (!warnedAboutMissingRole && !getUserRoleFromEvent(event)) {
    warnedAboutMissingRole = true
    console.warn(
      '[autoadmin] Refused a request that has no user role. If nobody can open the admin, connect a login: '
      + 'set `event.context.auth.user.role` in a server middleware, or set `runtimeConfig.autoadmin.cloudflareAccess`. '
      + 'See docs/authentication.md.',
    )
  }
  return createError({
    statusCode: 403,
    statusMessage: 'Forbidden',
  })
}

/**
 * Resolve which actions the current user may perform on a resource. Use to
 * shape responses (e.g. hide row action icons) without raising 403s. Servers
 * still call `assertRoleAccessAllowed` independently to enforce access.
 */
export function getAllowedActions(
  event: H3Event,
  policy: AutoadminRolePolicy,
): AutoadminAllowedActions {
  const userRole = getUserRoleFromEvent(event)
  const roles = resolveRoles(event, policy)
  return {
    list: isAccessAllowed(userRole, roles, 'list'),
    detail: isAccessAllowed(userRole, roles, 'detail'),
    create: isAccessAllowed(userRole, roles, 'create'),
    update: isAccessAllowed(userRole, roles, 'update'),
    delete: isAccessAllowed(userRole, roles, 'delete'),
  }
}

/** Enforces `policy.roles`, or the default roles when the resource has none. Denied → 403. */
export function assertRoleAccessAllowed(
  event: H3Event,
  policy: AutoadminRolePolicy,
  action: AutoadminAction,
): void {
  if (isAccessAllowed(getUserRoleFromEvent(event), resolveRoles(event, policy), action)) {
    return
  }
  throw forbidden(event)
}

/** Enforces that at least one of the supplied actions is allowed. */
export function assertAnyRoleAccessAllowed(
  event: H3Event,
  policy: AutoadminRolePolicy,
  actions: AutoadminAction[],
): void {
  const userRole = getUserRoleFromEvent(event)
  const roles = resolveRoles(event, policy)
  if (actions.some(action => isAccessAllowed(userRole, roles, action))) {
    return
  }
  throw forbidden(event)
}

/** Enforces `runtimeConfig.autoadmin.fileUploadRoles`, or the default roles when it is empty. */
export function assertFileUploadAllowed(event: H3Event): void {
  const roles = normalizeRuntimeRoleAllowlist(useRuntimeConfig(event).autoadmin.fileUploadRoles) ?? getDefaultRoles(event)
  const userRole = getUserRoleFromEvent(event)
  if (!roles || (userRole && roles.includes(userRole))) {
    return
  }
  throw forbidden(event)
}

function trimRoleArray(arr: string[]): string[] {
  const out = [...new Set(arr.map(s => String(s).trim()).filter(Boolean))]
  return out
}

/**
 * Registration input: `string[]` means `{ full: [...] }`; object keys validated.
 * Returns `undefined` when empty, so the default roles apply.
 */
export function normalizeAutoadminRolesInput(
  input: string[] | AutoadminRolesConfig | undefined,
): AutoadminRolesConfig | undefined {
  if (input === undefined) {
    return undefined
  }
  if (Array.isArray(input)) {
    const full = trimRoleArray(input as string[])
    if (full.length === 0) {
      return undefined
    }
    return { full }
  }
  const out: AutoadminRolesConfig = {}
  for (const key of Object.keys(input)) {
    if (!ROLE_KEYS.includes(key as AutoadminRoleKey)) {
      throw new TypeError(
        `Invalid roles key "${key}". Allowed: ${ROLE_KEYS.join(', ')}.`,
      )
    }
    const rk = key as AutoadminRoleKey
    const raw = (input as AutoadminRolesConfig)[rk]
    if (raw === undefined) {
      continue
    }
    if (!Array.isArray(raw)) {
      throw new TypeError(`roles.${rk} must be a string[].`)
    }
    const trimmed = trimRoleArray(raw as string[])
    if (trimmed.length > 0) {
      out[rk] = trimmed
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * Runtime allowlists (e.g. `fileUploadRoles`): trim, unique, drop empty.
 * A comma-separated string is accepted too, as that is what an environment variable gives at runtime.
 * `undefined`, missing, or all-empty after trim → `undefined`, so the default roles apply.
 */
export function normalizeRuntimeRoleAllowlist(
  input: string[] | string | undefined,
): string[] | undefined {
  if (!input?.length) {
    return undefined
  }
  const out = trimRoleArray(typeof input === 'string' ? input.split(',') : input)
  return out.length > 0 ? out : undefined
}
