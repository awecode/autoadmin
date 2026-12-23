import type { H3Event } from 'h3'
import type { JWTPayload } from 'jose'
import { getRequestHeader } from 'h3'
import { createRemoteJWKSet, jwtVerify } from 'jose'

/** True when either setting is present, so a half-finished setup refuses everyone instead of letting them in. */
export function isCloudflareAccessConfigured(event: H3Event): boolean {
  const access = useRuntimeConfig(event).autoadmin.cloudflareAccess
  return Boolean(access?.teamDomain || access?.aud)
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined

/** Contents of the token Cloudflare Access adds to every request it lets through, or `undefined` when missing or not valid. */
export async function verifyCloudflareAccessToken(event: H3Event): Promise<JWTPayload | undefined> {
  const { teamDomain, aud } = useRuntimeConfig(event).autoadmin.cloudflareAccess
  const token = getRequestHeader(event, 'cf-access-jwt-assertion')
  if (!teamDomain || !aud || !token) {
    return undefined
  }
  const issuer = new URL(teamDomain).origin
  jwks ??= createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer))
  try {
    return (await jwtVerify(token, jwks, { issuer, audience: aud })).payload
  }
  catch {
    return undefined
  }
}
