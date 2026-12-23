# AutoAdmin: authentication

AutoAdmin has no login of its own. It reads the role of the signed-in user from **`event.context.auth.user.role`** and refuses with **403 Forbidden** when that role is not allowed.

A resource registered without `roles` is for the `admin` role only. So until you connect a login, nobody can use the admin.

Pick one of these:

- [Your own login](#your-own-login): any login that runs in your app.
- [Cloudflare Access](#cloudflare-access): Cloudflare asks people to sign in before they reach your app.
- [No login](#no-login): only for local or otherwise closed setups.

## Your own login

Set the user in a server middleware. It works the same for any library or service:

```ts
// server/middleware/auth.ts
export default defineEventHandler(async (event) => {
  const user = await getMyUser(event) // your own function
  if (user) {
    event.context.auth = { user: { id: user.id, email: user.email, name: user.name, role: user.role } }
  }
})
```

`id`, `email` and `name` are only used in the [audit log](./audit-log.md).

If your administrators have another role name, set it as the default:

```ts
export default defineNuxtConfig({
  runtimeConfig: {
    autoadmin: {
      defaultRoles: ['owner'],
    },
  },
})
```

This replaces `admin`, it does not add to it. For different roles per resource, or if your login uses permissions instead of roles, see [autoadmin-roles.md](./autoadmin-roles.md).

## Cloudflare Access

Use this when Cloudflare Access is the only login of your admin.

1. In Cloudflare, create an Access application that covers both the pages and the API of your hostname: `/admin` and `/api/autoadmin`.
2. Check that both are covered, and read your two values from the result:

   ```bash
   for path in admin api/autoadmin; do
     curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "https://example.com/$path"
   done
   ```

   Each line should be a redirect like this one. If a line is not, Access does not cover that path.

   ```
   302 https://<team>.cloudflareaccess.com/cdn-cgi/access/login/example.com?kid=<aud>&...
   ```

3. Add the values. They are not secrets.

   ```ts
   export default defineNuxtConfig({
     runtimeConfig: {
       autoadmin: {
         cloudflareAccess: {
           teamDomain: 'https://<team>.cloudflareaccess.com',
           aud: '<aud>',
         },
       },
     },
   })
   ```

AutoAdmin then checks the signed token that Cloudflare adds to each request, on all its pages and API routes. Everyone Access lets in gets the role `admin`. A request that did not come through Access gets 403, for example on another hostname of the app, or on a path you forgot to cover.

- Do not combine this with your own login in the same app: everyone Access lets in would become an admin.
- If only one of the two values is set, everyone is refused.
- `nuxt dev` skips the check, because Access is not in front of it.
- Only AutoAdmin's own paths are checked. Protect your other private routes yourself.

## No login

`allowUnauthenticated` opens every resource registered without `roles`, and file uploads, to **everyone who can reach the app**. It is off by default.

```ts
export default defineNuxtConfig({
  runtimeConfig: {
    autoadmin: {
      allowUnauthenticated: true,
    },
  },
})
```

Use it only when nobody else can reach the app. To have it only on your own computer, put `NUXT_AUTOADMIN_ALLOW_UNAUTHENTICATED=true` in your local `.env` instead.

Resources that have `roles`, and uploads when `fileUploadRoles` is set, still check them. The setting is ignored when `cloudflareAccess` is set.

## Upgrading to v1.7

Before v1.7, a resource without `roles` was open to everyone, unless the app protected the API itself.

- Your login already sets `event.context.auth.user.role`, and your administrators have the role `admin`: nothing to do.
- They have another role: set `defaultRoles`.
- People who are not administrators use resources without `roles`, or upload files: add `roles` to those resources, and set `fileUploadRoles`.
- Cloudflare Access is your only login: set `cloudflareAccess`.
- You protect the API in another way that sets no user: set one, as shown above.
- You add the layer with `install: false`: add `jose` to your own dependencies.
- You replaced `#autoadmin/roleAccess`: for a resource without `roles`, `isAccessAllowed` now receives `{ full: defaultRoles }` instead of `undefined`.
