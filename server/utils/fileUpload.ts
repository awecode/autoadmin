import type { FieldSpec } from '#layers/autoadmin/server/utils/form'
import type { H3Event } from 'h3'
import { uploadFieldTypes } from '#layers/autoadmin/server/utils/form'
import { jsonResourceKeyFromAuditModelKey } from '#layers/autoadmin/server/utils/jsonAudit'
import { useJsonResourceRegistry } from '#layers/autoadmin/server/utils/jsonResourceRegistry'
import { useAdminRegistry } from '#layers/autoadmin/server/utils/registry'
import { assertAnyRoleAccessAllowed, normalizeRuntimeRoleAllowlist } from '#layers/autoadmin/server/utils/roleHelpers'
import { defaultImageExtensions } from '#layers/autoadmin/utils/fileTypes'
import { formatBytes } from '#layers/autoadmin/utils/string'
import { defu } from 'defu'
import { createError } from 'h3'

/** File types accepted when the field does not set its own, with the content type they are stored with. */
const contentTypes: Record<string, string> = {
  // Images
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.bmp': 'image/bmp',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.ico': 'image/x-icon',
  // Documents
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.rtf': 'application/rtf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
  '.epub': 'application/epub+zip',
  // Video
  '.mp4': 'video/mp4',
  '.m4v': 'video/x-m4v',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.mkv': 'video/x-matroska',
  '.ogv': 'video/ogg',
  // Audio
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
}

const defaultMaxSize = 100 * 1024 * 1024

export interface FileUploadRequest {
  fileName: string
  /** Model key, or `json:<key>` for a JSON resource. */
  modelKey?: string
  field?: string
  prefix?: string
  contentLength?: string
}

function refuse(statusCode: number, statusMessage: string, message = statusMessage) {
  return createError({ statusCode, statusMessage, message })
}

/** The registered settings of an upload field. Refuses unknown fields, other field types, and users who may not edit the model. */
function getUploadField(event: H3Event, modelKey: string, name: string): FieldSpec {
  const jsonKey = jsonResourceKeyFromAuditModelKey(modelKey)
  const cfg = jsonKey === undefined ? useAdminRegistry().get(modelKey) : useJsonResourceRegistry().get(jsonKey)
  if (!cfg) {
    throw refuse(404, `Model "${modelKey}" is not registered.`)
  }
  assertAnyRoleAccessAllowed(event, { roles: cfg.roles }, ['create', 'update'])
  // Same precedence as the forms: `fields` first, then `formFields`
  const definitions = [cfg.fields, cfg.update.formFields, 'create' in cfg ? cfg.create.formFields : undefined]
    .map(fields => (fields as (string | FieldSpec)[] | undefined)?.find(field => typeof field === 'object' && field.name === name) as FieldSpec | undefined)
  const field = defu({}, ...definitions) as Partial<FieldSpec>
  if (!field.type || !uploadFieldTypes.includes(field.type)) {
    throw refuse(400, `Field "${name}" does not accept uploads.`)
  }
  return field as FieldSpec
}

/**
 * Checks an upload before its body is read, against the field's `fileConfig` or the app-wide limits.
 * Returns where and as what to store the file. The content type comes from the file name, never from the browser.
 */
export function checkFileUpload(event: H3Event, request: FileUploadRequest): { prefix?: string, fileType?: string } {
  const config = useRuntimeConfig(event).autoadmin

  let field: FieldSpec | undefined
  if (request.modelKey && request.field) {
    field = getUploadField(event, request.modelKey, request.field)
  }
  else if (request.modelKey || request.field || config.fileUploadRequireField) {
    throw refuse(400, 'An upload must name its modelKey and field.')
  }
  const hasFileConfig = field?.type === 'image' || field?.type === 'file'
  const fileConfig = hasFileConfig ? field?.fileConfig : undefined

  let accept: string[] = [...Object.keys(contentTypes), ...normalizeRuntimeRoleAllowlist(config.fileUploadExtraTypes) ?? []]
  if (fileConfig?.accept?.length) {
    accept = fileConfig.accept
  }
  else if (field?.type === 'image' && !fileConfig?.accept) {
    accept = defaultImageExtensions
  }
  const extension = /\.[a-z0-9]+$/i.exec(request.fileName)?.[0].toLowerCase()
  if (!extension || !accept.some(accepted => accepted.toLowerCase() === extension)) {
    throw refuse(415, 'File type not allowed', extension ? `Files of type ${extension} are not allowed here.` : 'The file name has no extension.')
  }

  // The size must be known up front, as a stream cannot be stored without it
  if (!/^\d+$/.test(request.contentLength ?? '')) {
    throw refuse(411, 'Content-Length is required')
  }
  const maxSize = fileConfig?.maxSize || Number(config.fileUploadMaxSize) || defaultMaxSize
  if (Number(request.contentLength) > maxSize) {
    throw refuse(413, 'File is too large', `File is too large. The limit is ${formatBytes(maxSize)}.`)
  }

  return {
    prefix: hasFileConfig ? fileConfig?.prefix : request.prefix,
    fileType: contentTypes[extension],
  }
}
