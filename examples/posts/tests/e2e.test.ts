import { $fetch, createPage, setup, url } from '@nuxt/test-utils/e2e'
import { beforeAll, describe, expect, it } from 'vitest'
import { resetDatabase } from './helpers/resetDatabase'

type Page = Awaited<ReturnType<typeof createPage>>

await setup({
  host: 'http://localhost:3000',
})

beforeAll(async () => {
  await resetDatabase()
  // On a cold dev server, Vite finds new dependencies on the first visit and reloads the page.
  // Visit a list and the forms once, so that does not happen in the middle of a test.
  const page = await createPage()
  for (const path of ['/admin/tags', '/admin/tags/create', '/admin/posts/create']) {
    await page.goto(url(path), { waitUntil: 'networkidle' })
  }
  await page.close()
}, 60000)

async function openPage(path: string) {
  const page = await createPage()
  await page.goto(url(path), { waitUntil: 'hydration' })
  return page
}

async function expectTitle(page: Page, ...parts: string[]) {
  for (const part of parts) {
    await expect.poll(() => page.title(), { timeout: 15000 }).toContain(part)
  }
}

function rowWith(page: Page, text: string) {
  return page.locator(`tr:has(td:has-text("${text}"))`).first()
}

describe('index', async () => {
  it('should use custom title', async () => {
    const html = await $fetch('/admin/')
    expect(html).toContain('Autoadmin Example')
  })
  it('should list all models', async () => {
    const page = await openPage('/admin/')
    for (const model of ['Categories', 'Users', 'Posts', 'Tags']) {
      await page.locator('span', { hasText: new RegExp(`^${model}$`) }).first().waitFor()
    }
  })
}, 50000)

describe('list', async () => {
  it('should have correct page title', async () => {
    const page = await openPage('/admin/tags')
    await expectTitle(page, 'Tags')
  })
}, 50000)

describe('tags', async () => {
  it('should create tag', async () => {
    const page = await openPage('/admin/tags')
    await page.locator('span:has-text("Add")').first().click()
    await page.waitForURL(url('/admin/tags/create'))
    await expectTitle(page, 'Tag', 'Create')

    // should not submit because of validation errors
    const submitButton = page.locator('button:has-text("Create")').first()
    await submitButton.click()
    expect(page.url()).toBe(url('/admin/tags/create'))

    await page.locator('input[name="name"]').fill('Tag 1E')
    await page.keyboard.press('Tab')
    await submitButton.click()

    await page.waitForURL(url('/admin/tags'))
    await rowWith(page, 'Tag 1E').waitFor()
  })

  it('should update tag', async () => {
    const page = await openPage('/admin/tags')
    await rowWith(page, 'Tag 1E').locator('button[aria-label="Edit"]').click()
    await expectTitle(page, 'Tag', 'Update')

    await page.locator('input[name="name"]').fill('Tag 2E')
    await page.keyboard.press('Tab')
    await page.locator('button:has-text("Update")').first().click()

    await page.waitForURL(url('/admin/tags'))
    await rowWith(page, 'Tag 2E').waitFor()
  })
}, 50000)

describe('users', async () => {
  it('should create user', async () => {
    const page = await openPage('/admin/users')
    await page.locator('span:has-text("Add")').first().click()
    await page.waitForURL(url('/admin/users/create'))
    await expectTitle(page, 'User', 'Create')

    await page.locator('input[name="name"]').fill('User 1E')
    await page.locator('input[name="email"]').fill('user1e@example.com')
    await page.keyboard.press('Tab')
    await page.locator('button:has-text("Create")').first().click()

    await page.waitForURL(url('/admin/users'))
    await rowWith(page, 'User 1E').waitFor()
  })

  it('should show text from a custom cell as text, not as HTML', async () => {
    await $fetch('/api/autoadmin/users', {
      method: 'POST',
      body: { name: '<b class="from-name">Bold</b> 2E', email: 'user2e@example.com' },
    })
    const page = await openPage('/admin/users')
    const row = rowWith(page, 'user2e@example.com')
    await row.waitFor()
    expect(await row.textContent()).toContain('<b class="from-name">Bold</b> 2E (')
    expect(await page.locator('.from-name').count()).toBe(0)
  })
}, 50000)

describe('posts', async () => {
  it('should create a post', async () => {
    const page = await openPage('/admin/posts')
    await page.locator('span:has-text("Add")').first().click()
    await page.waitForURL(url('/admin/posts/create'))
    await expectTitle(page, 'Post', 'Create')
    await page.locator('button:has-text("Create")').first().waitFor()

    await page.locator('input[name="title"]').fill('Post 1E')
    await page.locator('input[name="slug"]').fill('post-1e')
    await page.locator('button:has-text("Pick a date")').first().waitFor()
  })
}, 50000)
