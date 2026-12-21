import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, openSidebar, songs, test, tex } from './helpers.ts'

test('a fresh install invites you to add songs', async ({ page, app }) => {
  await page.goto(app.url)
  await expect(page.getByText('No songs yet')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Resume' })).toHaveCount(0)
})

test('lists songs and filters them while typing', async ({ page, app }) => {
  await app.add('a.atex', tex('Lágrima', 'Francisco Tárrega'))
  await app.add('b.atex', tex('Ode to Joy', 'Ludwig van Beethoven'))
  await page.goto(app.url)
  await expect(songs(page)).toHaveCount(2)
  const search = page.getByRole('searchbox', { name: 'Search songs' })
  await search.fill('tarrega')
  await expect(songs(page)).toHaveCount(1)
  await expect(songs(page).first()).toContainText('Lágrima')
  await search.fill('nothing like this')
  await expect(page.getByText('No songs match')).toBeVisible()
})

test('favorites survive a reload and have their own view', async ({ page, app, isPhone }) => {
  await app.add('a.atex', tex('First'))
  await app.add('b.atex', tex('Second'))
  await page.goto(app.url)
  const saved = page.waitForResponse(/\/favorite$/)
  await page.getByRole('button', { name: 'Favorite Second' }).click()
  await expect(page.getByRole('button', { name: 'Favorite Second' })).toHaveAttribute('aria-pressed', 'true')
  await saved
  await page.reload()
  await openSidebar(page, isPhone)
  await page.getByRole('link', { name: /^Favorites/ }).click()
  await expect(songs(page)).toHaveCount(1)
  await expect(songs(page).first()).toContainText('Second')
})

test('the sidebar filters by source, and unavailable songs explain themselves', async ({ page, app, site, isPhone }) => {
  await app.add('a.atex', tex('Mine'))
  const url = site.setCollection("Bob's tabs", [{ path: 'x.atex', title: 'Theirs' }])
  const { source } = await app.call('POST', '/api/sources', { url })
  site.stop()
  await app.call('POST', `/api/sources/${source.id}/refresh`)
  await page.goto(app.url)
  await expect(songs(page)).toHaveCount(2)
  await openSidebar(page, isPhone)
  await page.getByRole('link', { name: /^Bob's tabs/ }).click()
  await expect(songs(page)).toHaveCount(1)
  await page.getByRole('button', { name: 'Why Theirs is unavailable' }).click()
  await expect(page.getByRole('status')).toContainText("Bob's tabs could not be reached")
})

test('thousands of songs stay light', async ({ page, app }) => {
  mkdirSync(app.library, { recursive: true })
  for (let i = 0; i < 5000; i++) writeFileSync(join(app.library, `s${i}.atex`), `\\title "Song ${String(i).padStart(4, '0')}"\n0.1.4 |`)
  await app.call('POST', '/api/library/rescan')
  await page.goto(app.url)
  await expect(songs(page).first()).toContainText('Song 0000')
  expect(await songs(page).count()).toBeLessThan(100)
  await page.getByRole('searchbox').fill('4999')
  await expect(songs(page)).toHaveCount(1)
})

test('the phone menu opens as a drawer and closes with Escape', async ({ page, app, isPhone }) => {
  test.skip(!isPhone, 'phone only')
  await page.goto(app.url)
  const link = page.getByRole('link', { name: /^Favorites/ })
  await expect(link).not.toBeInViewport()
  await openSidebar(page, isPhone)
  await expect(link).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(link).not.toBeInViewport()
})

test('the theme can be switched and is remembered', async ({ page, app }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(app.url)
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(await background()).toBe('rgb(232, 235, 238)')
  await page.getByRole('button', { name: 'Theme' }).click()
  await page.getByRole('menuitemradio', { name: 'Dark' }).click()
  expect(await background()).toBe('rgb(26, 32, 39)')
  await page.reload()
  expect(await background()).toBe('rgb(26, 32, 39)')
})

test('a favorite set while the list reloads is not undone', async ({ page, app, isPhone }) => {
  await app.add('a.atex', tex('First'))
  await page.goto(app.url)
  await expect(songs(page)).toHaveCount(1)
  await page.waitForLoadState('networkidle')
  let reloading = false
  await page.route(/\/api\/songs$/, async route => {
    const response = await route.fetch()
    reloading = true
    await new Promise(resolve => setTimeout(resolve, 600))
    await route.fulfill({ response }).catch(() => {})
  })
  await openSidebar(page, isPhone)
  await page.getByRole('button', { name: 'Options for My library' }).click()
  await page.getByRole('menuitem', { name: 'Rescan' }).click()
  if (isPhone) await page.keyboard.press('Escape')
  await expect.poll(() => reloading).toBe(true)
  const heart = page.getByRole('button', { name: 'Favorite First' })
  await heart.click()
  await page.waitForTimeout(1600)
  await expect(heart).toHaveAttribute('aria-pressed', 'true')
})
