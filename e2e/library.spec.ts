import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, openSidebar, songs, test, tex, type TestApp } from './helpers.ts'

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

const current = (page: Page) => songs(page).and(page.locator('[aria-current="true"]'))

async function three(app: TestApp) {
  for (const [path, title] of [['a.atex', 'Alpha'], ['b.atex', 'Bravo'], ['c.atex', 'Charlie']] as const) await app.add(path, tex(title))
}

test('songs can be chosen and opened from the keyboard', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await three(app)
  await page.goto(app.url)
  await expect(current(page)).toContainText('Alpha')
  await page.keyboard.press('ArrowDown')
  await expect(current(page)).toContainText('Bravo')
  await page.keyboard.press('f')
  await expect(page.getByRole('button', { name: 'Favorite Bravo' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('n')
  await expect(page.getByRole('menuitem', { name: 'New blank song' })).toBeVisible()
  await page.keyboard.press('Escape')
  // Arrows bring the keys back to the list from the button that had them.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Bravo' })).toBeVisible()
})

test('search can be driven without leaving the box', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await three(app)
  await page.goto(app.url)
  await expect(songs(page)).toHaveCount(3)
  const search = page.getByRole('searchbox', { name: 'Search songs' })
  await page.keyboard.press('/')
  await expect(search).toBeFocused()
  await search.pressSequentially('a')
  await page.keyboard.press('ArrowDown')
  await expect(current(page)).toContainText('Bravo')
  await page.keyboard.press('Escape')
  await expect(search).not.toBeFocused()
  await expect(search).toHaveValue('a')
  await search.press('Enter')
  await expect(page.getByRole('heading', { name: 'Bravo' })).toBeVisible()
})

test('Enter on a focused link follows the link', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await three(app)
  await page.goto(app.url)
  await expect(songs(page)).toHaveCount(3)
  await page.getByRole('link', { name: /^Favorites/ }).press('Enter')
  await expect(page).toHaveURL(`${app.url}/?view=favorites`)
})

test('a row is still chosen when the chosen song leaves the list', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await three(app)
  const all: { id: number }[] = await app.call('GET', '/api/songs')
  for (const { id } of all) await app.call('PUT', `/api/songs/${id}/favorite`, { favorite: true })
  await page.goto(`${app.url}/?view=favorites`)
  await expect(songs(page)).toHaveCount(3)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(current(page)).toContainText('Charlie')
  await page.keyboard.press('f')
  await expect(songs(page)).toHaveCount(2)
  await expect(current(page)).toContainText('Bravo')
})

test('the last song is offered in every view and resumes with a key', async ({ page, app, isPhone }) => {
  await three(app)
  const all: { id: number; title: string }[] = await app.call('GET', '/api/songs')
  const bravo = all.find(song => song.title === 'Bravo')!.id
  await page.goto(`${app.url}/songs/${bravo}`)
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })
  await page.getByRole('link', { name: 'Back to library' }).click()
  const strip = page.getByRole('region', { name: 'Continue practicing' })
  await expect(strip).toContainText('Bravo')
  await openSidebar(page, isPhone)
  await page.getByRole('link', { name: /^Favorites/ }).click()
  await expect(strip).toContainText('Bravo')
  if (isPhone) return
  await page.keyboard.press('r')
  await expect(page).toHaveURL(`${app.url}/songs/${bravo}`)
})

test('only songs from elsewhere name their source', async ({ page, app, site }) => {
  await app.add('a.atex', tex('Mine'))
  await app.call('POST', '/api/sources', { url: site.setCollection("Bob's tabs", [{ path: 'x.atex', title: 'Theirs' }]) })
  await page.goto(app.url)
  await expect(songs(page).filter({ hasText: 'Theirs' })).toContainText("Bob's tabs")
  await expect(songs(page).filter({ hasText: 'Mine' })).not.toContainText('My library')
})

test('a new view starts at its chosen first song', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  mkdirSync(app.library, { recursive: true })
  for (let i = 0; i < 60; i++) writeFileSync(join(app.library, `s${i}.atex`), `\\title "Song ${String(i).padStart(2, '0')}"\n0.1.4 |`)
  await app.call('POST', '/api/library/rescan')
  for (const { id } of await app.call<{ id: number }[]>('GET', '/api/songs')) await app.call('PUT', `/api/songs/${id}/favorite`, { favorite: true })
  await page.goto(app.url)
  await expect(current(page)).toContainText('Song 00')
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown')
  await page.getByRole('link', { name: /^Favorites/ }).click()
  await expect(current(page)).toContainText('Song 00')
  await expect(current(page)).toBeInViewport()
})

test('the choice stays on the same song when the list is reordered', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await three(app)
  const ids = (await app.call<{ id: number }[]>('GET', '/api/songs')).map(song => song.id)
  const list = await app.call('POST', '/api/setlists', { name: 'Gig' })
  await app.call('PUT', `/api/setlists/${list.id}`, { songIds: ids })
  await page.goto(`${app.url}/?setlist=${list.id}`)
  await page.getByRole('button', { name: 'Move Alpha' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(songs(page).first()).toContainText('Bravo')
  await expect(current(page)).toContainText('Alpha')
})

test('key hints are not faded', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'no hints')
  await page.goto(app.url)
  expect(await page.locator('kbd.hint').first().evaluate(hint => getComputedStyle(hint).opacity)).toBe('1')
})
