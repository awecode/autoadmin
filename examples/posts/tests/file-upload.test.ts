import type { H3Event } from 'h3'
import { checkFileUpload } from '#layers/autoadmin/server/utils/fileUpload'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const MB = 1024 * 1024

let config: Record<string, unknown> = {}
vi.stubGlobal('useRuntimeConfig', () => ({ autoadmin: config, public: { autoadmin: { apiPrefix: '/api/autoadmin' } } }))
vi.spyOn(console, 'warn').mockImplementation(() => {})

const globals = globalThis as Record<string, any>
const originalRegistries = [globals.autoadminRegistry, globals.__autoadminJsonResources]
globals.autoadminRegistry = new Map([
  ['posts', {
    roles: { full: ['editor'] },
    fields: [
      { name: 'featuredImage', type: 'image', fileConfig: { accept: ['.jpg', '.PNG'], prefix: 'posts/', maxSize: 5 * MB } },
      { name: 'plainImage', type: 'image' },
      { name: 'attachment', type: 'file' },
      { name: 'manual', type: 'file', fileConfig: { accept: ['.pdf'], maxSize: 200 * MB } },
      { name: 'content', type: 'rich-text' },
      { name: 'title', type: 'text' },
    ],
    create: {},
    update: { formFields: ['title', { name: 'cover', type: 'image', fileConfig: { prefix: 'covers/' } }] },
  }],
])
globals.__autoadminJsonResources = new Map([
  ['site', { roles: { update: ['editor'] }, fields: [{ name: 'logo', type: 'image', fileConfig: { accept: ['.svg'], prefix: 'site/' } }], update: {} }],
])

function check(fileName: string, options: { modelKey?: string, field?: string, prefix?: string, size?: number | null, role?: string } = {}) {
  const { size = 1000, role = 'editor', ...request } = options
  const event = { context: { auth: { user: { role } } } } as unknown as H3Event
  return checkFileUpload(event, { fileName, contentLength: size === null ? undefined : String(size), ...request })
}

function status(...args: Parameters<typeof check>) {
  try {
    check(...args)
    return 200
  }
  catch (error: any) {
    return error.statusCode
  }
}

beforeEach(() => {
  config = { fileUploadRoles: [], defaultRoles: [], fileUploadMaxSize: 100 * MB, fileUploadExtraTypes: [], fileUploadRequireField: true }
})

afterAll(() => {
  ;[globals.autoadminRegistry, globals.__autoadminJsonResources] = originalRegistries
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('uploads for a field', () => {
  const image = { modelKey: 'posts', field: 'featuredImage' }

  it('follow its fileConfig', () => {
    expect(check('Photo.JPG', { ...image, prefix: 'elsewhere/' })).toEqual({ prefix: 'posts/', fileType: 'image/jpeg' })
    expect(status('photo.png', image)).toBe(200)
    expect(status('photo.webp', image)).toBe(415)
    expect(status('manual.pdf', image)).toBe(415)
    expect(status('photo.jpg', { ...image, size: 5 * MB })).toBe(200)
    expect(status('photo.jpg', { ...image, size: 5 * MB + 1 })).toBe(413)
  })

  it('may be larger than the app-wide limit', () => {
    expect(status('manual.pdf', { modelKey: 'posts', field: 'manual', size: 150 * MB })).toBe(200)
  })

  it('use the defaults for what fileConfig leaves out', () => {
    expect(status('a.webp', { modelKey: 'posts', field: 'plainImage' })).toBe(415)
    expect(check('a.png', { modelKey: 'posts', field: 'plainImage', prefix: 'elsewhere/' }).prefix).toBeUndefined()
    expect(status('a.docx', { modelKey: 'posts', field: 'attachment' })).toBe(200)
    expect(status('a.docx', { modelKey: 'posts', field: 'attachment', size: 101 * MB })).toBe(413)
    expect(check('a.mp4', { modelKey: 'posts', field: 'content', prefix: 'content/' })).toEqual({ prefix: 'content/', fileType: 'video/mp4' })
  })

  it('find fields from formFields and JSON resources', () => {
    expect(check('a.png', { modelKey: 'posts', field: 'cover' }).prefix).toBe('covers/')
    expect(check('a.svg', { modelKey: 'json:site', field: 'logo' }).prefix).toBe('site/')
    expect(status('a.png', { modelKey: 'json:site', field: 'logo' })).toBe(415)
  })

  it('are refused for unknown fields, other field types, and users who may not edit the model', () => {
    expect(status('a.png', { modelKey: 'nope', field: 'featuredImage' })).toBe(404)
    expect(status('a.png', { modelKey: 'posts', field: 'nope' })).toBe(400)
    expect(status('a.png', { modelKey: 'posts', field: 'title' })).toBe(400)
    expect(status('a.png', { modelKey: 'posts' })).toBe(400)
    expect(status('a.png', { field: 'featuredImage' })).toBe(400)
    expect(status('a.png', { ...image, role: 'author' })).toBe(403)
  })
})

describe('uploads that name no field', () => {
  it('are refused by default', () => {
    expect(status('a.png')).toBe(400)
  })

  it('use the app-wide limits without fileUploadRequireField', () => {
    config.fileUploadRequireField = false
    expect(check('a.pdf', { prefix: 'content/' })).toEqual({ prefix: 'content/', fileType: 'application/pdf' })
    for (const name of ['a.html', 'a.HTM', 'a.js', 'a.xhtml', 'a.exe', 'a.png.html', 'a.png/', 'a.', 'noextension']) {
      expect(status(name), name).toBe(415)
    }
    expect(status('a.pdf', { size: 100 * MB })).toBe(200)
    expect(status('a.pdf', { size: 100 * MB + 1 })).toBe(413)
  })

  it('follow the runtime config', () => {
    config.fileUploadRequireField = false
    config.fileUploadExtraTypes = '.zip, .psd'
    config.fileUploadMaxSize = 10
    expect(status('a.zip', { size: 10 })).toBe(200)
    expect(status('a.zip', { size: 11 })).toBe(413)
    config.fileUploadMaxSize = '100MB'
    expect(status('a.zip', { size: 101 * MB })).toBe(413)
  })
})

it('refuses uploads without a size', () => {
  expect(status('a.png', { modelKey: 'posts', field: 'featuredImage', size: null })).toBe(411)
})
