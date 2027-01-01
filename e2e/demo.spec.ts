import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, openSidebar, songs, test, tex } from './helpers.ts'

test.use({ demo: { 'a.atex': tex('A one'), 'b.atex': tex('B two') } })

test.beforeEach(async ({ app }) => {
  // The library is read once the server is up.
  await expect.poll(async () => (await app.call('GET', '/api/songs')).length).toBe(2)
})

test('says that it is a demo on every page, without taking space from the player', async ({ page, app }) => {
  for (const path of ['/', '/songs/1', '/songs/1/edit', '/jam', '/jam/tracks/slow-blues-in-a']) {
    await page.goto(app.url + path)
    await expect(page.getByText('Demo: changes stay in this tab.')).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('link', { name: 'Install Tabrega' })).toHaveAttribute('href', 'https://github.com/ozencb/tabrega#quick-start')
    const root = page.locator('#root')
    expect(await root.evaluate(element => element.scrollHeight - element.clientHeight)).toBe(0)
  }
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeInViewport({ ratio: 1 })
})

test('a visitor keeps favorites and setlists, and others do not see them', async ({ page, app, browser, isPhone }) => {
  await page.goto(app.url)
  const favorite = page.getByRole('button', { name: 'Favorite B two' })
  await favorite.click()
  await openSidebar(page, isPhone)
  await page.getByRole('button', { name: 'New setlist' }).click()
  await page.getByLabel('Name').fill('Gig')
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page).toHaveURL(/setlist=/)
  await page.goto(app.url)
  await page.getByRole('button', { name: 'Options for A one' }).click()
  await page.getByRole('menuitem', { name: 'Add to setlist' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Gig/ }).click()
  await page.goto(`${app.url}/?setlist=1`)
  await expect(songs(page)).toHaveCount(1)
  await page.goto(app.url)
  await expect(favorite).toHaveAttribute('aria-pressed', 'true')

  const other = await (await browser.newContext()).newPage()
  await other.goto(app.url)
  await expect(other.getByRole('button', { name: 'Favorite B two' })).toHaveAttribute('aria-pressed', 'false')
  await expect(other.getByRole('link', { name: /Gig/ })).toHaveCount(0)
  await other.context().close()
})

test('practice carries on where the visitor left it', async ({ page, app }) => {
  await page.goto(`${app.url}/songs/1`)
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Slower' }).click()
  await page.getByRole('link', { name: 'Back to library' }).click()
  await page.goto(`${app.url}/songs/1`)
  await expect(page.getByRole('button', { name: 'Speed 95%' })).toBeVisible({ timeout: 10_000 })
})

test('nothing offers to add, delete or rescan', async ({ page, app, isPhone }) => {
  await page.goto(app.url)
  await expect(songs(page)).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Options for A one' }).click()
  await expect(page.getByRole('menuitem')).toHaveText(['Add to setlist', 'Download', 'Download as Guitar Pro'])
  await page.keyboard.press('Escape')
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog')).toContainText('Choose a song')
  await expect(page.getByRole('dialog')).not.toContainText('Resume practicing')
  await expect(page.getByRole('dialog')).not.toContainText('Add songs')
  await page.keyboard.press('Escape')
  await openSidebar(page, isPhone)
  await expect(page.getByRole('link', { name: /My library/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Options for My library' })).toHaveCount(0)
})

test('a visitor can take a song with them', async ({ page, app }) => {
  await page.goto(app.url)
  for (const [item, name] of [['Download', 'Traditional - A one.atex'], ['Download as Guitar Pro', 'Traditional - A one.gp']] as const) {
    await page.getByRole('button', { name: 'Options for A one' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: item, exact: true }).click()
    expect((await download).suggestedFilename()).toBe(name)
  }
})

test('songs and jams can be edited and heard, but not saved', async ({ page, app }) => {
  await page.goto(`${app.url}/songs/1/edit`)
  await expect(page.getByText('Saving is off', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 10_000 })
  await page.keyboard.press('7')
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('.toasts')).toContainText('Saving is off in the demo')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  expect(readFileSync(join(app.library, 'a.atex'), 'utf8')).toBe(tex('A one'))

  await page.getByRole('link', { name: 'Back to player' }).click()
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await page.goto(`${app.url}/jam/tracks/slow-blues-in-a`)
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveAttribute('title', 'Saving is off in the demo')
})

test('a text tab can be tried, but not saved', async ({ page, app }) => {
  await page.goto(`${app.url}/paste`)
  await page.getByLabel('Text tab').fill(['e', 'B', 'G', 'D', 'A', 'E'].map(string => `${string}|--0--2--|`).join('\n'))
  await expect(page.locator('.at-surface').first()).toBeVisible()
  const create = page.getByRole('button', { name: 'Create and edit' })
  await expect(create).toBeDisabled()
  await expect(create).toHaveAttribute('title', 'Saving is off in the demo')
})
