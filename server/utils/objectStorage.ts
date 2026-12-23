import process from 'node:process'
import { Crypto } from '@peculiar/webcrypto'
import { v4 as uuid } from 'uuid'
import { r2Backend } from './r2'
import { s3Backend } from './s3'

if (typeof globalThis.crypto === 'undefined') {
  globalThis.crypto = new Crypto()
}

/** Percent-encode each path segment for HTTP URLs; preserves `/`. Not for R2 binding keys. */
export function encodeObjectKeyForUrl(key: string): string {
  return key.split('/').map(segment => encodeURIComponent(segment)).join('/')
}

/** Strip weak/strong quote wrappers from HTTP ETag values. */
export function normalizeObjectStorageEtag(etag: string | null | undefined): string | undefined {
  if (etag == null) {
    return undefined
  }
  const trimmed = String(etag).trim()
  if (!trimmed) {
    return undefined
  }
  return trimmed.replace(/^W\//i, '').replaceAll('"', '')
}

/** R2 Worker binding named `R2` when present; otherwise S3-compatible credentials from `runtimeConfig.s3`. */
export function getObjectStorageBackend() {
  // @ts-expect-error - globalThis is not typed
  const binding = process.env.R2 || globalThis.__env__?.R2 || globalThis.R2
  return binding ? r2Backend : s3Backend
}

function normalizePath(path: string): string {
  const normalized = path
    .replaceAll('\\', '/')
    .replace(/^\/+|\/+$/g, '')
  if (!normalized) {
    return ''
  }
  const parts = normalized.split('/').filter(Boolean)
  if (parts.some(part => part === '.' || part === '..')) {
    throw new Error('Invalid storage path segment.')
  }
  return parts.join('/')
}

const USE_UUID_FILENAMES = false
const OVERWRITE_FILENAME = false
const MAX_FILENAME_COLLISION_ATTEMPTS = 1000

const inlineTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/svg+xml']

export default async function uploadToObjectStorage(file: ReadableStream | Blob | ArrayBuffer, config?: {
  extension?: string
  filename?: string
  fileType?: string
  prefix?: string
  contentLength?: string
}) {
  const backend = getObjectStorageBackend()
  const client = backend.getClient()

  const prefix = normalizePath(config?.prefix || '')

  let fullFileName: string
  if (config?.filename && !USE_UUID_FILENAMES) {
    const filename = normalizePath(config.filename)
    const baseFileName = prefix ? `${prefix}/${filename}` : filename
    fullFileName = baseFileName

    if (!OVERWRITE_FILENAME) {
      // Check if file exists and find available filename with incremental numbers
      let counter = 0
      let testFileName = fullFileName

      let fileExists = await backend.checkIfFileExists(client, testFileName)

      while (fileExists) {
        if (counter >= MAX_FILENAME_COLLISION_ATTEMPTS) {
          throw new Error(
            `Could not find an available filename after ${MAX_FILENAME_COLLISION_ATTEMPTS} attempts.`,
          )
        }
        counter++

        // Split filename and extension
        const lastDotIndex = baseFileName.lastIndexOf('.')
        if (lastDotIndex > 0) {
          const nameWithoutExt = baseFileName.substring(0, lastDotIndex)
          const extension = baseFileName.substring(lastDotIndex)
          fullFileName = `${nameWithoutExt}-${counter}${extension}`
        }
        else {
          fullFileName = `${baseFileName}-${counter}`
        }

        testFileName = fullFileName
        fileExists = await backend.checkIfFileExists(client, testFileName)
      }
    }
  }
  else {
    const filename = uuid()
    fullFileName = prefix ? `${prefix}/${filename}` : filename
    if (config?.extension) {
      fullFileName = `${fullFileName}.${config.extension}`
    }
  }

  const headers: Record<string, string> = {
    'X-Amz-Acl': 'public-read',
  }

  if (config?.contentLength) {
    headers['Content-Length'] = config.contentLength
  }

  if (config?.fileType) {
    headers['Content-Type'] = config.fileType
    if (inlineTypes.includes(config.fileType)) {
      headers['Content-Disposition'] = 'inline'
    }
  }

  await backend.put(client, fullFileName, file as BodyInit, headers)
  return backend.getPublicUrl(fullFileName)
}
