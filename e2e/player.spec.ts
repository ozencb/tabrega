import type { Page } from '@playwright/test'
import { expect, odeToJoyXml, songs, test, tex, type TestApp } from './helpers.ts'

const defaults = { speed: 100, loop: null, tracks: [], shownTracks: [0], staff: 'both', click: false, countIn: false }
const only = async (app: TestApp) => (await app.call('GET', '/api/songs'))[0].id as number
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Playback' })
const playable = (page: Page) => expect(bar(page).getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })

/** The score is a drawing, so bars are found by looping them and measuring the highlight. */
async function barCenters(page: Page, app: TestApp, id: number, bars: number[]) {
  const centers = []
  for (const index of bars) {
    await app.call('PUT', `/api/songs/${id}/player-state`, { ...defaults, loop: { startBar: index, endBar: index } })
    await page.goto(`${app.url}/songs/${id}`)
    await playable(page)
    const box = await page.locator('.loop-bands div').evaluate(band => band.getBoundingClientRect().toJSON() as DOMRect)
    centers.push({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
    // Leaving saves the state once more, so wait for that before setting the next one.
    await page.goto('about:blank')
    await page.waitForTimeout(100)
  }
  await app.call('PUT', `/api/songs/${id}/player-state`, defaults)
  await page.goto(`${app.url}/songs/${id}`)
  await playable(page)
  return centers
}

test('shows the score with its attribution and plays it', async ({ page, app }) => {
  await app.add('a.atex', tex('Ode to Joy'))
  await page.goto(app.url)
  await songs(page).getByRole('link').first().click()
  await expect(page.getByRole('heading', { name: 'Ode to Joy' })).toBeVisible()
  await playable(page)
  const score = page.locator('.score')
  await expect(score.getByText('Ode to Joy')).toBeInViewport()
  const sheet = page.locator('.score-sheet')
  await sheet.evaluate(element => element.scrollTo(0, element.scrollHeight))
  await expect(score.getByText('Public domain')).toBeInViewport()
  await expect(score.getByText('All Rights Reserved')).toHaveCount(0)
  await sheet.evaluate(element => element.scrollTo(0, 0))
  const cursor = page.locator('.note-band')
  const before = await cursor.boundingBox()
  await bar(page).getByRole('button', { name: 'Play' }).click()
  await expect(bar(page).getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect.poll(async () => (await cursor.boundingBox())?.x).not.toBe(before?.x)
  await page.locator('body').press('Space')
  await expect(bar(page).getByRole('button', { name: 'Play' })).toBeVisible()
})

test('dragging across bars loops exactly those bars', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'mouse')
  await app.add('a.atex', tex('A'))
  const [second, third] = await barCenters(page, app, await only(app), [1, 2])
  await page.mouse.move(third!.x, third!.y)
  await page.mouse.down()
  await page.mouse.move(second!.x, second!.y, { steps: 8 })
  await page.mouse.up()
  await expect(bar(page).getByRole('button', { name: 'Stop looping 2 to 3' })).toBeVisible()
  await expect(page.locator('.loop-bands div').first()).toBeVisible()
  await page.keyboard.press('l')
  await expect(bar(page).getByRole('button', { name: 'Loop', exact: true })).toBeVisible()
  await expect(page.locator('.loop-bands div')).toHaveCount(0)

  await page.mouse.click(third!.x, third!.y)
  await page.keyboard.press('l')
  await expect(bar(page).getByRole('button', { name: 'Stop looping Bar 3' })).toBeVisible()
})

test('touch: hold and drag loops, a plain swipe does not', async ({ page, app, isPhone }) => {
  test.skip(!isPhone, 'touch')
  await app.add('a.atex', tex('A'))
  const [first, second] = await barCenters(page, app, await only(app), [0, 1])
  const session = await page.context().newCDPSession(page)
  const touch = (type: string, point?: { x: number; y: number }) =>
    session.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: point ? [point] : [] })
  await touch('touchStart', first)
  await page.waitForTimeout(500)
  await touch('touchMove', { x: (first!.x + second!.x) / 2, y: first!.y })
  await touch('touchMove', second)
  await touch('touchEnd')
  const loop = bar(page).getByRole('button', { name: 'Stop looping 1 to 2' })
  await expect(loop).toBeVisible()

  await touch('touchStart', second)
  await touch('touchMove', { x: second!.x, y: second!.y - 60 })
  await touch('touchEnd')
  await expect(loop).toBeVisible()
})

test('practice settings are remembered and offered in the library', async ({ page, app }) => {
  await app.add('a.atex', tex('Ode to Joy'))
  const id = await only(app)
  await app.call('PUT', `/api/songs/${id}/player-state`, { ...defaults, loop: { startBar: 1, endBar: 2 } })
  await page.goto(`${app.url}/songs/${id}`)
  await playable(page)
  await bar(page).getByRole('button', { name: /^Speed/ }).click()
  await page.getByRole('region', { name: 'Speed' }).getByRole('button', { name: '75%' }).click()
  await bar(page).getByRole('button', { name: 'Tracks' }).click()
  const tracks = page.getByRole('region', { name: 'Tracks' })
  await tracks.getByRole('button', { name: 'Mute Bass' }).click()
  await tracks.getByRole('button', { name: 'Notes' }).click()
  await page.getByRole('link', { name: 'Back to library' }).click()

  const strip = page.getByRole('region', { name: 'Continue practicing' })
  await expect(strip).toContainText('Continue from bars 2 to 3 at 75%')
  await strip.getByRole('link', { name: 'Resume' }).click()
  await playable(page)
  await expect(bar(page).getByRole('button', { name: 'Speed 75%' })).toBeVisible()
  await bar(page).getByRole('button', { name: 'Tracks' }).click()
  await expect(tracks.getByRole('button', { name: 'Mute Bass' })).toHaveAttribute('aria-pressed', 'true')
  await expect(tracks.getByRole('button', { name: 'Notes' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(tracks).toHaveCount(0)
})

test('several tracks can be shown together', async ({ page, app }) => {
  await app.add('a.atex', tex('A'))
  await page.goto(`${app.url}/songs/${await only(app)}`)
  await playable(page)
  const height = async () => (await page.locator('.score').boundingBox())!.height
  const alone = await height()
  await bar(page).getByRole('button', { name: 'Tracks' }).click()
  const tracks = page.getByRole('region', { name: 'Tracks' })
  const lead = tracks.getByRole('button', { name: 'Lead', exact: true })
  const bass = tracks.getByRole('button', { name: 'Bass', exact: true })
  await bass.click()
  await expect(lead).toHaveAttribute('aria-pressed', 'true')
  await expect(bass).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(height).toBeGreaterThan(alone * 1.4)
  await lead.click()
  await expect(lead).toHaveAttribute('aria-pressed', 'false')
  await bass.click()
  await expect(bass).toHaveAttribute('aria-pressed', 'true')
})

test('closing the page keeps the last change', async ({ page, app }) => {
  await app.add('a.atex', tex('A'))
  const id = await only(app)
  await page.goto(`${app.url}/songs/${id}`)
  await playable(page)
  await bar(page).getByRole('button', { name: 'Metronome' }).click()
  await page.goto('about:blank')
  await expect.poll(async () => (await app.call('GET', `/api/songs/${id}`)).state.click).toBe(true)
})

test('mistakes in a song show where they are', async ({ page, app }) => {
  await app.add('a.atex', '\\title "Broken"\n0.1.4 0.9.4 |')
  await page.goto(`${app.url}/songs/${await only(app)}`)
  await expect(page.getByText('Line 2, column 9: Note string is out of range')).toBeVisible()
})

test('MusicXML plays too', async ({ page, app }) => {
  await app.add('a.musicxml', odeToJoyXml)
  await page.goto(`${app.url}/songs/${await only(app)}`)
  await playable(page)
})

test('an unreachable linked song explains itself and can be retried', async ({ page, app, site }) => {
  await app.call('POST', '/api/sources', { url: site.setCollection('Remote', [{ path: 'x.atex', title: 'Far away' }]) })
  const content = site.files.get('/x.atex')!
  site.files.delete('/x.atex')
  await page.goto(`${app.url}/songs/${await only(app)}`)
  await expect(page.getByText(/answered with error 404/)).toBeVisible()
  site.files.set('/x.atex', content)
  await page.getByRole('button', { name: 'Try again' }).click()
  await playable(page)
  await page.getByRole('button', { name: 'Save to my library' }).click()
  await expect(page.getByRole('status')).toContainText('Saved Far away to your library')
  await expect(page.getByText('My library')).toBeVisible()
})

test('a setlist can be walked through, skipping unavailable songs', async ({ page, app, site }) => {
  const { source } = await app.call('POST', '/api/sources', { url: site.setCollection('Remote', [{ path: 'x.atex', title: 'Remote song' }]) })
  await app.add('a.atex', tex('First'))
  await app.add('b.atex', tex('Last'))
  const all: { id: number; title: string }[] = await app.call('GET', '/api/songs')
  const id = (title: string) => all.find(song => song.title === title)!.id
  const list = await app.call('POST', '/api/setlists', { name: 'Gig' })
  await app.call('PUT', `/api/setlists/${list.id}`, { songIds: [id('First'), id('Remote song'), id('Last')] })
  site.stop()
  await app.call('POST', `/api/sources/${source.id}/refresh`)

  await page.goto(`${app.url}/?setlist=${list.id}`)
  await page.getByRole('link', { name: /First/ }).click()
  await expect(page.getByRole('button', { name: 'Previous song' })).toBeDisabled()
  await page.getByRole('button', { name: 'Next song' }).click()
  await expect(page.getByRole('heading', { name: 'Last' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Next song' })).toBeDisabled()
  await playable(page)
})

test('losing the network for a moment does not stop practice', async ({ page, app, context }) => {
  await app.add('a.atex', tex('A'))
  await page.goto(`${app.url}/songs/${await only(app)}`)
  await playable(page)
  await bar(page).getByRole('button', { name: 'Play' }).click()
  await context.setOffline(true)
  await page.waitForTimeout(300)
  await context.setOffline(false)
  await page.waitForTimeout(700)
  await expect(bar(page).getByRole('button', { name: 'Pause' })).toBeVisible()
})
