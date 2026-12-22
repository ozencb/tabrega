import type { Page } from '@playwright/test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, openSidebar, songs, test, tex, type TestApp } from './helpers.ts'

const titles = (page: Page) => songs(page).locator('.song-title').allTextContents()

const short = (title: string, bars = 1) => `\\title "${title}"\n\\tempo 300\n.\n${Array(bars).fill(':4 0.1 0.1 0.1 0.1').join(' | ')} |`

async function gig(app: TestApp, order: string[], bars = 1) {
  for (const name of new Set(order)) await app.add(`${name}.atex`, short(name, bars))
  const all = await app.call<{ id: number; title: string }[]>('GET', '/api/songs')
  const list = await app.call<{ id: number }>('POST', '/api/setlists', { name: 'Gig' })
  const songIds = order.map(name => all.find(song => song.title === name)!.id)
  await app.call('PUT', `/api/setlists/${list.id}`, { songIds })
  return { list: list.id, songIds, run: `${app.url}/songs/${songIds[0]}?setlist=${list.id}&play=1&at=0` }
}

/** Starting from the button gives the page the tap that browsers want before playing sound. */
async function playSetlist(page: Page, app: TestApp, list: number) {
  await page.goto(`${app.url}/?setlist=${list}`)
  await page.getByRole('link', { name: 'Play setlist' }).click()
}

const at = (position: number) => new RegExp(`at=${position}(&|$)`)

test('setlists can be made, filled, reordered, renamed and deleted', async ({ page, app, isPhone }) => {
  for (const title of ['A one', 'B two', 'C three']) await app.add(`${title}.atex`, tex(title))
  await page.goto(app.url)

  await page.getByRole('button', { name: 'Options for A one' }).click()
  await page.getByRole('menuitem', { name: 'Add to setlist' }).click()
  await page.getByRole('dialog').getByLabel('New setlist').fill('Gig')
  await page.getByRole('dialog').getByRole('button', { name: 'Create and add' }).click()
  await expect(page.getByRole('status')).toContainText('Added A one to Gig')
  for (const title of ['B two', 'C three']) {
    await page.getByRole('button', { name: `Options for ${title}` }).click()
    await page.getByRole('menuitem', { name: 'Add to setlist' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Gig' }).click()
    await expect(page.getByRole('status')).toContainText(`Added ${title} to Gig`)
  }

  await openSidebar(page, isPhone)
  await page.getByRole('link', { name: /^Gig/ }).click()
  await expect.poll(() => titles(page)).toEqual(['A one', 'B two', 'C three'])

  await page.getByRole('button', { name: 'Move A one' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => titles(page)).toEqual(['B two', 'A one', 'C three'])
  await expect(page.getByRole('button', { name: 'Move A one' })).toBeFocused()

  if (isPhone) await expect(page.getByRole('navigation', { name: 'Library' })).toBeHidden()
  const from = (await page.getByRole('button', { name: 'Move C three' }).boundingBox())!
  const to = (await page.getByRole('button', { name: 'Move B two' }).boundingBox())!
  await page.mouse.move(from.x + 10, from.y + 20)
  await page.mouse.down()
  await page.mouse.move(to.x + 10, to.y + 18, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => titles(page)).toEqual(['C three', 'B two', 'A one'])
  await page.reload()
  await expect.poll(() => titles(page)).toEqual(['C three', 'B two', 'A one'])

  await page.getByRole('button', { name: 'Options for B two' }).click()
  await page.getByRole('menuitem', { name: 'Remove from setlist' }).click()
  await expect.poll(() => titles(page)).toEqual(['C three', 'A one'])

  await openSidebar(page, isPhone)
  await page.getByRole('button', { name: 'Options for Gig' }).click()
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Band set')
  await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click()
  await page.getByRole('button', { name: 'Options for Band set' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(page.getByRole('dialog')).toContainText('The songs stay in your library')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(songs(page)).toHaveCount(3)
})

test('an empty setlist can be created from the sidebar', async ({ page, app, isPhone }) => {
  await page.goto(app.url)
  await openSidebar(page, isPhone)
  await page.getByRole('button', { name: 'New setlist' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('This week')
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click()
  await expect(page.getByText('This setlist is empty')).toBeVisible()
})

test('a run plays each song in turn and stops after the last', async ({ page, app }) => {
  const { list } = await gig(app, ['A', 'B', 'A', 'C'])
  await playSetlist(page, app, list)
  for (const position of [1, 2, 3]) await expect(page).toHaveURL(at(position), { timeout: 10_000 })
  await expect(page.getByRole('heading', { name: 'C', exact: true })).toBeVisible()
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 10_000 })
  await expect(play).toBeVisible({ timeout: 10_000 })
  await expect(page).toHaveURL(at(3))
})

test('a song twice in a row starts again in a run', async ({ page, app }) => {
  const { list } = await gig(app, ['A', 'A', 'B'])
  await playSetlist(page, app, list)
  await expect(page).toHaveURL(at(1), { timeout: 10_000 })
  await expect(page.getByRole('heading', { name: 'B', exact: true })).toBeVisible({ timeout: 10_000 })
})

test('a song opened from a setlist does not advance', async ({ page, app }) => {
  const { list, songIds } = await gig(app, ['A', 'B'])
  await page.goto(`${app.url}/songs/${songIds[0]}?setlist=${list}`)
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await play.click({ timeout: 10_000 })
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect(play).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(500)
  await expect(page.getByRole('heading', { name: 'A', exact: true })).toBeVisible()
})

test('leaving a run drops it from the links', async ({ page, app }) => {
  const { list, run } = await gig(app, ['A', 'B'])
  await page.goto(run)
  await expect(page.getByRole('link', { name: 'Back to library' })).toHaveAttribute('href', `/?setlist=${list}`)
  await expect(page.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', new RegExp(`/edit\\?setlist=${list}$`))
})

test('a saved loop is skipped in a run and kept', async ({ page, app }) => {
  const { list, songIds } = await gig(app, ['A', 'B'])
  const loop = { startBar: 0, endBar: 0 }
  const state = { speed: 100, loop, tracks: [], shownTracks: [0], staff: 'both', click: false, countIn: false }
  await app.call('PUT', `/api/songs/${songIds[0]}/player-state`, state)
  await playSetlist(page, app, list)
  await expect(page.getByRole('heading', { name: 'B', exact: true })).toBeVisible({ timeout: 10_000 })
  await expect.poll(async () => (await app.call('GET', `/api/songs/${songIds[0]}`)).state.loop).toEqual(loop)
})

test('Play setlist starts at the first playable song', async ({ page, app }) => {
  const { list } = await gig(app, ['A', 'B', 'C'])
  rmSync(join(app.library, 'A.atex'))
  await app.call('POST', '/api/library/rescan')
  await page.goto(`${app.url}/?setlist=${list}`)
  await page.getByRole('link', { name: 'Play setlist' }).click()
  await expect(page.getByRole('heading', { name: 'C', exact: true })).toBeVisible({ timeout: 10_000 })
})

test('an empty setlist has nothing to play', async ({ page, app }) => {
  const list = await app.call<{ id: number }>('POST', '/api/setlists', { name: 'Gig' })
  await page.goto(`${app.url}/?setlist=${list.id}`)
  await expect(page.getByText('This setlist is empty')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Play setlist' })).toHaveCount(0)
})

test('a run opened by its address waits for Play, then carries on', async ({ page, app }) => {
  const { run } = await gig(app, ['A', 'B'])
  await page.goto(run)
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled({ timeout: 10_000 })
  // Long enough for the song to have ended, had it started by itself.
  await page.waitForTimeout(2000)
  await expect(page.getByRole('heading', { name: 'A', exact: true })).toBeVisible()
  await play.click()
  await expect(page.getByRole('heading', { name: 'B', exact: true })).toBeVisible({ timeout: 10_000 })
})

test('going back into a run waits for Play', async ({ page, app }) => {
  const { list } = await gig(app, ['A', 'B'], 20)
  await playSetlist(page, app, list)
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 10_000 })
  await page.getByRole('link', { name: 'Edit' }).click()
  await expect(page.getByRole('link', { name: 'Back to player' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 10_000 })
  await page.waitForTimeout(500)
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0)
})

test('a dialog about one song does not carry over to the next', async ({ page, app }) => {
  const { list } = await gig(app, ['A', 'B', 'A', 'B'], 5)
  await playSetlist(page, app, list)
  await expect(page).toHaveURL(at(2), { timeout: 20_000 })
  await page.getByRole('button', { name: 'Options for A' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(page.getByRole('dialog')).toContainText('Delete A?')
  await expect(page).toHaveURL(at(3), { timeout: 10_000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('saving a linked song keeps the place in the setlist', async ({ page, app, site }) => {
  await app.call('POST', '/api/sources', { url: site.setCollection('Remote', [{ path: 'l.atex', title: 'L' }]) })
  await app.add('B.atex', short('B'))
  const all = await app.call<{ id: number; title: string }[]>('GET', '/api/songs')
  const id = (title: string) => all.find(song => song.title === title)!.id
  const list = await app.call<{ id: number }>('POST', '/api/setlists', { name: 'Gig' })
  await app.call('PUT', `/api/setlists/${list.id}`, { songIds: [id('L'), id('B'), id('L')] })
  await page.goto(`${app.url}/songs/${id('L')}?setlist=${list.id}&play=1&at=2`)
  await page.getByRole('button', { name: 'Save to my library' }).click()
  await expect(page.getByRole('button', { name: 'Save to my library' })).toHaveCount(0)
  await expect(page).toHaveURL(at(2))
  await expect(page.getByRole('button', { name: 'Next song' })).toBeDisabled()
})
