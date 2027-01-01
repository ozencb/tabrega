import type { Page } from '@playwright/test'
import { expect, test, tex } from './helpers.ts'

const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' })

test.beforeEach(({ page }) => page.emulateMedia({ colorScheme: 'light' }))

test('the mode applies at once and is remembered', async ({ page, app }) => {
  await page.goto(app.url)
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(settings(page).getByRole('group', { name: 'Theme' })).toHaveCount(0)
  await settings(page).getByRole('radio', { name: 'Dark' }).check()
  expect(await background(page)).toBe('rgb(36, 41, 51)')
  await page.reload()
  expect(await background(page)).toBe('rgb(36, 41, 51)')
})

test('keys open settings and the list of shortcuts, but not while typing', async ({ page, app }) => {
  await page.goto(app.url)
  await page.getByRole('button', { name: 'Settings' }).waitFor()
  await page.keyboard.press(',')
  await expect(settings(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toContainText('Play or pause')
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('searchbox', { name: 'Search songs' }).fill('')
  await page.getByRole('searchbox', { name: 'Search songs' }).press(',')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('an earlier dark choice carries over', async ({ page, app }) => {
  await page.addInitScript(() => localStorage.getItem('settings') ?? localStorage.setItem('theme', 'dark'))
  await page.goto(app.url)
  await page.getByRole('button', { name: 'Settings' }).waitFor()
  expect(await background(page)).toBe('rgb(36, 41, 51)')
})

test('settings open over a song without leaving it', async ({ page, app }) => {
  await app.add('a.atex', tex('A'))
  const [song] = await app.call('GET', '/api/songs')
  await page.goto(`${app.url}/songs/${song.id}`)
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Settings' }).click()
  await settings(page).getByRole('radio', { name: 'Dark' }).check()
  await settings(page).getByRole('button', { name: 'Done' }).click()
  await expect(page).toHaveURL(`${app.url}/songs/${song.id}`)
  await expect(page.locator('.score svg').first()).toBeVisible()
})
