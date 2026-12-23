import { z } from 'zod'
import { checkFileUpload } from '../../utils/fileUpload'
import uploadToObjectStorage from '../../utils/objectStorage'
import { assertFileUploadAllowed } from '../../utils/roleHelpers'

export default defineEventHandler(async (event) => {
  assertFileUploadAllowed(event)

  const contentLength = getRequestHeader(event, 'content-length')

  const query = await getValidatedQuery(event, z.object({
    prefix: z.string().optional(),
    modelKey: z.string().optional(),
    field: z.string().optional(),
    fileName: z.string().min(1, 'fileName is required in query params'),
  }).parse)
  const { prefix, fileType } = checkFileUpload(event, { ...query, contentLength })

  const stream = getRequestWebStream(event)

  if (!stream) {
    throw createError({
      statusCode: 400,
      statusMessage: 'No file body provided in the request',
    })
  }

  let url: string
  try {
    url = await uploadToObjectStorage(stream, {
      extension: query.fileName.split('.').pop() || 'bin',
      filename: query.fileName,
      fileType,
      prefix,
      contentLength,
    })
  }
  catch (error: any) {
    if (error?.message?.includes('Invalid storage path segment')) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid file path',
      })
    }
    throw error
  }

  return url
})
