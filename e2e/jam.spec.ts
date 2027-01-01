import type { Page } from '@playwright/test'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findClicks, intervalsMs } from '../web/test/clicks.ts'
import { expect, odeToJoy, openSidebar, test, type TestApp } from './helpers.ts'
import { keepBusy, recordAudio } from './recorder.ts'

const BLUES = '/jam/tracks/slow-blues-in-a'
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Playback' })
const chord = (page: Page, name: string) => page.getByRole('heading', { name, exact: true, level: 2 })
const mark = (page: Page, string: number, fret: number) => page.locator(`.neck [data-string="${string}"][data-fret="${fret}"]`)
const toggle = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const openView = (page: Page) => toggle(page, 'View').click()
const bar = (page: Page, number: number) => page.getByRole('button', { name: new RegExp(`^Bar ${number},`) })

async function openJam(page: Page, app: TestApp, path = BLUES) {
  await page.goto(app.url + path)
  await expect(toolbar(page).getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 15_000 })
}

test('plays, and the neck follows the chords', async ({ page, app }) => {
  await openJam(page, app)
  await toggle(page, 'Chord notes').click()
  await expect(chord(page, 'A7')).toBeVisible()
  await expect(mark(page, 1, 5)).toHaveAttribute('data-kind', 'root')
  await toolbar(page).getByRole('button', { name: 'Play' }).click()
  await expect(chord(page, 'D7')).toBeVisible({ timeout: 12_000 })
  await expect(mark(page, 1, 5)).toHaveAttribute('data-kind', 'chord')
  await expect(mark(page, 3, 7)).toHaveAttribute('data-kind', 'root')
  await page.locator('body').press('Space')
  await expect(toolbar(page).getByRole('button', { name: 'Play' })).toBeVisible()
})

test('the whole neck and the chord are in view', async ({ page, app }) => {
  await openJam(page, app)
  await expect(chord(page, 'A7')).toBeInViewport({ ratio: 1 })
  await expect(mark(page, 1, 5)).toBeInViewport({ ratio: 1 })
  await expect(mark(page, 6, 5)).toBeInViewport({ ratio: 1 })
  await expect(bar(page, 12)).toBeInViewport({ ratio: 1 })
})

test('starts with only the scale, and keeps choices', async ({ page, app }) => {
  await openJam(page, app)
  await expect(mark(page, 1, 5)).toHaveAttribute('data-kind', 'root')
  await expect(page.locator('.neck [data-kind=chord]')).toHaveCount(0)
  await page.locator('body').press('1')
  await expect(page.locator('.neck [data-kind]')).toHaveCount(0)
  await page.locator('body').press('2')
  await expect(page.locator('.neck [data-kind=chord]').first()).toBeVisible()
  await page.reload()
  await expect(toggle(page, 'Scale')).toHaveAttribute('aria-pressed', 'false')
  await expect(toggle(page, 'Chord notes')).toHaveAttribute('aria-pressed', 'true')
})

test('shows what the next chord brings in the bar before it', async ({ page, app }) => {
  await openJam(page, app)
  await toggle(page, 'Next chord').click()
  await expect(page.getByText('next bar')).toBeVisible()
  await expect(mark(page, 2, 7)).toHaveAttribute('data-coming', 'true')
  await bar(page, 3).click()
  await expect(page.getByText('in 2 bars')).toBeVisible()
  await expect(page.locator('.neck [data-coming=true]')).toHaveCount(0)
})

test('the settings for the neck are out of the way until asked for', async ({ page, app }) => {
  await openJam(page, app)
  const view = toggle(page, 'View')
  await expect(view).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle(page, 'Scale')).toBeVisible()
  await expect(toggle(page, 'Role')).toHaveCount(0)
  await expect(page.getByLabel('Instrument and tuning')).toHaveCount(0)
  await view.click()
  await expect(view).toHaveAttribute('aria-expanded', 'true')
  await expect(toggle(page, 'Role')).toBeVisible()
  await view.click()
  await expect(toggle(page, 'Role')).toHaveCount(0)
})

test('labels by role', async ({ page, app }) => {
  await openJam(page, app)
  await openView(page)
  await expect(mark(page, 1, 5)).toHaveText('A')
  await toggle(page, 'Role').click()
  await expect(mark(page, 1, 5)).toHaveText('R')
  await toggle(page, 'Nothing').click()
  await expect(mark(page, 1, 5)).toHaveText('')
})

test('a click on a bar moves there', async ({ page, app }) => {
  await openJam(page, app)
  await bar(page, 9).click()
  await expect(chord(page, 'E7')).toBeVisible()
  await expect(bar(page, 9)).toHaveAttribute('aria-current', 'true')
})

test('the tempo changes only for now', async ({ page, app }) => {
  await openJam(page, app)
  await toolbar(page).getByRole('button', { name: 'Faster' }).click()
  await expect(toolbar(page).getByText('84 bpm')).toBeVisible()
  await openJam(page, app)
  await expect(toolbar(page).getByText('80 bpm')).toBeVisible()
})

test('changing the scale changes the neck', async ({ page, app }) => {
  await openJam(page, app)
  await openView(page)
  await expect(mark(page, 1, 9)).toHaveCount(0)
  await page.getByLabel('Scale', { exact: true }).and(page.locator('select')).selectOption('A major pentatonic')
  await expect(mark(page, 1, 9)).toHaveText('C♯')
  await page.locator('body').press('Space')
  await expect(toolbar(page).getByRole('button', { name: 'Pause' })).toBeVisible()
})

test('loops past the last bar', async ({ page, app }) => {
  await openJam(page, app)
  for (let i = 0; i < 10; i++) await page.locator('body').press('+')
  await bar(page, 12).click()
  await toolbar(page).getByRole('button', { name: 'Play' }).click()
  await expect(chord(page, 'E7')).toBeVisible()
  await expect(chord(page, 'A7')).toBeVisible({ timeout: 10_000 })
  await expect(toolbar(page).getByRole('button', { name: 'Pause' })).toBeVisible()
})

test('sounds that fail can be tried again', async ({ page, app }) => {
  await page.route('**/jam-sounds/**', route => route.fulfill({ status: 404 }), { times: 1 })
  await page.goto(app.url + BLUES)
  await expect(page.getByText('The sounds could not be loaded.')).toBeVisible()
  await expect(toolbar(page).getByRole('button', { name: 'Play' })).toBeDisabled()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(toolbar(page).getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 15_000 })
})

test('a page that is not a sound file counts as a failure', async ({ page, app }) => {
  await page.route('**/jam-sounds/**', route => route.fulfill({ status: 200, body: '<h1>Please log in</h1>' }), { times: 1 })
  await page.goto(app.url + BLUES)
  await expect(page.getByText('The sounds could not be loaded.')).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(toolbar(page).getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 15_000 })
})

test('menus keep the keyboard until it moves on', async ({ page, app }) => {
  await openJam(page, app)
  await openView(page)
  const tuning = page.getByLabel('Instrument and tuning')
  await tuning.focus()
  await page.keyboard.press('b')
  await expect(tuning).toHaveValue('bass')
  await expect(tuning).toBeFocused()
})

const theory = (page: Page) => page.locator('.jam .theory')

test('a theory chart is off until chosen, and follows the chord', async ({ page, app }) => {
  await openJam(page, app)
  await openView(page)
  await expect(theory(page)).toHaveCount(0)
  await toggle(page, 'Circle').click()
  await expect(theory(page).locator('[data-current=true]')).toHaveAttribute('data-index', '3')
  await bar(page, 5).click()
  await expect(theory(page).locator('[data-current=true]')).toHaveAttribute('data-index', '2')
  await toggle(page, 'In key').click()
  await expect(theory(page)).toContainText('D7 outside: F♯')
  await page.locator('body').press('4')
  await expect(theory(page)).toHaveCount(0)
  await page.locator('body').press('4')
  await page.reload()
  await expect(theory(page)).toHaveAttribute('data-chart', 'key')
})

for (const name of ['Circle', 'In key', 'Intervals']) {
  test(`the ${name} chart leaves the neck in view`, async ({ page, app, isPhone }) => {
    await openJam(page, app)
    await openView(page)
    await toggle(page, name).click()
    if (isPhone) return expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    for (const target of [chord(page, 'A7'), mark(page, 1, 5), mark(page, 6, 5), bar(page, 12), toggle(page, 'Off')]) await expect(target).toBeInViewport({ ratio: 1 })
  })
}

test('the large chart follows the music', async ({ page, app, isPhone }) => {
  await openJam(page, app)
  await openView(page)
  await toggle(page, 'Circle').click()
  await toggle(page, 'Larger chart').click()
  const dialog = page.getByRole('dialog', { name: 'Theory' })
  await page.keyboard.press('Space')
  await expect(dialog.locator('[data-current=true]')).toHaveAttribute('data-index', '2', { timeout: 12_000 })
  await page.keyboard.press('Space')
  await dialog.getByRole('button', { name: 'Intervals' }).click()
  await expect(dialog.locator('.theory')).toHaveAttribute('data-chart', 'intervals')
  if (isPhone) expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(theory(page)).toHaveAttribute('data-chart', 'intervals')
  await expect(toolbar(page).getByRole('button', { name: 'Play' })).toBeVisible()
})

for (const name of ['In key', 'Intervals', 'Circle']) {
  test(`nothing shifts under the ${name} chart as the chords change`, async ({ page, app }) => {
    await openJam(page, app, '/jam/tracks/minor-blues-in-a')
    await openView(page)
    await toggle(page, name).click()
    const places = async () => [await theory(page).boundingBox(), await page.locator('.neck').boundingBox()]
    const before = await places()
    for (const number of [5, 10]) {
      await bar(page, number).click()
      await expect(bar(page, number)).toHaveAttribute('aria-current', 'true')
      expect(await places()).toEqual(before)
    }
  })
}

test('the large charts say what their marks mean', async ({ page, app }) => {
  await openJam(page, app)
  await openView(page)
  await toggle(page, 'Circle').click()
  await toggle(page, 'Larger chart').click()
  const dialog = page.getByRole('dialog', { name: 'Theory' })
  for (const text of ['Current chord', 'Next chord', 'In this jam', 'Key']) await expect(dialog.getByRole('listitem').getByText(text, { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Intervals' }).click()
  for (const text of ['Chord and scale', 'Chord only', 'Scale only']) await expect(dialog.getByRole('listitem').getByText(text, { exact: true })).toBeVisible()
})

test('an unknown track says so', async ({ page, app }) => {
  await page.goto(`${app.url}/jam/tracks/nope`)
  await expect(page.getByRole('heading', { name: 'There is no such jam' })).toBeVisible()
})

test('one position fits a phone', async ({ page, app, isPhone }) => {
  test.skip(!isPhone, 'phones only')
  await openJam(page, app)
  await openView(page)
  await expect(page.getByText('Frets 5–9')).toBeVisible()
  await expect(mark(page, 1, 12)).toHaveCount(0)
  const instrument = (await page.locator('.helper-group select').first().boundingBox())!
  expect(Math.abs(instrument.x + instrument.width / 2 - 195)).toBeLessThan(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Higher position' }).click()
  await expect(page.getByText('Frets 6–10')).toBeVisible()
  await toggle(page, 'Whole').click()
  await expect(mark(page, 1, 12)).toBeAttached()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('opens a built-in track from the library', async ({ page, app, isPhone }) => {
  await page.goto(app.url)
  await openSidebar(page, isPhone)
  await page.getByRole('navigation', { name: 'Library' }).getByRole('link', { name: 'Jam' }).click()
  await expect(page.getByRole('heading', { name: 'Jam', level: 1 })).toBeVisible()
  await page.getByRole('link', { name: /Minor blues in A/ }).click()
  await expect(page.getByRole('heading', { name: 'Minor blues in A' })).toBeVisible()
  await page.locator('body').press('Escape')
  await expect(page.getByRole('heading', { name: 'Jam', level: 1, exact: true })).toBeVisible()
  await page.locator('body').press('Escape')
  await expect(page).toHaveURL(`${app.url}/`)
})

test('edits a built-in track', async ({ page, app }) => {
  await openJam(page, app)
  await bar(page, 12).click()
  await toggle(page, 'Edit jam').click()
  await page.getByLabel('Bar 2', { exact: true }).fill('dmin7')
  for (let i = 0; i < 4; i++) await toggle(page, 'Remove bar').click()
  await toggle(page, 'Jam').click()
  await expect(chord(page, 'A7')).toBeVisible()
  await expect(bar(page, 9)).toHaveCount(0)
  await bar(page, 2).click()
  await expect(chord(page, 'Dm7')).toBeVisible()
  await expect(toolbar(page).getByRole('button', { name: 'Play' })).toBeEnabled()
})

test('changing the key moves the chords', async ({ page, app }) => {
  await openJam(page, app)
  await toggle(page, 'Edit jam').click()
  await page.getByLabel('Key').selectOption('C')
  await expect(page.getByLabel('Bar 1', { exact: true })).toHaveValue('C7')
  await expect(page.getByLabel('Scale').locator('option:checked')).toHaveText('C minor pentatonic')
})

test('explains an unknown chord', async ({ page, app }) => {
  await openJam(page, app)
  await toggle(page, 'Edit jam').click()
  await page.getByLabel('Bar 2', { exact: true }).fill('C/G')
  await expect(page.getByText('"C/G" is not a chord Tabrega knows.')).toBeVisible()
  await expect(toggle(page, 'Jam')).toBeDisabled()
  await page.getByLabel('Bar 2', { exact: true }).fill('C')
  await expect(toggle(page, 'Jam')).toBeEnabled()
})

test('cancelling leaves the jam as it was', async ({ page, app }) => {
  await openJam(page, app)
  await toggle(page, 'Edit jam').click()
  await page.getByLabel('Bar 1', { exact: true }).fill('E7')
  await toggle(page, 'Cancel').click()
  await expect(chord(page, 'A7')).toBeVisible()
})

test('builds from blank, and one chord never changes', async ({ page, app }) => {
  await page.goto(`${app.url}/jam`)
  await page.getByRole('link', { name: 'Blank jam' }).click()
  await page.getByLabel('Title').fill('Vamp')
  await page.getByLabel('Bar 1', { exact: true }).fill('Dm7')
  await toggle(page, 'Add bar').click()
  await expect(page.getByLabel('Bar 5', { exact: true })).toBeVisible()
  await toggle(page, 'Jam').click()
  await expect(page.getByRole('heading', { name: 'Vamp' })).toBeVisible()
  await toggle(page, 'Next chord').click()
  await expect(toolbar(page).getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 15_000 })
  await toolbar(page).getByRole('button', { name: 'Play' }).click()
  await expect(chord(page, 'Dm7')).toBeVisible()
  await expect(page.locator('.neck [data-coming=true]')).toHaveCount(0)
  await expect(bar(page, 2)).toHaveAttribute('aria-current', 'true', { timeout: 12_000 })
})

const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true })
const jamFile = (app: TestApp) => join(app.library, 'Jams/Slow blues in A.atex')

/** Saves slow blues with another chord in its second bar. */
async function saveJam(page: Page, app: TestApp) {
  await openJam(page, app)
  await toggle(page, 'Edit jam').click()
  await page.getByLabel('Bar 2', { exact: true }).fill('E7')
  await toggle(page, 'Jam').click()
  await save(page).click()
  await expect(page).toHaveURL(/\/jam\/songs\/\d+$/)
  await expect(toolbar(page).getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 15_000 })
}

test('saves a jam as a file and opens it again', async ({ page, app }) => {
  await saveJam(page, app)
  expect(readFileSync(jamFile(app), 'utf8')).toMatch(/^\/\/ tabrega-jam: /)
  await page.goto(`${app.url}/jam`)
  await page.getByRole('region', { name: 'Saved' }).getByRole('link', { name: /Slow blues in A/ }).click()
  await expect(toolbar(page).getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 15_000 })
  await bar(page, 2).click()
  await expect(chord(page, 'E7')).toBeVisible()
})

/** Holds back the answer to an upload, so there is time to do something meanwhile. */
async function slowUpload(page: Page) {
  await page.route('**/api/songs', async route => {
    if (route.request().method() === 'POST') await new Promise(resolve => setTimeout(resolve, 1500))
    await route.continue()
  })
}

test('the first save does not interrupt playing', async ({ page, app }) => {
  await openJam(page, app)
  await toolbar(page).getByRole('button', { name: 'Faster' }).click()
  await toolbar(page).getByRole('button', { name: 'Metronome' }).click()
  await toolbar(page).getByRole('button', { name: 'Play' }).click()
  await expect(toolbar(page).getByRole('button', { name: 'Pause' })).toBeVisible()
  await save(page).click()
  await expect(page).toHaveURL(/\/jam\/songs\/\d+$/)
  await expect(save(page)).toBeDisabled()
  await expect(toolbar(page).getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect(toolbar(page).getByText('84 bpm')).toBeVisible()
  await expect(toolbar(page).getByRole('button', { name: 'Metronome' })).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(chord(page, 'A7')).toBeVisible()
})

test('edits made during the first save are kept', async ({ page, app }) => {
  await openJam(page, app)
  await slowUpload(page)
  await save(page).click()
  await toggle(page, 'Edit jam').click()
  await page.getByLabel('Bar 2', { exact: true }).fill('E7')
  await expect(page).toHaveURL(/\/jam\/songs\/\d+$/)
  await expect(page.getByLabel('Bar 2', { exact: true })).toHaveValue('E7')
  await save(page).click()
  await expect.poll(() => readFileSync(jamFile(app), 'utf8')).toContain('["A7"],["E7"]')
  expect(readdirSync(join(app.library, 'Jams'))).toEqual(['Slow blues in A.atex'])
})

test('leaving during the first save does not lead back', async ({ page, app }) => {
  await openJam(page, app)
  await slowUpload(page)
  const uploaded = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/songs'))
  await save(page).click()
  await page.getByRole('link', { name: 'Back to the jams' }).click()
  await uploaded
  await expect(page.getByRole('region', { name: 'Saved' })).toBeVisible()
  await expect(page).toHaveURL(`${app.url}/jam`)
})

test('saving twice keeps one file', async ({ page, app }) => {
  await saveJam(page, app)
  await expect(save(page)).toBeDisabled()
  for (const name of ['Bm7', 'G7']) {
    await toggle(page, 'Edit jam').click()
    await page.getByLabel('Bar 3', { exact: true }).fill(name)
    await save(page).click()
    await expect(bar(page, 3)).toHaveText(name)
    await expect.poll(() => readFileSync(jamFile(app), 'utf8')).toContain(`["${name}"]`)
  }
  expect(readdirSync(join(app.library, 'Jams'))).toEqual(['Slow blues in A.atex'])
})

test('asks before replacing hand-edited notes', async ({ page, app }) => {
  await saveJam(page, app)
  const edited = readFileSync(jamFile(app), 'utf8').replace('\\tempo 80', '\\tempo 81')
  writeFileSync(jamFile(app), edited)
  await app.call('POST', '/api/library/rescan')
  await page.reload()
  await toggle(page, 'Edit jam').click()
  await page.getByLabel('Bar 3', { exact: true }).fill('Bm7')
  await save(page).click()
  const dialog = page.getByRole('dialog', { name: 'Replace the notes?' })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(readFileSync(jamFile(app), 'utf8')).toBe(edited)
  await save(page).click()
  await dialog.getByRole('button', { name: 'Replace notes' }).click()
  await expect(bar(page, 3)).toHaveText('Bm7')
  await expect.poll(() => readFileSync(jamFile(app), 'utf8')).toContain('["Bm7"]')
})

test('a new scale keeps hand-edited notes', async ({ page, app }) => {
  await saveJam(page, app)
  writeFileSync(jamFile(app), readFileSync(jamFile(app), 'utf8').replace('\\tempo 80', '\\tempo 81'))
  await app.call('POST', '/api/library/rescan')
  await page.reload()
  await openView(page)
  await page.locator('select[aria-label=Scale]').selectOption('A blues')
  await save(page).click()
  await expect.poll(() => readFileSync(jamFile(app), 'utf8')).toContain('"scale":"blues"')
  expect(readFileSync(jamFile(app), 'utf8')).toContain('\\tempo 81')
})

test('a file that changed on disk is not overwritten, and nothing typed is lost', async ({ page, app }) => {
  await saveJam(page, app)
  const theirs = readFileSync(jamFile(app), 'utf8').replace('\\tempo 80', '\\tempo 81')
  writeFileSync(jamFile(app), theirs)
  await toggle(page, 'Edit jam').click()
  await page.getByLabel('Bar 3', { exact: true }).fill('Bm7')
  await save(page).click()
  const dialog = page.getByRole('dialog', { name: 'This jam changed on disk' })
  await dialog.getByRole('button', { name: 'Save as new jam' }).click()
  await expect.poll(() => readdirSync(join(app.library, 'Jams')).sort()).toEqual(['Slow blues in A (2).atex', 'Slow blues in A.atex'])
  expect(readFileSync(jamFile(app), 'utf8')).toBe(theirs)
  await expect(bar(page, 3)).toHaveText('Bm7')
})

for (const opened of ['just saved', 'opened from its file']) {
  test(`the version on disk can be loaded instead, for a jam ${opened}`, async ({ page, app }) => {
    await saveJam(page, app)
    if (opened !== 'just saved') {
      await page.reload()
      await expect(bar(page, 2)).toHaveText('E7')
    }
    writeFileSync(jamFile(app), readFileSync(jamFile(app), 'utf8').replace('["E7"]', '["F7"]'))
    await toggle(page, 'Edit jam').click()
    await page.getByLabel('Bar 3', { exact: true }).fill('Bm7')
    await save(page).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Load the version on disk' }).click()
    await expect(bar(page, 2)).toHaveText('F7')
    await expect(bar(page, 3)).toHaveText('A7')
    await expect(save(page)).toBeDisabled()
  })
}

test('asks before leaving unsaved changes', async ({ page, app }) => {
  await openJam(page, app)
  await toggle(page, 'Edit jam').click()
  await page.getByLabel('Bar 1', { exact: true }).fill('E7')
  await page.getByRole('link', { name: 'Back to the jams' }).click()
  const dialog = page.getByRole('dialog', { name: 'Leave without saving?' })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByLabel('Bar 1', { exact: true })).toHaveValue('E7')
  await toggle(page, 'Jam').click()
  await page.getByRole('link', { name: 'Back to the jams' }).click()
  await dialog.getByRole('button', { name: 'Discard changes' }).click()
  await expect(page).toHaveURL(`${app.url}/jam`)
})

test('opens from the song player', async ({ page, app }) => {
  await saveJam(page, app)
  await app.add('ode.atex', odeToJoy)
  const all = await app.call<{ id: number; title: string }[]>('GET', '/api/songs')
  const idOf = (title: string) => all.find(song => song.title === title)!.id
  await page.goto(`${app.url}/songs/${idOf('Ode to Joy')}`)
  await expect(page.getByRole('heading', { name: 'Ode to Joy' })).toBeVisible()
  await expect(toolbar(page).getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })
  await expect(page.getByRole('link', { name: 'Open in Jam' })).toHaveCount(0)
  await page.goto(`${app.url}/songs/${idOf('Slow blues in A')}`)
  await page.getByRole('link', { name: 'Open in Jam' }).click()
  await expect(chord(page, 'A7')).toBeVisible()
})

test('a broken chart can still be played as a song', async ({ page, app }) => {
  await app.add('Jams/Broken.atex', `// tabrega-jam: {\n${odeToJoy}`)
  const [{ id }] = await app.call('GET', '/api/songs')
  await page.goto(`${app.url}/jam/songs/${id}`)
  await expect(page.getByText("This jam's chart could not be read.")).toBeVisible()
  await page.getByRole('link', { name: 'Play as a song' }).click()
  await expect(page).toHaveURL(`${app.url}/songs/${id}`)
})

test.describe('sound', () => {
  test.use({ bypassCSP: true })

  test('clicks stay in time across the loop, even when the page is busy', async ({ page, app, isPhone }) => {
    test.skip(isPhone, 'same audio path as desktop')
    test.setTimeout(60_000)
    const finish = await recordAudio(page)
    await openJam(page, app)
    await toolbar(page).getByRole('button', { name: 'Metronome' }).click()
    await toolbar(page).getByRole('button', { name: 'Mix' }).click()
    for (const part of ['Drums', 'Bass', 'Chords']) await page.getByRole('button', { name: `Mute ${part}` }).click()
    await page.getByLabel('Count in before playing').uncheck()
    await page.locator('body').press('Escape')
    await bar(page, 11).click()
    await keepBusy(page)
    await toolbar(page).getByRole('button', { name: 'Play' }).click()
    await page.waitForTimeout(12_000)
    const { samples, sampleRate } = await finish()
    const intervals = intervalsMs(findClicks(samples, sampleRate), sampleRate)
    expect(intervals.length).toBeGreaterThan(12)
    expect(Math.max(...intervals.map(interval => Math.abs(interval - 750)))).toBeLessThan(3)
  })
})
