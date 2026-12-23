# AutoAdmin

**Automatic CRUD interfaces, generated from your Drizzle schema.**

AutoAdmin generates a complete admin panel from your existing Drizzle schema - list views with search, filters, sorting, and pagination; create and update forms with validation; relation dropdowns; file and image uploads; and a rich text editor. A single registration is enough for a model:

```ts
registry.register(posts)
```

There is no code generation step, no separate admin service, and no UI to build by hand. AutoAdmin runs inside your Nuxt application as a layer, so it deploys wherever your application deploys and can integrate with your existing authentication. This makes it well suited for back-offices, dashboards, and internal tools.

## Features

- **Schema-driven CRUD** - list, create, update, and delete views inferred from your Drizzle tables, including column types, enums, and defaults. Any field can be overridden (rich text, image, file, textarea, and more).
- **Relationship support** - foreign keys, many-to-many, and one-to-many relations render as searchable dropdowns in forms and filters.
- **Complete list views** - search, filters, column sorting, pagination, bulk actions, aggregates, drag-and-drop ordering, and custom cell rendering.
- **Files and media** - image and file uploads to any S3-compatible storage, and a WYSIWYG editor with image uploads, embeds, and float layouts.
- **Extensibility** - lifecycle hooks, persistent row filters (`baseWhere`), role-based access, automatic slug generation, reusable CRUD services for custom API routes, and [opt-in audit logs](./docs/audit-log.md).
- **JSON admin** - manage JSON-backed settings and lists (stored in local files, a GitHub repository, or S3/ S3-compatible object storage / R2) with the same auto-generated forms, useful for site configuration, feature flags, or content that does not belong in the database. See [docs/json-admin.md](./docs/json-admin.md).
- **SQLite, PostgreSQL, D1, libsql** - SQLite and its variants (including Cloudflare D1 and libsql), plus PostgreSQL.

Built with [Nuxt](https://nuxt.com/), [Drizzle](https://orm.drizzle.team/), [Nuxt UI](https://ui.nuxt.com/), and [Zod](https://zod.dev/).

## Quick Start

*Requirements: a Nuxt project with Drizzle configured and a supported Drizzle schema.* (Drizzle v1 RC support is being worked in [drizzlev1](https://github.com/awecode/autoadmin/tree/drizzlev1) branch.)

**1. Add AutoAdmin as a layer** in your `nuxt.config.ts`, pinned to the latest [release tag](https://github.com/awecode/autoadmin/tags):

```ts
export default defineNuxtConfig({
  extends: [
    ['github:awecode/autoadmin#v1.7.0', { install: true }],
  ],
})
```

Always keep the tag. Without it, any new build can pull in a newer version.

Or install it through `package.json`, so your lockfile holds the exact commit and its dependencies are installed with yours:

```bash
pnpm add 'github:awecode/autoadmin#v1.7.0'
```

```ts
export default defineNuxtConfig({
  extends: ['nuxt-autoadmin'],
})
```

<details>
<summary>Copying the layer into your project (not recommended)</summary>

A copy gets no updates or security fixes until you replace it by hand, and local changes make that harder. Only do this if you must change AutoAdmin itself.

```bash
npx -y giget 'gh:awecode/autoadmin#v1.7.0' layers/autoadmin
rm -rf layers/autoadmin/examples
npx -y nypm add @awecode/autoadmin@file:layers/autoadmin
npx -y nypm install
```

With pnpm, skip the two `nypm` commands. Add `layers/*` to `packages` in `pnpm-workspace.yaml` and run `pnpm install`.

Nuxt loads everything in `layers/` by itself, so `extends` is not needed.

</details>

**2. Configure the database connection** with the `NUXT_DATABASE_URL` environment variable:

```
NUXT_DATABASE_URL=file:server/db/db.sqlite
# OR for Postgres
NUXT_DATABASE_URL=postgresql://postgres:password@localhost:5432/dbname
```

A Cloudflare D1 binding named `DB` is detected automatically.

**3. Register your models** in a Nitro plugin:

```ts
// server/plugins/admin.ts
import { posts, users } from '~~/server/db/schema'

export default defineNitroPlugin(() => {
  const registry = useAdminRegistry()
  registry.register(users)
  registry.register(posts)
})
```

**4. Connect your login.** Only a user with the role `admin` can use AutoAdmin, so set the signed-in user in a server middleware:

```ts
// server/middleware/auth.ts
export default defineEventHandler(async (event) => {
  const user = await getMyUser(event) // your own function
  if (user) {
    event.context.auth = { user: { id: user.id, email: user.email, role: user.role } }
  }
})
```

Cloudflare Access is supported too. To try AutoAdmin on your computer without a login, put `NUXT_AUTOADMIN_ALLOW_UNAUTHENTICATED=true` in your local `.env`. See [authentication](docs/authentication.md).

**5. Open** `/admin` to access the generated admin interfaces for the registered tables.

## What Gets Inferred

AutoAdmin derives form controls directly from column types: text and number inputs, boolean toggles, date and datetime pickers, enum selects, and foreign-key dropdowns are all generated automatically. Here is an example schema for SQLite demonstrating various column types.

```ts
// server/db/schema.ts
import { sql } from 'drizzle-orm'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

// An enum-like definition for the 'status' column
export const postStatusEnum = ['Draft', 'Published', 'Archived'] as const

export const users = sqliteTable('users', {
  id: integer().primaryKey({ autoIncrement: true }),
  name: text().notNull(),
  email: text().notNull().unique(),
})

export const posts = sqliteTable('posts', {
  id: integer().primaryKey({ autoIncrement: true }),
  // Text field
  title: text().notNull(),
  content: text(),
  featuredImage: text(),
  attachment: text(),
  // Number field
  views: integer().default(0),
  // Boolean field
  isPublished: integer({ mode: 'boolean' }).default(false),
  // Date field (as timestamp for sqlite)
  publishedOn: integer({ mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  // Datetime field (as timestamp_ms for sqlite)
  createdAt: integer({ mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch()*1000)`),
  // Enum field
  status: text({ enum: postStatusEnum }).default('Draft'),
  // Foreign key relationship
  authorId: integer().references(() => users.id),
})
```

Here is the equivalent PostgreSQL version.

```ts
// server/db/schema.ts
import { boolean, date, integer, pgEnum, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core'

const postStatusEnum = pgEnum('post_status', ['Draft', 'Published', 'Archived'])

export const users = pgTable('users', {
  id: serial().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
})

export const posts = pgTable('posts', {
  id: serial().primaryKey(),
  title: text().notNull(),
  content: text(),
  featuredImage: text(),
  views: integer().default(0),
  isPublished: boolean().default(false),
  publishedOn: date({ mode: 'date' }).notNull(),
  createdAt: timestamp({ withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  status: postStatusEnum().default('Draft'),
  authorId: integer().references(() => users.id),
})
```

Register both models as shown in the [Quick Start](#quick-start) and open `/admin` to get list views and forms for users and posts.

## JSON Admin

In addition to database tables, AutoAdmin can manage JSON files with the same auto-generated forms and list views, for site settings, feature flags, navigation menus, or small content collections. Files can be stored locally, in a GitHub repository (where each edit becomes a commit), or in object storage (R2 binding or S3-compatible API). Resources are defined with a Zod schema and registered in the same manner as database models. **More here:** [docs/json-admin.md](./docs/json-admin.md).

## Audit Logs

Opt-in activity logging for admin writes. **Guide:** [docs/audit-log.md](./docs/audit-log.md).

## Specifying Custom Field Types

While AutoAdmin infers types from your Drizzle schema, you can override them for more control over the UI. For example, you may want to change a text field to a textarea, a rich-text editor, or an image uploader. Use the fields option during registration.

```ts
// server/plugins/admin.ts
import { posts, users } from '~~/server/db/schema'

export default defineNitroPlugin(() => {
  const registry = useAdminRegistry()
  registry.register(users)

  registry.register(posts, {
    fields: [
      {
        name: 'content',
        type: 'rich-text',
      },
      {
        name: 'featuredImage',
        type: 'image',
      },
      {
        name: 'attachment',
        type: 'file',
      },
      // other fields will be auto-inferred
    ]
  })
})
```

## Table/Model Registration Options

This is the main configuration object passed to `registry.register(model, options)`. All options are optional.

Role-based access for registered models is configured with the `roles` option. See the [role access guide](docs/autoadmin-roles.md).

| Key                    | Type                       | Default               | Description                                                                                                                                                    |
| ---------------------- | -------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`                | `string`                   | Table name            | Display name for the model (e.g., in the sidebar).                                                                                                             |
| `key`                  | `string`                   | tableName             | Unique identifier for the model. Used in URLs and API endpoints. Pass if you have two models with the same table name.                                         |
| `icon`                 | `string`                   | `undefined`           | Iconify icon name. Auto-detected for common names.                                                                                                             |
| `order`                | `number`                   | `0`                   | Display order in the sidebar and dashboard index. Lower numbers come first; negatives float to the top, positives push down. Ties preserve registration order. |
| `labelColumnName`      | `string`                   | `name`, `title`, etc. | Column used for display labels in relationships and select options.                                                                                            |
| `lookupColumnName`     | `string`                   | `id`                  | The primary or unique key used to fetch single records.                                                                                                        |
| `slugFields`           | `Record<string, string[]>` | `undefined`           | Auto-generate URL-friendly slugs from other fields. [Reference ↗](#automatic-slug-generation-slugfields)                                                       |
| `reservedSlugs`        | `string[]`                 | `undefined`           | Slugs that cannot be used as-is; they get a suffix like a taken slug. [Reference ↗](#reserved-slugs)                                                          |
| `warnOnUnsavedChanges` | `boolean`                  | `false`               | Prompt user before leaving a form with unsaved changes.                                                                                                        |
| `list`                 | `Partial<ListOptions>`     | `{}`                  | Configuration for the list/table view. [Reference ↗](#list-view-configuration)                                                                                 |
| `create`               | `Partial<CreateOptions>`   | `{}`                  | Create form configuration. [Reference ↗](#form-configuration-create-update-formfields)                                                                         |
| `update`               | `Partial<UpdateOptions>`   | `{}`                  | Edit form configuration. [Reference ↗](#form-configuration-create-update-formfields)                                                                           |
| `delete`               | `Partial<DeleteOptions>`   | `{}`                  | Configuration for the delete action. [Reference ↗](#delete-configuration-delete)                                                                               |
| `fields`               | `FieldSpec[]`              | `undefined`           | Overwrite how columns are handled in the UI. [Reference ↗](#overriding-field-behavior-with-fields)                                                             |
| `sortField`            | `string`                   | `undefined`           | Column name (integer) used for drag-drop ordering. [Reference ↗](#drag-drop-ordering-sortfield)                                                                |
| `baseWhere`            | `function`                 | `undefined`           | Persistent row filter (Drizzle `SQL`) on list/detail/update/delete. [Reference ↗](#record-filter-basewhere)                                                    |
| `getAbsoluteUrl`       | `(record) => string \| { url, label }` | `undefined`           | Public URL for “View on site” on the update form (path or absolute URL). [Reference ↗](#view-on-site-getabsoluteurl)                                           |
| `audit`                | `boolean` or `object`      | `undefined`           | Per-model audit override. Inherit global `configureAudit({ enabled: true })`, or set `true` / options / `false` to opt out. [Guide ↗](docs/audit-log.md) |
| `formFields`           | `(string \| FieldSpec)[]`  | `undefined`           | Form field configuration. [Reference ↗](#form-configuration-create-update-formfields)                                                                          |
| `schema`               | `ZodObject`                | `undefined`           | Validation schema for create and update forms. [Reference ↗](#custom-validation-schema-schema)                                                                 |
| `m2m`                  | `Record<string, Table>`    | `undefined`           | Defines many-to-many relationships to enable on form and detail view. [Reference ↗](#many-to-many-m2m)                                                         |
| `o2m`                  | `Record<string, Table>`    | `undefined`           | Defines one-to-many relationships to enable on form and detail view. [Reference ↗](#one-to-many-o2m)                                                           |
| `roles`                | `string[]` or object       | `undefined`           | Optional per-model role allowlists (`string[]` = full access for those roles). Without it, admins only. [Guide ↗](docs/autoadmin-roles.md)                                              |

## Overriding Field Behavior with `fields`

The `fields` option allows you to customize the appearance and behavior of a model's columns across the entire admin interface, affecting list, detail, and form views, wherever applicable. It takes an array of `FieldSpec` objects.

If a column from your schema is not included in this array, its settings will be inferred automatically.

Example:

```ts
registry.register(posts, {
  fields: [
  // Customize the 'content' field to use a rich-text editor
    {
      name: 'content',
      type: 'rich-text',
      label: 'Post Body',
      inputAttrs: {
        placeholder: 'Start writing your masterpiece...',
        disabledHeadingLevels: [1, 2],
      }
    },
    // Customize the 'featuredImage' to be an image uploader
    {
      name: 'featuredImage',
      type: 'image',
      help: 'Upload an image with a 16:9 aspect ratio.',
      fileConfig: {
        prefix: 'post-images/', // Subdirectory in your storage bucket
        accept: ['.jpeg', '.png'],
        maxSize: 5 * 1024 * 1024 // 5MB
      },
      fieldAttrs: {
        class: 'w-1/2' // uses half width in forms
      }
    }
  ]
})
```

### `fields` object definition (`FieldSpec`)

```ts
type FieldType = 'text' | 'email' | 'url' | 'number' | 'boolean' | 'date' | 'datetime-local' | 'select' | 'json' | 'file' | 'blob' | 'image'

interface FieldSpec {
  // The column name from your Drizzle schema
  name: string
  // The display label for the field. Defaults to a capitalized version of the name
  label?: string
  // The UI component type to use for this field
  type: FieldType
  // Attributes for the field's wrapper (Nuxt UI's UFormField), mainly its width in the form, e.g. { class: 'md:w-1/2' }
  fieldAttrs?: Record<string, any>
  // Attributes and props for the input component (Nuxt UI's UInput, USelectMenu, the rich text editor, the uploader, etc.),
  // e.g. placeholder, rows, or rich text options like disabledHeadingLevels
  inputAttrs?: Record<string, any>
  // 'relation-many' fields only: list the selected items one per line below the dropdown
  selectedList?: boolean
  // Help text displayed below the input.
  help?: string
  // Description for form field
  description?: string
  // Hint for form field
  hint?: string
  // Configuration for file or image uploads.
  fileConfig?: {
    // Storage path prefix for object storage bucket
    prefix?: string
    // Allowed file extensions as array of strings starting with a period `.` - client-side only validation
    accept?: `.${string}`[]
    // Maximum file size in bytes - client-side only validation
    maxSize?: number
  }
  // Automatically inferred using drizzle-zod, if not specified; defines if the field is required
  required?: boolean
  // Automatically inferred using drizzle-zod; defines the validation rules for the field
  rules?: Record<string, unknown>
  // Automatically inferred for enums and relations; defines the options for the field
  options?: (string | number | { label?: string, value: string | number, count?: number })[]
  // Disables the field while another field's value matches; see Conditional Fields
  disabledWhen?: FieldCondition
  // Disables the field in these form modes; see Conditional Fields
  disabledOn?: ('create' | 'update')[]
  // Hides the field while another field's value matches; see Conditional Fields
  hiddenWhen?: FieldCondition
  // Relation fields: limit and order the dropdown choices; see Relation Dropdown Choices
  choices?: { where?: SQL | (ctx => SQL), orderBy?: SQL | Column | (SQL | Column)[] }
}
```

### Field Types

The `type` property in `FieldSpec` determines which form input component is rendered.

**Field Types:**

- `text`: Standard text input. Auto-inferred for `text` type database columns.
- `url`: A URL input. The browser checks that the value is a valid URL before the form is submitted.
- `number`: A number input. Auto-inferred for `integer`, `real`, `numeric`, `bigint` type database columns.
- `boolean`: A checkbox. Auto-inferred for `boolean` type database columns.
- `select`: A dropdown menu. Auto-inferred for enums.
  Give options a `label` to show it instead of the stored value. Labels set in the top-level `fields` also show in the list and in its filter:

  ```ts
  fields: [
    { name: 'role', type: 'select', options: [{ label: 'Administrator', value: 'admin' }, { label: 'Editor', value: 'editor' }] },
  ]
  ```
- `date`: A date picker. Auto-inferred for sqlite integer with mode `timestamp`.
- `datetime-local`: A date and time picker. Auto-inferred for sqlite `integer` with mode `timestamp_ms`.
- `json`: A text area for JSON input. Auto-inferred for sqlite `text` with mode `json`.
- `textarea`: A multi-line text input.
- `rich-text`: A WYSIWYG editor with tiptap editor.
- `image`: An image uploader with preview. Text with path to the image in object storage is saved to the database.
- `file`: A generic file uploader. Text with path to the file in object storage is saved to the database.
- `blob`: A binary data uploader saved to the database.

#### File & Image Uploads (fileConfig)

When using the `image` or `file` field type, you can optionally provide a `fileConfig` object to specify upload constraints.

By default, `image` type fields accept files with extensions - `.jpg`, `.jpeg`, `.png`, `.svg`.

By default, `file` type fields accept images, PDF, office documents, text files, video and audio. Set `accept` for anything else, or add types for the whole app with `fileUploadExtraTypes`.

The browser and the server both check the type and the size. The type is decided by the file extension. Without `maxSize`, the limit is 100 MB (`fileUploadMaxSize`).

A preview dialog is implemented for images, and files with extensions - `.pdf`, `.txt`, `.md`.

```
// Example for an image field
{
  name: 'featuredImage',
  type: 'image',
  help: 'Upload a JPG or PNG, max 2MB.',
  fileConfig: {
    // A prefix for the storage path in your bucket
    prefix: 'post-images/',
    // List of allowed file extensions
    accept: ['.jpg', '.svg'],
    // Maximum file size in bytes
    maxSize: 2 * 1024 * 1024 // 2MB
  }
}
```

##### Uploads from your own pages

Every upload names the registered field it is for, and the server applies that field's `fileConfig`. Uploads that name no field are refused.

AutoAdmin's forms do this for you. So do your own forms, if they pass the fields of AutoAdmin's form spec to `<AutoFormField>`, or a field's `fileConfig` and `name` to `<Uploader>`. Anywhere else, name the field yourself:

- `<Uploader>`: add `modelKey` to `config`. Its `name` must be the field name.
- `<EditorRichText>`: pass `:upload-target="{ modelKey, field }"`.
- `uploadFile(file, prefix, { modelKey, field })` in editor extensions.
- Your own request: `POST {apiPrefix}/file-upload?modelKey=posts&field=featuredImage&fileName=photo.jpg`, with the file as the body.

Use `json:<key>` as the `modelKey` of a JSON resource. The user needs the `create` or `update` role on the model. For `image` and `file` fields the file is stored under the field's own `prefix`.

To accept uploads that name no field, set `runtimeConfig.autoadmin.fileUploadRequireField` to `false`. They only get the app-wide limits.

When using file and image uploads, you need to configure object storage as described in the [Object Storage Configuration](#object-storage-configuration) section.

#### Conditional Fields (disabledWhen, hiddenWhen)

A field can be disabled or hidden while another field in the same form has a given value. The condition is checked in the browser as the admin edits the form.

```ts
interface FieldCondition {
  // The other field's name
  field: string
  // Holds when the value is one of these
  in?: unknown[]
  // Holds when the value is none of these
  notIn?: unknown[]
  // true: holds when the value is empty (undefined, null, '' or []); false: when it is not
  empty?: boolean
}
```

Every key given must hold. In this example, a notification goes to a topic or to some users: picking users disables the topic, and picking a topic other than `none` disables the users.

```ts
registry.register(notifications, {
  m2m: { recipients: notificationRecipients },
  fields: [
    {
      name: 'topic',
      type: 'select',
      options: ['none', 'news', 'offers'],
      disabledWhen: { field: '___recipients___userId', empty: false },
    },
    {
      name: '___recipients___userId',
      type: 'relation-many',
      disabledWhen: { field: 'topic', empty: false, notIn: ['none'] },
    },
  ],
})
```

A disabled or hidden field keeps its value, and the value is still submitted. Validate the combination on the server too, such as in a `create.before` hook.

To disable a field in one form mode instead, use `disabledOn`. For example, `disabledOn: ['create']` lets a field be edited only after the record is created.

## List View Configuration

The `list` option allows you to customize the data table view for a model. If neither `fields` nor `columns` are defined in `list` option, fields are automatically inferred. Automatic inference includes all fields except primary autoincrement columns, timestamp columns with default values, and foreign keys.

```ts
async function popularity(db: AdminDbType, obj: typeof posts.$inferSelect) {
  return `${obj.views} views`
}

async function isArchived(db: AdminDbType, obj: typeof posts.$inferSelect) {
  return obj.status === 'Archived'
}

registry.register(posts, {
  list: {
    // Only show these specific columns in the table
    fields: [
      'title',
      // Access a related field from the 'users' table
      'authorId.email',
      // Column with custom labels
      {
        field: 'isPublished',
        label: 'Published?'
      },
      // A custom function
      {
        field: isArchived,
        type: 'boolean',
      },
      // A custom function with sort key
      {
        field: popularity,
        sortKey: 'views',
      },
      // Related column with sorting on foreign table
      {
        field: 'authorId.name',
        // label is auto inferred as `Author Name`
        sortKey: 'authorId.email',
      }
    ],

    // Search by title and author's email, else automatically searches on `title` as inferred `lookupColumnName`
    searchFields: ['title', 'authorId.email'],

    // Filter by publication status and author, foreign key relations are automatically detected
    filterFields: ['isPublished', 'authorId'],

    // Add a custom action to perform on selected rows
    bulkActions: [{
      label: 'Publish Selected',
      icon: 'i-lucide-check-circle',
      action: async (db, rowIds) => {
        await db.update(posts).set({ isPublished: true }).where(inArray(posts.id, rowIds as number[]))
        return { message: `${rowIds.length} posts published.`, refresh: true }
      },
    }],

    // Customize the search bar placeholder
    searchPlaceholder: 'Search by title or author email...'
  }
})
```

### `list` options

`fields: (string | function | ListFieldDef)[]` -
An array defining the columns to display. An item can be:

- A string representing a column name (e.g., 'title').
- A dot-notation string for a related field (e.g., 'authorId.email').
- A function that returns a value for the column in list view. See `isArchived` example above.
- An object (ListFieldDef) for more control, allowing you to set a custom label, type hint, sortKey, or a custom rendering field function. See examples above. `field` value in this object can be a string (column name or dot-notation relation string), or a function.

`enableSearch: boolean` (Default: `true`) -
Toggles search functionality.

`enableSort: boolean` (Default: `true`) -
Toggles sorting functionality. See [List Sorting](#list-sorting) for more details.

`defaultOrdering: string` (Default: `undefined`) -
Initial sort when the URL has no `?sort=` (e.g. `'publishedAt:desc'`). See [Default ordering](#default-ordering-listdefaultordering).

`searchFields: string[]` (Default: `[labelColumnName]`) -
An array of column names (including relational fields in dot-notation) to search against.

`searchPlaceholder: string` (Default: 'Search ...') -
Placeholder text for the search input.

`enableFilter: boolean` (Default: `true`) -
Toggles the visibility of the filter controls. Setting to false disables default filters as well.

`filterFields: (string | FilterFieldDef)[]` -
An array of fields to generate filters for. If not specified, filters are automatically generated for enums, date fields (as date ranges), and boolean fields unless `enableFilter` is false. You can also define custom filters. See [List Filters](#list-filters) for more details.

`bulkActions: object[]` -
See [List Bulk Actions](#list-bulk-actions) for more details.

`showCreateButton: boolean` (Default: `true`) -
Toggles the visibility of the "Create New" button on the list page.

`title: string` (Default: Table Name as Title Case) -
Page heading and document title for list page.

### Custom Cells (`cell`)

Use `cell` to control how a column looks. Cells run in the browser, so register them with `useAdminClient` in a Nuxt plugin.

```ts
// app/plugins/admin.ts
import { useAdminClient } from '#layers/autoadmin/composables/adminClient'
import { h } from 'vue'

export default defineNuxtPlugin(() => {
  const { register } = useAdminClient()

  register('posts', {
    list: {
      fields: [
        // Text
        { field: 'views', cell: ({ row }) => `${row.original.views} views` },
        // Formatting, links and components
        { field: 'title', cell: ({ row }) => h('b', row.original.title) },
      ],
    },
  })
})
```

A string is shown as text, so HTML tags in it are not rendered. Use `h()` for formatting. To render raw HTML, return `h('div', { innerHTML: html })`, and only with HTML you trust. Never build it from values that users can enter.

## Form Configuration (create, update, formFields)

Control the fields and behavior of create and update forms using the `create`, `update`, and `formFields` options.

The `create` and `update` objects allow you to enable/disable forms or specify a unique set of fields for each.

- `create: Partial<CreateOptions>` - Configuration for the "Create New" form.
- `update: Partial<UpdateOptions>` - Configuration for the "Edit" form.

Both options share these properties:

- `enabled: boolean` (Default: `true`) - Toggles the create/update functionality.
- `warnOnUnsavedChanges: boolean` (Default: `false`) - Prompts the user before navigating away from a form with unsaved changes. Top-level `warnOnUnsavedChanges` configuration can be used instead of defining separately for `create` and `update`
- `formFields: (string | FieldSpec)[]` - An array defining the specific fields for that form.
- `schema?: ZodObject` - Zod schema used to validate the form. Defaults to the schema generated from the table. Top-level `schema` can be used instead of defining separately for `create` and `update`. See [Custom Validation Schema](#custom-validation-schema-schema).
- `where?: (db, ctx) => SQL` (`update` only) - Rows that can be edited. See [Allow Actions per Row](#allow-actions-per-row-where).
- `before?: async (db, ctx) => ctx.data | void` - Runs on the server before validation and persistence. Return a replacement payload to modify what gets validated and written.
- `after?: async (db, ctx) => void` - Runs on the server after the record and its configured relations have been saved successfully.

The top-level `formFields` option is a convenient shortcut to apply the same field configuration to both create and update forms.

`formFields` is an array of field spec as defined in [Overriding Field Behavior with fields](#overriding-field-behavior-with-fields).

### Custom Validation Schema (`schema`)

By default, create and update forms are validated with a Zod schema generated from the table by `drizzle-zod`. Set `schema` to replace it for both forms, or `create.schema` / `update.schema` for one of them, for example to change a validation message or add a rule.

Build it with `createInsertSchema` from `drizzle-zod` and override only the columns you need. The other columns keep their generated rules.

```ts
// server/plugins/admin.ts
import { createInsertSchema } from 'drizzle-zod'
import { z } from 'zod'
import { events } from '~~/server/db/schema'

const eventSchema = createInsertSchema(events, {
  // Replace a column's schema
  startsAt: z.date({ error: 'Required' }),
  // Or refine the generated one
  title: schema => schema.min(3),
})

registry.register(events, {
  schema: eventSchema,
})
```

Without the override above, an empty required date shows "Please select a date". With it, the form shows "Required".

Notes:

- The schema replaces the generated one completely, and the form's fields come from it. A column left out of the schema is left out of the form, and a column marked required in the schema is required in the form. This is why starting from `createInsertSchema` is recommended. To leave a column out on purpose, use `.omit({ column: true })`.
- Custom messages are shown in the form, whether set on the type, like `z.date({ error: 'Required' })`, or on a check, like `.min(3, 'Too short')` or `z.url('Enter a full URL')`. A message given as a function, like `.min(3, { error: iss => ... })`, is not shown. The form shows Zod's default message for that check instead.
- Rules added with `.refine()` or `.superRefine()` are checked when the form is saved, not while editing. The error shows on the field named in `path`, or in the error toast if there is no `path`. For example, `schema.refine(d => d.endsAt > d.startsAt, { message: 'Must be after the start date', path: ['endsAt'] })`.
- `create.schema` and `update.schema` take precedence over `schema`. For example, set `schema` for both forms and `update.schema` for a different update form.

## Automatic Slug Generation (`slugFields`)

The `slugFields` option enables automatic generation of URL-friendly slugs from other form fields. This is particularly useful for creating SEO-friendly URLs from titles, names, or other text fields.

```ts
registry.register(posts, {
  slugFields: {
    slug: ['title', 'publishedOn'] // You can also use a single field like `'slug': ['title']`
  }
})
```

### Auto-Unique Slugs

By default, AutoAdmin ensures slug uniqueness automatically. When a record is saved and the slug collides with an existing one, a numeric suffix is appended (`-1`, `-2`, etc.) until the value is unique. This uses an optimistic approach; no extra database query is made unless the insert/update actually fails with a unique constraint violation.

For example, if `my-post` already exists, saving another record with the same slug produces `my-post-1`. If `my-post-1` also exists, it becomes `my-post-2`, and so on.

This behavior is **enabled by default** and can be disabled via environment variable or Nuxt runtime config:

```bash
# .env
NUXT_AUTOADMIN_AUTO_UNIQUE_SLUGS=false
```

Or in `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  runtimeConfig: {
    autoadmin: {
      autoUniqueSlugs: false,
    },
  },
})
```

When disabled, duplicate slugs will result in a standard unique constraint validation error returned to the user.

### Reserved Slugs

Use `reservedSlugs` to keep slugs that would clash with your own routes, such as `admin` or `new`, out of a model:

```ts
registry.register(posts, {
  slugFields: { slug: ['title'] },
  reservedSlugs: ['admin', 'new', 'search'],
})
```

A reserved slug is treated as if a record already used it. Saving a post titled "New" produces `new-1`, or `new-2` if `new-1` is taken. The check is case-insensitive and applies to every field in `slugFields`. Suffixed values are checked too, so reserving `new-1` skips it as well.

Unlike collisions, reserved slugs are checked before the record is saved, because the database has no row to reject them. When auto-unique slugs are disabled, a reserved slug returns a validation error on the slug field instead of a suffix.

On update, a slug the record already has is left alone, so existing rows are not renamed when you reserve their slug later. Changing a slug to a reserved value gets the suffix.

## Rich Text Editor Configuration

The `rich-text` field type renders a full-featured Tiptap editor. Configuration options can be provided in two ways:

- **Server-side** via `inputAttrs` in the admin registry -- for serializable options like `placeholder` and `disabledHeadingLevels`.
- **Client-side** via `useAdminClient` -- for non-serializable options like Tiptap extensions, toolbar items, and render functions.

When both are provided, they are deep-merged. Server-side `inputAttrs` take priority for scalar values, while array options (`extensions`, `extraFixedToolbarItems`, `extraBubbleToolbarItems`) are concatenated from both sources.

### Server-side configuration (inputAttrs)

Use `inputAttrs` in the server-side admin registry for serializable options:

```ts
registry.register(posts, {
  fields: [
    {
      name: 'content',
      type: 'rich-text',
      inputAttrs: {
        placeholder: 'Start writing...',
        disabledHeadingLevels: [1],
        allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
      },
    },
  ],
})
```

### Client-side configuration (useAdminClient)

Use `useAdminClient` in a Nuxt client plugin for non-serializable options like Tiptap extensions. Configuration can be set globally (for all rich-text fields) or per-field (for a specific field on a specific model).

```ts
// plugins/admin-client.ts
import { useAdminClient } from '#layers/autoadmin/composables/adminClient'
import { Highlight } from '@tiptap/extension-highlight'

export default defineNuxtPlugin(() => {
  const { register, setGlobalRichText } = useAdminClient()

  // Global: applies to ALL rich-text fields across all models
  setGlobalRichText({
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
  })

  // Per-field: applies only to the 'content' field on the 'posts' model
  register('posts', {
    richText: {
      content: {
        extensions: [Highlight],
        extraFixedToolbarItems: [[{
          kind: 'mark',
          mark: 'highlight',
          icon: 'i-lucide-highlighter',
          tooltip: { text: 'Highlight' },
        }]],
        extraBubbleToolbarItems: [[{
          kind: 'mark',
          mark: 'highlight',
          icon: 'i-lucide-highlighter',
          tooltip: { text: 'Highlight' },
        }]],
      },
    },
  })
})
```

### Styling rich text output on the frontend

If you use **float images**, **media text**, or **embeds** in the rich text editor, the stored HTML may rely on styles that are not bundled in your public-facing app by default. Import the layer stylesheet where you render that HTML (for example in a global CSS file or layout):

```css
@import '#layers/autoadmin/assets/css/rich-text.css';
```

X posts are stored as a `blockquote.twitter-tweet`. On the public page, load `https://platform.x.com/widgets.js` and call `twttr.widgets.load()` after the HTML is in the page. The editor does this itself when the X post type is enabled.

### Available options

All options below work in both `inputAttrs` (server-side) and client-side configuration:

| Option                    | Type                    | Default                                                                                             | Description                                                                                                                              |
| ------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `placeholder`             | `string`                | `'Write, type / for commands...'`                                                                   | Placeholder text shown when the editor is empty.                                                                                         |
| `disabledHeadingLevels`   | `number[]`              | `[]`                                                                                                | Heading levels (1-4) to disable.                                                                                                         |
| `allowedMimeTypes`        | `string[]`              | `['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml', 'application/pdf']`        | MIME types accepted for file drag-drop and paste.                                                                                        |
| `textAlignTypes`          | `string[]`              | `['heading', 'paragraph']`                                                                          | Node types that support text alignment.                                                                                                  |
| `baseClass`               | `string`                | `'p-8 sm:px-16 py-13.5 prose dark:prose-invert max-w-none'`                                         | CSS class for the editor content area.                                                                                                   |
| `toolbarClass`            | `string`                | `'border-b border-muted sticky top-0 inset-x-0 px-8 sm:px-16 py-2 z-50 bg-default overflow-x-auto'` | CSS class for the fixed toolbar.                                                                                                         |
| `extraFixedToolbarItems`  | `EditorToolbarItem[][]` | `[]`                                                                                                | Additional toolbar item groups appended to the fixed toolbar.                                                                            |
| `extraBubbleToolbarItems` | `EditorToolbarItem[][]` | `[]`                                                                                                | Additional toolbar item groups appended to the bubble (selection) toolbar.                                                               |
| `extensions`              | `Extension[]`           | `[]`                                                                                                | Additional Tiptap extensions to load alongside the built-in ones.                                                                        |
| `embedTypes`              | `EmbedType[]`           | `youtube`, `facebook`, `linkedin`, `pdf`, `video`, `audio`, `iframe`                                | Embed types to show in the embed popover. Add `'twitter'` to this list to allow X posts. X is off unless it is listed. |

`embedTypes` replaces the default list. To keep the defaults and add X posts, repeat the defaults and add `'twitter'`:

```ts
setGlobalRichText({
  embedTypes: ['youtube', 'facebook', 'linkedin', 'pdf', 'video', 'audio', 'iframe', 'twitter'],
})
```

The same array works in a field's client config or in server `inputAttrs`. Leave `embedTypes` unset and X stays out of the popover.

Options like `extensions`, `extraFixedToolbarItems`, and `extraBubbleToolbarItems` are not serializable and should be configured via the client-side approach. When the same option is set in multiple places, the merge order from lowest to highest priority is:

```
global (setGlobalRichText) -> per-field (client-side plugin) -> server inputAttrs
```

## Relationship Configuration

### Foreign Keys

Foreign keys are automatically detected and a dropdown selection is provided.

```ts
export const posts = sqliteTable('posts', {
  id: integer().primaryKey({ autoIncrement: true }),
  title: text().notNull(),
  // Foreign key relationship
  authorId: integer().references(() => users.id),
})
```

When the `posts` model is registered, a dropdown selection of users will be provided in form for selecting an author.

### Many-to-Many (`m2m`)

A many-to-many relationship requires a third "join" table that connects two other tables. To configure it, you provide the `m2m` option with an object where the key is the label for the related model and the value is the Drizzle schema for the join table.

```ts
// server/db/schema.ts

// Posts table (already defined)
export const posts = sqliteTable('posts', {
  id: integer('id').primaryKey(),
  title: text('title').notNull(),
  // ... other fields
})

// Tags table
export const tags = sqliteTable('tags', {
  id: integer('id').primaryKey(),
  name: text('name').notNull().unique(),
})

// Join table connecting posts and tags
export const postsToTags = sqliteTable('posts_to_tags', {
  postId: integer('post_id').notNull().references(() => posts.id),
  tagId: integer('tag_id').notNull().references(() => tags.id),
})
```

When registering the `posts` model, use the `m2m` option to declare its relationship with `tags`.

```ts
// server/plugins/admin.ts
import { posts, postsToTags, tags } from '~~/server/db/schema'

export default defineNitroPlugin(() => {
  const registry = useAdminRegistry()
  registry.register(tags)
  registry.register(posts, {
    m2m: {
      // 'tags' is the form label, postsToTags is the join/junction table schema
      tags: postsToTags
    }
  })
})
```

This will render a multi-select component on the `posts` form, allowing you to associate multiple tags with a post.

For long labels or many selections, enable a per-line selected list with `selectedList` on the relation field (field name is `___<relationName>___<columnName>`, e.g. `___tags___tagId`):

```ts
registry.register(posts, {
  m2m: { tags: postsToTags },
  fields: [{
    name: '___tags___tagId',
    selectedList: true,
  }],
})
```

### One-to-Many (`o2m`)

While this is not usually required, autoadmin allows rendering one to many relation in a form, a reverse relation of foreign keys.

```ts
// server/db/schema.ts
export const users = sqliteTable('users', {
  id: integer().primaryKey(),
  email: text().notNull().unique(),
})

export const posts = sqliteTable('posts', {
  id: integer().primaryKey(),
  title: text().notNull(),
  // Foreign key linking each post to a user
  authorId: integer().references(() => users.id),
})
```

When registering the `users` model, use the `o2m` option to declare that a user can have many posts.

```ts
// server/plugins/admin.ts
import { posts, users } from '~~/server/db/schema'

export default defineNitroPlugin(() => {
  const registry = useAdminRegistry()
  registry.register(users, {
    o2m: {
      posts
      // Or to pass custom label - 'Authored Posts' will be the label allowing to select posts from dropdown. Or simpl
      // authoredPosts: posts
    }
  })
})
```

This will add a dropdown selection of posts on users form.

### Relation Dropdown Choices (`choices`)

By default a relation dropdown offers every row of the related table, newest first. Set `choices` on the field to narrow and order them:

```ts
import { asc, eq } from 'drizzle-orm'

registry.register(posts, {
  fields: [
    {
      name: 'authorId',
      choices: {
        where: eq(users.active, true),
        orderBy: asc(users.email),
      },
    },
    {
      // many-to-many fields use their ___<relation>___<column> name
      name: '___tags___tagId',
      choices: {
        // A function receives the request, e.g. for per-user rules
        where: ({ event }) => eq(tags.ownerId, event.context.auth.user.id),
      },
    },
  ],
})
```

- Applies to foreign key, many-to-many and one-to-many fields, and to the list filter for a foreign key.
- `choices` can be set in `fields` or in `formFields`. It stays on the server.
- The record's current value still shows even if it no longer matches `where`.
- The related model's `baseWhere` is not applied to dropdowns; pass the same condition in `where` when it should be.

## Delete Configuration (`delete`)

The `delete` option controls the deletion functionality for a model's records. By default, deletion is enabled.

To allow deleting only some rows, see [Allow Actions per Row](#allow-actions-per-row-where).

Delete configuration also supports lifecycle hooks:

- `before?: async (db, ctx) => void` - Runs on the server before the delete query.
- `after?: async (db, ctx) => void` - Runs on the server after the row has been deleted successfully.

To disable the delete action for a model, set the `enabled` property to `false`. This will remove delete functionality, including delete button on list row and bulk delete from list data table.

```ts
// server/plugins/admin.ts
import { users } from '~~/server/db/schema'

export default defineNitroPlugin(() => {
  const registry = useAdminRegistry()

  // Disable the delete action for the 'users' model.
  registry.register(users, {
    delete: {
      enabled: false
    }
  })
})
```

### Allow Actions per Row (`where`)

To allow deleting or editing only some rows, set `delete.where` or `update.where` to a Drizzle condition. Rows that don't match it have no delete or edit button in the list, and the server refuses the action on them with an error. For example:

```ts
import { ne } from 'drizzle-orm'

registry.register(users, {
  delete: {
    // Admins can't delete their own account
    where: (db, ctx) => {
      const userId = ctx.event?.context.auth?.user?.id // wherever your auth stores the user
      return userId ? ne(users.id, userId) : undefined
    },
  },
  update: {
    // Admin accounts can't be edited
    where: () => ne(users.role, 'admin'),
  },
})
```

- `ctx` has `config` and `event`, the same as in [`baseWhere`](#record-filter-basewhere). Returning `undefined` allows every row. Never put `undefined` inside the condition, like `ne(users.id, undefined)`: the database rejects it and the list fails to load.
- The list still shows every row. Only the buttons change.
- The condition is part of the list query, so it adds no extra queries per row.
- Bulk delete fails with an error naming the rows that can't be deleted, and deletes nothing.
- Opening the edit page of a row that can't be edited shows the error instead of the form.
- To hide rows from the list altogether, use [`baseWhere`](#record-filter-basewhere) instead.

## CRUD Lifecycle Hooks

AutoAdmin supports server-side lifecycle hooks for `create`, `update`, and `delete`. These are useful when a model needs more than simple CRUD, such as normalizing input, sending notifications, synchronizing external systems, or writing audit metadata.

Hooks are defined inside the existing operation config objects:

```ts
registry.register(posts, {
  create: {
    before: async (db, ctx) => {
      return {
        ...ctx.data,
        title: ctx.data.title?.trim(),
      }
    },
    after: async (db, ctx) => {
      console.log('Created post', ctx.record.id)
    },
  },
  update: {
    before: async (db, ctx) => {
      return {
        ...ctx.data,
        updatedAt: new Date(),
      }
    },
    after: async (db, ctx) => {
      console.log(`Updated post ${ctx.lookupValue}`)
    },
  },
  delete: {
    before: async (_db, ctx) => {
      console.log(`Deleting post ${ctx.lookupValue}`)
    },
    after: async (_db, ctx) => {
      console.log('Deleted post row', ctx.record)
    },
  },
})
```

### Hook Contexts

- `create.before` receives `{ config, data }`
- `create.after` receives `{ config, data, validatedData, record }`
- `update.before` receives `{ config, lookupValue, data }`
- `update.after` receives `{ config, lookupValue, data, validatedData, record }`
- `delete.before` receives `{ config, lookupValue }`
- `delete.after` receives `{ config, lookupValue, record }`

### Hook Behavior Notes

- Hooks are server-side only and must be defined in your server registration plugin.
- `before` hooks can throw to stop the request.
- `create.before` and `update.before` may return a replacement payload. That returned payload is then validated and persisted.
- `after` hooks run only after the main write succeeds.
- Hooks are not wrapped in an explicit transaction. If an `after` hook throws, the database write has already happened.

## List Sorting

Sorting is enabled by default but can be controlled through the `list.enableSort` option. Sorting can be done by clicking on a column header. Sorting is persisted in the URL just like filtering and searching.

### Default ordering (`list.defaultOrdering`)

When the list URL has no `?sort=` parameter, you can set an initial sort with `list.defaultOrdering`. Use the same format as the URL: `accessorKey:asc` or `accessorKey:desc`.

```ts
registry.register(posts, {
  list: {
    defaultOrdering: 'publishedAt:desc',
    fields: ['title', 'publishedAt', 'status'],
  },
})
```

Without `defaultOrdering`, the list falls back to primary key descending (or to `sortField` ascending when drag-drop ordering is enabled). `defaultOrdering` cannot be combined with `sortField`.

## View on site (`getAbsoluteUrl`)

Return a public path or absolute URL for a record. When set, the update form shows a **View on site** button that opens in a new tab.

```ts
registry.register(posts, {
  getAbsoluteUrl: post => post.slug ? `/blog/${post.slug}` : undefined,
})
```

Return `undefined` / `null` / `''` to hide the button for that row (for example drafts without a public URL).

Return `{ url, label }` to rename the button for that row, for example to preview drafts:

```ts
registry.register(posts, {
  getAbsoluteUrl: post => post.published
    ? `/blog/${post.slug}`
    : { url: `/blog/${post.slug}`, label: 'Preview' },
})
```

## Record filter (`baseWhere`)

This enables exposing a subset of records for admin interfaces and actions. `baseWhere` adds **persistent** `WHERE` **conditions** on list queries (and matching count), detail, update, delete, bulk delete, bulk actions (lookup checks), filter option queries, and reorder. Example use-cases: tenant scoping, soft-delete exclusions, or “hide archived rows” rules, showing "Draft" posts in a different list.

```ts
import { ne } from 'drizzle-orm'

registry.register(posts, {
  baseWhere: async (_db, ctx) => {
    if (ctx.event?.context.auth?.user?.role === 'admin') {
      return undefined
    }
    return [ne(posts.status, 'archived')]
  },
  list: { fields: ['title', 'status'] },
})
```

Return `undefined` or `[]` for no extra filter. Return one `SQL` fragment or an array of fragments (combined with `AND`).

`ctx.action` is one of: `list`, `detail`, `update`, `delete`, `bulkDelete`, `reorder`. On `list`, `ctx.query` has the request query string params. For lookup operations, `ctx.lookupValue` or `ctx.lookupValues` is set. Use `ctx.event` for auth/session (see [roles guide](docs/autoadmin-roles.md)).

```ts
async function displayTitle(db: AdminDbType, obj: typeof posts.$inferSelect) {
  return `-> ${obj.title}`
}

registry.register(posts, {
  list: {
    enableSort: true, // Enable/disable sorting (default: true)
    fields: [
      // Custom sort key
      {
        field: displayTitle,
        sortKey: 'title' // Sort by 'name' column when clicking 'displayName'
      },

      // Simple column with automatically inferred sorting
      'views',

      // Relation sorting
      {
        field: 'authorId.email',
        sortKey: 'authorId.name' // Sort by author name when clicking email
      },

      // // Disable sorting for specific field
      {
        field: 'status',
        sortKey: false // No sorting available
      }
    ]
  }
})
```

### Sort Key Options

The `sortKey` property determines how a column can be sorted:

#### Direct Column Sorting

Sort by the same column that's displayed:

```
{
  field: 'createdAt',
  sortKey: 'createdAt' // or just omit sortKey, defaults to field name
}
```

#### Custom Sort Key

Sort by a different column than what's displayed:

```
{
  field: popularity, // Custom function showing view count
  sortKey: 'views' // Sort by the actual views column
}
```

#### Relation Sorting

Sort by columns in related tables using dot notation:

```
{
  field: 'authorId.email',
  sortKey: 'authorId.name' // Sort by author name, not email
}
```

#### Disable Sorting

Prevent sorting on specific columns:

```
{
  field: 'status',
  sortKey: false // No sorting for status
}
```

### Automatic Sort Key Detection

When using simple field definitions, sort keys are automatically assigned:

```ts
registry.register(posts, {
  list: {
    fields: [
      'title', // Automatically gets sortKey: 'title'
      'authorId.name', // Automatically gets sortKey: 'authorId.name'
    ]
  }
})
```

## Drag-Drop Ordering (`sortField`)

Enable drag-and-drop row ordering on the list view by specifying an *integer column* as the `sortField`.

```ts
export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  order: integer('order').notNull().default(0),
})

registry.register(categories, {
  sortField: 'order',
})
```

If the sort field has a default value or is nullable, it is automatically hidden from create and edit forms since its value is managed by the reordering UI. To keep it visible in the form, explicitly mark it as required in the field configuration:

```ts
registry.register(categories, {
  sortField: 'order',
  fields: [
    { name: 'order', required: true },
  ],
})
```

### Cross-Page Ordering

When the list is paginated (more than one page), a **reorder menu** (↕ icon) appears in each row's actions column with contextual options:

| Action             | Visible When      | Effect                                             |
| ------------------ | ----------------- | -------------------------------------------------- |
| Move to top        | Not on first page | Moves the item to the very first position globally |
| Move up one page   | Not on first page | Moves the item up by one page worth of positions   |
| Move down one page | Not on last page  | Moves the item down by one page worth of positions |
| Move to bottom     | Not on last page  | Moves the item to the very last position globally  |

### Performance

- **Within-page reorder**: If sort values are already unique, only the affected page rows are updated (fast path - 1 SELECT + 1 UPDATE). If duplicates exist (e.g., all zeros on first use), the entire table is resequenced once.
- **Cross-page move**: Fetches all rows, repositions the item, and batch-updates only the rows whose sort value changed.
- All updates use a batched `UPDATE ... SET = CASE` statement, chunked to stay within database parameter limits (e.g., Cloudflare D1's 100-parameter cap). -->

## List Filters

You can filter data in list using a table column, a relation column, or a custom filter.

- `enableFilter`: Enable/disable filtering (default: `true`)
- `filterFields`: Array of filter definitions (optional - auto-detected if not provided)

```ts
registry.register(posts, {
  list: {
    enableFilter: true, // Enable filtering functionality, is true by default
    // if filterFields is not passed, filters are automatically generated for enums, date fields (with date range), and boolean fields
    filterFields: [
      // Simple column filter
      'isPublished',
      // Relation column filter, automatically detected as foreign key relation
      'authorId',
      // Detailed filter configuration
      {
        field: 'status',
        type: 'select',
        options: [ // if not provided, a dropdown is rendered from enum or relation
          { label: 'Draft', value: 'Draft' },
          { label: 'Published', value: 'Published' }
        ]
      },

      // Custom filter with filter for m2m relation
      {
        parameterName: 'tags',
        label: 'Tags',
        type: 'select',
        options: async (db, query) => {
          const allTags = await db.select().from(tags)
          return allTags.map(tag => ({
            label: tag.name,
            value: tag.id
          }))
        },
        queryConditions: async (db, value) => {
          const postIds = await db
            .select({ postId: postsToTags.postId })
            .from(postsToTags)
            .where(eq(postsToTags.tagId, value))

          return [
            // Filter posts by matching post IDs
            inArray(posts.id, postIds.map(p => p.postId))
          ]
        }
      },
      // Another custom filter with boolean type
      {
        parameterName: 'hasViews',
        label: 'Has Views',
        type: 'boolean',
        queryConditions: async (db, value) => {
          if (value) {
            return [
              gt(posts.views, 0)
            ]
          }
          else {
            return [
              lte(posts.views, 0)
            ]
          }
        }
      }

    ]
  }
})
```

### Filter Types

#### Boolean Filters

Automatically created for boolean columns. Provides Yes/No/All options.

```
{
  field: 'isPublished',
  type: 'boolean'
}
```

#### Text Filters

For string columns. You can provide a list of options for the filter. If not provided, the filter will be a dropdown with all unique values for the column in the database.

```
{
  field: 'status',
  type: 'text',
  options: [
    { label: 'Active', value: 'active' },
    { label: 'Inactive', value: 'inactive' }
  ]
}
```

#### Date Filters

Support single date or date range filtering. By default, if not provided, the filter will be a date range picker.

```
{
  field: 'createdAt',
  type: 'date' // Single date picker
}

{
  field: 'createdAt',
  type: 'daterange' // Date range picker
}
```

#### Relation Filters

For foreign key relationships. Automatically provides choices from the related table.

```
{
  field: 'categoryId',
  type: 'relation',
}
```

### Custom Filters

Create advanced filters with custom logic:

```ts
export const postEngagementFilter: CustomFilter = {
  label: 'Post Engagement',
  parameterName: 'post_engagement_filter',

  options: async () => [
    'High Engagement',
    'Published but No Views',
    'Draft with Views',
    'Archived Posts',
    // { label: 'High Engagement', value: 'high_engagement' },
    // { label: 'Published but No Views', value: 'published_no_views' },
    // { label: 'Draft with Views', value: 'draft_with_views' },
    // { label: 'Archived Posts', value: 'archived_posts' },
  ],

  queryConditions: async (db: any, value: any): Promise<SQL<unknown>[]> => {
    switch (value) {
      case 'High Engagement':
        return [
          eq(posts.status, 'published'),
          gte(posts.views, 100),
        ]

      case 'Published but No Views':
        return [
          eq(posts.status, 'published'),
          eq(posts.views, 0),
        ]

      case 'Draft with Views':
        return [
          eq(posts.status, 'draft'),
          gt(posts.views, 0),
        ]

      case 'Archived Posts':
        return [eq(posts.status, 'archived')]

      default:
        return []
    }
  },
}

// Registration
registry.register(posts, {
  list: {
    filterFields: [
      postEngagementFilter
    ]
  }
})
```

See [List Filters](#list-filters) for more examples.

#### Lazy Options

By default, a custom filter's `options` run on every list request and are sent with the list. For large lists (for example all authors), set `lazyOptions: true`. The options are then fetched from `formspec/:modelKey/filter-choices/:parameterName` only when the dropdown opens, or on load when a value is already selected so its label shows. The `options` function still receives the request query.

```ts
{
  parameterName: 'authorId',
  label: 'Author',
  type: 'select',
  lazyOptions: true,
  options: async (db) => {
    const rows = await db.select({ value: authors.id, label: authors.name }).from(authors)
    return rows
  },
  queryConditions: async (db, value) => [/* ... */],
}
```

### Automatic Filter Detection

If no `filterFields` are specified, the system automatically creates filters for:

- **Boolean columns**: Yes/No filters
- **Enum/Select columns**: Dropdown with available options
- **Date columns**: Date range filters

### Filter Field Definition Types

```ts
type FilterFieldDef<T extends Table>
  = | ColField<T> // Simple column name
    | {
      field: ColField<T>
      label?: string
      type?: FilterType
      options?: { label?: string, value: string | number }[]
      choicesEndpoint?: string
    }
    | CustomFilter // Advanced custom filter
```

## List Bulk Actions

You can add bulk actions to the list view which show up in the top right corner of the list view when one or more rows are selected.

`bulkActions` in `list` option is an array of actions that can be performed on selected rows. Each action object needs a label, an optional icon, and an action function that receives an array of selected rowIds on the server side using a REST API request. The function should return an object with an optional message string and `refresh` boolean. `message` is shown on toast and `refresh` instructs if the list view is to be refreshed after successful action completion. An example:

```ts
registry.register(platforms, {
  list: {
    bulkActions: [{
      label: 'Email',
      icon: 'i-lucide-mail',
      action: async (db: AdminDbType, rowIds: string[] | number[]) => {
        const emails = await db.select({ email: users.email }).from(users).where(inArray(users.id, rowIds))
        // send email logic here
        return { message: `Emails sent to ${emails.map(e => e.email).join(', ')}` }
      },
    }],
    bulkActions: [{
      label: 'Something else',
      icon: 'i-lucide-check',
      action: async (db: AdminDbType, rowIds: string[] | number[]) => {
        // Do something with the selected rows
        return { message: `Something else done`, refresh: true }
        // refresh: true instructs the list view to be refreshed after successful action completion
      },
    }],
  }
})
```

If `delete.enabled` is not set to `false` in registration option, a bulk action for delete is automatically added to the list view.

## Custom Selections

Custom selections allow you to define custom SQL expressions that are computed and displayed in the list view. These can be used for calculated fields, concatenated values, or aggregate statistics.

```ts
registry.register(posts, {
  list: {
    customSelections: {
      // Simple computed field
      slugWithId: {
        sql: sql<string>`(${posts.slug} || '-' || ${posts.id})`,
        label: 'Slug w/ ID',
      },

      // Aggregate that shows in statistics cards
      totalViews: {
        sql: sql<number>`sum(${posts.views}) OVER ()`,
        isAggregate: true,
      },

      // Another aggregate example
      avgRating: {
        sql: sql<number>`avg(${posts.rating}) OVER ()`,
        isAggregate: true,
        label: 'Average Rating',
      },
    }
  }
})
```

### Custom Selection Properties

`sql: SQL` (Required) -
The SQL expression using Drizzle's `sql` template literal.

`isAggregate?: boolean` (Default: `false`) -
When `true`, the selection is treated as an aggregate statistic and displayed in the statistics cards below the table. Non-aggregate selections can be included in table columns using the `fields` or `columns` configuration.

`label?: string` (Default: Capitalized key name) -
Display label for the custom selection.

## Aggregates

Aggregates provide built-in statistical functions that are automatically computed and displayed in cards below the data table. This is a simpler alternative to custom selections for common aggregate operations.

```ts
registry.register(posts, {
  list: {
    aggregates: {
      totalViews: {
        function: 'sum',
        column: 'views',
      },
      averageView: {
        function: 'avg',
        column: 'views',
      },
      postsWithViews: {
        function: 'count',
        column: 'views', // counts non-null values
        label: 'Posts with Views',
      },
      minView: {
        function: 'min',
        column: 'views',
        label: 'Minimum View in a Post',
      },
      maxView: {
        function: 'max',
        column: 'views',
        label: 'Maximum View in a Post',
      },
    }
  }
})
```

### Aggregate Properties

`function: 'sum' | 'avg' | 'count' | 'min' | 'max'` (Required) -
The aggregate function to apply. `count` counts truthy values for a column using `CASE WHEN` expression.

`column: string` (Required) -
The column name to aggregate over.

`label?: string` (Default: Capitalized key name) -
Display label for the aggregate statistic.

## Runtime Config

AutoAdmin can be configured using environment variables:

| Variable                              | Description                                                                                                                      | Default     |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `NUXT_DATABASE_URL`                   | Database connection URL (e.g. `file:server/db/db.sqlite` or `postgres://user:pass@localhost:5432/db`)                            | undefined   |
| `NUXT_PUBLIC_AUTOADMIN_TITLE`         | The title displayed in the admin interface                                                                                       | `AutoAdmin` |
| `NUXT_PUBLIC_AUTOADMIN_PATH_PREFIX`   | The URL/path prefix for the admin interface. Required to be set during build.                                                    | `/admin`    |
| `NUXT_PUBLIC_PAGINATION_DEFAULT_SIZE` | The default page size for the list view                                                                                          | `20`        |
| `NUXT_PUBLIC_PAGINATION_MAX_SIZE`     | The maximum page size for the list view                                                                                          | `200`       |
| `NUXT_AUTOADMIN_FILE_UPLOAD_ROLES`    | Array of role strings (example: `["admin","editor"]`) allowed to upload files. Omit or empty → the default roles. | *(empty)*   |
| `NUXT_AUTOADMIN_FILE_UPLOAD_MAX_SIZE` | Largest upload in bytes, for fields without `maxSize`                                                                            | `104857600` |
| `NUXT_AUTOADMIN_FILE_UPLOAD_EXTRA_TYPES` | Extensions to accept on top of the [default ones](#file--image-uploads-fileconfig), separated by commas (example: `.zip,.psd`) | *(empty)*   |
| `NUXT_AUTOADMIN_FILE_UPLOAD_REQUIRE_FIELD` | Set to `false` to accept uploads that name no registered field. [Guide ↗](#uploads-from-your-own-pages)                     | `true`      |
| `NUXT_AUTOADMIN_DEFAULT_ROLES`        | Roles with full access to resources registered without `roles`, separated by commas. [Guide ↗](docs/authentication.md)            | `admin`     |
| `NUXT_AUTOADMIN_ALLOW_UNAUTHENTICATED` | Set to `true` to open resources registered without `roles`, and file uploads, to everyone. [Guide ↗](docs/authentication.md#no-login) | `false`     |
| `NUXT_AUTOADMIN_CLOUDFLARE_ACCESS_TEAM_DOMAIN` | Your Cloudflare Access team address. [Guide ↗](docs/authentication.md#cloudflare-access)                                | *(empty)*   |
| `NUXT_AUTOADMIN_CLOUDFLARE_ACCESS_AUD` | The AUD tag of your Cloudflare Access application                                                                              | *(empty)*   |

### Object Storage Configuration

AutoAdmin can use any S3-compatible object storage (supported by `aws4fetch`) to store files and images. You can configure the object storage with environment variables.

```ini
NUXT_S3_ACCESS_KEY=<your-access-key>
NUXT_S3_SECRET_KEY=<your-secret-key>
NUXT_S3_BUCKET_NAME=<your-bucket-name>
NUXT_S3_REGION=<your-region>
NUXT_S3_ENDPOINT_URL=<your-endpoint-url>
NUXT_S3_PUBLIC_URL=<your-public-url>
```

## Declaring DB Dialect for type-safety

You can optionally declare database dialect for resolving correct database types for `db` (returned by internal `useAdminDb()` as `AdminDbType`) in admin registration plugin. Add a `.d.ts` file and declare the dialect once:

```ts
declare module '#layers/autoadmin/server/utils/db' {
  interface AutoAdminDbTypes {
    dialect: 'postgresql' // or 'sqlite' / 'd1'
  }
}
```
