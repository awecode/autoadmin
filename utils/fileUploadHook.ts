import type { InjectionKey } from 'vue'

/** Lets uploads know their form, and an upload hook read and write its other fields. */
export interface AutoadminFormBridge {
  /** The form's model, sent with uploads so the server can apply the field's `fileConfig`. */
  modelKey?: string
  getFieldValue: (name: string) => unknown
  setFieldValue: (name: string, value: unknown) => void
}

export const autoadminFormBridgeKey: InjectionKey<AutoadminFormBridge> = Symbol('autoadmin-form-bridge')

/** The registered field an upload is for. */
export interface AutoadminUploadTarget {
  /** Model key, or `json:<key>` for a JSON resource. */
  modelKey: string
  field: string
}

export interface AutoadminFileUploadedPayload {
  /** Form field name, for example `pdfFile`. */
  name: string
  /** The local file the admin picked, before upload. */
  file: File
  /** Stored URL returned by the upload endpoint. */
  url: string
  /** Undefined when the uploader is used outside an AutoForm. */
  form?: AutoadminFormBridge
}

declare module '#app' {
  interface RuntimeNuxtHooks {
    /** Called after a file or image field uploads successfully. Hooks run in the browser only. */
    'autoadmin:file-uploaded': (payload: AutoadminFileUploadedPayload) => void | Promise<void>
  }
}
