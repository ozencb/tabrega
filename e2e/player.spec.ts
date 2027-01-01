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
  // The score can be drawn a moment later, and a touch before that hits nothing.
  await expect(page.locator('.score svg text').first()).toBeVisible()
  return centers
}

test('shows the score with its attribution and plays it', async ({ page, app }) => {
  await app.add('a.atex', tex('Ode to Joy'))
  await page.goto(app.url)
  await songs(page).getByRole('link').first().click()
  await expect(page.getByRole('heading', { name: 'Ode to Joy' })).toBeVisible()
  await playable(page)
  const score = page.locator('.score')
  // The header names the song, so the score starts with the music.
  await expect(page.getByRole('banner')).toContainText('Traditional · My library')
  await expect(score.getByText('Ode to Joy')).toHaveCount(0)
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
  await expect(bar(page).getByRole('button', { name: /^Stop looping/ })).toHaveCount(0)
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

async function openSong(page: Page, app: TestApp, query = '') {
  await app.add('a.atex', tex('A'))
  const id = await only(app)
  await page.goto(`${app.url}/songs/${id}${query}`)
  await playable(page)
  return id
}

test('bars and loop ends can be set from the keyboard', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  const id = await openSong(page, app)
  const loop = async () => (await app.call('GET', `/api/songs/${id}`)).state.loop
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('[')
  await expect.poll(loop).toEqual({ startBar: 1, endBar: expect.any(Number) })
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press(']')
  await expect.poll(loop).toEqual({ startBar: 1, endBar: 2 })
  await page.keyboard.press('l')
  await expect.poll(loop).toBe(null)
})

test('the player is driven by keys', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await openSong(page, app)
  await page.keyboard.press('-')
  await expect(bar(page).getByRole('button', { name: 'Speed 95%' })).toBeVisible()
  await page.keyboard.press('+')
  await expect(bar(page).getByRole('button', { name: 'Speed 100%' })).toBeVisible()
  await page.keyboard.press('t')
  await expect(page.getByRole('region', { name: 'Speed trainer' })).toBeVisible()
  await page.keyboard.press('v')
  await expect(page.getByRole('region', { name: 'Tracks' })).toBeVisible()
  await page.keyboard.press('m')
  await expect(bar(page).getByRole('button', { name: 'Metronome' })).toHaveAttribute('aria-pressed', 'true')
})

test('Escape closes what is open, then goes back', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  const id = await openSong(page, app, '?setlist=1')
  const here = `${app.url}/songs/${id}?setlist=1`
  await page.keyboard.press('v')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region', { name: 'Tracks' })).toHaveCount(0)
  await page.keyboard.press(',')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Options for A' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page).toHaveURL(here)
  await page.keyboard.press('Escape')
  await expect(page).not.toHaveURL(/songs/)
})

const cell = (page: Page, number: number) => page.getByRole('group', { name: 'Bars' }).getByRole('button', { name: `Bar ${number}`, exact: true })
const center = async (page: Page, number: number) => {
  const box = (await cell(page, number).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test('the bar strip jumps on a click and loops on a drag', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'mouse')
  await openSong(page, app)
  const cursor = page.locator('.note-band')
  const before = await cursor.boundingBox()
  await cell(page, 3).click()
  await expect(cell(page, 3)).toHaveAttribute('aria-current', 'true')
  await expect.poll(() => cursor.boundingBox()).not.toEqual(before)
  const [second, third] = [await center(page, 2), await center(page, 3)]
  await page.mouse.move(second.x, second.y)
  await page.mouse.down()
  await page.mouse.move(third.x, third.y, { steps: 5 })
  await page.mouse.up()
  await expect(page.locator('.loop-bands div').first()).toBeVisible()
  await bar(page).getByRole('button', { name: 'Stop looping 2 to 3' }).click()
  await expect(page.locator('.loop-bands div')).toHaveCount(0)
})

test('touch: the bar strip loops on hold and drag, not on a swipe', async ({ page, app, isPhone }) => {
  test.skip(!isPhone, 'touch')
  await openSong(page, app)
  const session = await page.context().newCDPSession(page)
  const touch = (type: string, point?: { x: number; y: number }) =>
    session.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: point ? [point] : [] })
  const [first, second] = [await center(page, 1), await center(page, 2)]
  await touch('touchStart', first)
  await page.waitForTimeout(500)
  await touch('touchMove', second)
  await touch('touchEnd')
  const loop = bar(page).getByRole('button', { name: 'Stop looping 1 to 2' })
  await expect(loop).toBeVisible()
  const third = await center(page, 3)
  await touch('touchStart', third)
  await touch('touchMove', { x: third.x - 60, y: third.y })
  await touch('touchEnd')
  await expect(loop).toBeVisible()
})

test('a long song scrolls the strip, not the page', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await app.add('long.atex', `\\title "Long"\n\\tempo 120\n${'0.1.1 | '.repeat(300)}`)
  await page.goto(`${app.url}/songs/${await only(app)}`)
  await playable(page)
  for (let i = 0; i < 80; i++) await page.keyboard.press('ArrowRight')
  await expect(cell(page, 81)).toHaveAttribute('aria-current', 'true')
  await expect(cell(page, 81)).toBeInViewport()
  expect(await page.getByRole('group', { name: 'Bars' }).evaluate(strip => strip.scrollLeft)).toBeGreaterThan(0)
  expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0])
})

test('speed steps with its buttons', async ({ page, app }) => {
  await openSong(page, app)
  await bar(page).getByRole('button', { name: 'Slower' }).click()
  await expect(bar(page).getByRole('button', { name: 'Speed 95%' })).toBeVisible()
  await bar(page).getByRole('button', { name: 'Faster' }).click()
  await expect(bar(page).getByRole('button', { name: 'Speed 100%' })).toBeVisible()
})

const scrolled = (page: Page) => page.locator('.score-sheet').evaluate(sheet => sheet.scrollTop)
const longSong = async (page: Page, app: TestApp) => {
  await app.add('long.atex', `\\title "Long"\n\\tempo 120\n${'0.1.4 0.1.4 0.1.4 0.1.4 | '.repeat(120)}`)
  await page.goto(`${app.url}/songs/${await only(app)}`)
  await playable(page)
}

test('Space plays after using the dock with a mouse', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await openSong(page, app)
  await cell(page, 3).click()
  await page.keyboard.press('Space')
  await expect(bar(page).getByRole('button', { name: 'Pause' })).toBeVisible()
  await page.keyboard.press('Space')
  await bar(page).getByRole('button', { name: 'Faster' }).click()
  await page.keyboard.press('Space')
  await expect(bar(page).getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect(bar(page).getByRole('button', { name: 'Speed 105%' })).toBeVisible()
})

test('a jump while paused brings the bar into view', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await longSong(page, app)
  expect(await scrolled(page)).toBe(0)
  await cell(page, 50).click()
  await expect.poll(() => scrolled(page)).toBeGreaterThan(100)
  await expect(page.locator('.note-band')).toBeInViewport()
})

test('holding Space does not scroll the score', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await longSong(page, app)
  await page.locator('.score').click({ position: { x: 5, y: 5 } })
  const before = await scrolled(page)
  await page.keyboard.down('Space')
  for (let i = 0; i < 5; i++) await page.keyboard.down('Space')
  await page.keyboard.up('Space')
  await page.waitForTimeout(300)
  // Playing scrolls past the title, but a page scroll from the browser would be far more.
  expect(await scrolled(page)).toBeLessThan(before + 200)
})

test('the current bar is marked in a readable colour inside a loop', async ({ page, app }) => {
  await openSong(page, app)
  await page.keyboard.press('l')
  const [shadow, onAccent] = await cell(page, 1).evaluate(element => [getComputedStyle(element).boxShadow, getComputedStyle(element).color])
  expect(shadow).toContain(onAccent)
})

test('Escape works from a panel field', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await openSong(page, app)
  await page.keyboard.press('t')
  await page.getByRole('region', { name: 'Speed trainer' }).getByRole('spinbutton').first().focus()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region', { name: 'Speed trainer' })).toHaveCount(0)
  await expect(page).toHaveURL(/songs/)
})

test('Escape leaves a song that cannot be played', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'keyboard')
  await app.add('a.atex', '\\title "Broken"\n0.1.4 0.9.4 |')
  await page.goto(`${app.url}/songs/${await only(app)}`)
  await expect(page.getByText('Note string is out of range')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).not.toHaveURL(/songs/)
})

test('the header names a tuning and capo that are not the usual ones', async ({ page, app }) => {
  await app.add('a.atex', tex('Ode to Joy').replace('(E4 B3 G3 D3 A2 E2)', '(E4 B3 G3 D3 A2 D2)\n\\capo 2'))
  await page.goto(`${app.url}/songs/${await only(app)}`)
  await playable(page)
  await expect(page.getByRole('banner')).toContainText('Drop D · Capo 2')
  await expect(page.locator('.score').getByText('Tuning')).toHaveCount(0)
})
