import { importer, Settings } from '@coderline/alphatab'
import type { Download, Page } from '@playwright/test'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, odeToJoy, odeToJoyXml, songs, test, tex } from './helpers.ts'

const ready = (page: Page) => expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 10_000 })
const options = (page: Page, title: string) => page.getByRole('button', { name: `Options for ${title}` }).click()

async function download(page: Page, item: string): Promise<{ name: string; bytes: Buffer }> {
  const [file] = await Promise.all<[Promise<Download>, Promise<void>]>([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: item, exact: true }).click(),
  ])
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) }
}

test('downloads a song file byte for byte, and as Guitar Pro', async ({ page, app }) => {
  // A byte order mark and Windows line ends must survive.
  const stored = `\uFEFF${odeToJoy.replaceAll('\n', '\r\n')}`
  await app.add('a.atex', stored)
  await page.goto(app.url)
  await options(page, 'Ode to Joy')
  const own = await download(page, 'Download')
  expect(own.name).toBe('Ludwig van Beethoven - Ode to Joy.atex')
  expect(own.bytes.equals(Buffer.from(stored))).toBe(true)

  await options(page, 'Ode to Joy')
  const gp = await download(page, 'Download as Guitar Pro')
  expect(gp.name).toBe('Ludwig van Beethoven - Ode to Joy.gp')
  const score = importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(gp.bytes), new Settings())
  expect([score.title, score.masterBars.length]).toEqual(['Ode to Joy', 16])
  expect(readFileSync(join(app.library, 'a.atex'), 'utf8')).toBe(stored)
})

test('downloads MusicXML from the player', async ({ page, app }) => {
  await app.add('a.musicxml', odeToJoyXml)
  await page.goto(app.url)
  await songs(page).getByRole('link').first().click()
  await ready(page)
  await page.getByRole('button', { name: /^Options for/ }).click()
  const own = await download(page, 'Download')
  expect(own.name).toMatch(/\.musicxml$/)
  expect(own.bytes.toString()).toBe(odeToJoyXml)
})

test('says when a song cannot be converted', async ({ page, app }) => {
  await app.add('a.atex', '\\title "Broken"\n. nonsense |')
  await page.goto(app.url)
  await songs(page).getByRole('button', { name: /^Options for/ }).click()
  await page.getByRole('menuitem', { name: 'Download as Guitar Pro' }).click()
  await expect(page.locator('.toasts')).toContainText('could not be saved as Guitar Pro.')
})

test('downloads a linked song', async ({ page, app, site }) => {
  const url = site.setCollection('Friends', [{ path: 'far.atex', title: 'Far Away' }])
  await app.call('POST', '/api/sources', { url })
  await page.goto(app.url)
  await options(page, 'Far Away')
  const own = await download(page, 'Download')
  expect(own.bytes.toString()).toBe(tex('Far Away'))
})

test('does not offer files of songs that are unavailable', async ({ page, app }) => {
  await app.add('a.atex', tex('Gone'))
  // Without this, a song whose file goes is forgotten.
  const [{ id }] = await app.call('GET', '/api/songs')
  await app.call('PUT', `/api/songs/${id}/favorite`, { favorite: true })
  rmSync(join(app.library, 'a.atex'))
  await app.call('POST', '/api/library/rescan')
  await page.goto(app.url)
  await options(page, 'Gone')
  await expect(page.getByRole('menuitem', { name: 'Add to setlist' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /Download/ })).toHaveCount(0)
})

/** Keeps the dialog shut, and notes what was on the page when it would have opened. */
const watchPrinting = (page: Page) =>
  page.addInitScript(() => {
    window.print = () => {
      document.body.dataset.printed = String(Number(document.body.dataset.printed ?? 0) + 1)
      document.body.dataset.printTitle = document.title
    }
  })

async function print(page: Page) {
  await page.getByRole('button', { name: /^Options for/ }).click()
  await page.getByRole('menuitem', { name: 'Print' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', /\d/, { timeout: 10_000 })
}

const twoTracks = `\\title "Duet"
\\artist "Traditional"
\\copyright "<img src=x onerror=alert(1)>"
.
\\track "First"
${'0.1.4 1.1.4 3.1.4 0.2.4 |'.repeat(120)}
\\track "Second"
\\lyrics "secondtrackword"
${'0.6.4 1.6.4 3.6.4 0.5.4 |'.repeat(120)}
`

test('prints what is shown, black on white, and leaves the player as it was', async ({ page, app }, info) => {
  await watchPrinting(page)
  await page.emulateMedia({ colorScheme: 'dark' })
  await app.add('a.atex', twoTracks)
  await page.goto(app.url)
  await songs(page).getByRole('link').first().click()
  await ready(page)
  const title = await page.title()
  const score = page.locator('.score')
  const sheet = page.locator('.print-sheet')
  const inks = () => sheet.locator('svg [fill], svg[fill]').evaluateAll(all => [...new Set(all.map(element => element.getAttribute('fill')))])
  const height = () => score.evaluate(element => element.getBoundingClientRect().height)
  await expect.poll(height).toBeGreaterThan(1000)
  const before = await height()

  await print(page)
  await expect(page.locator('body')).toHaveAttribute('data-print-title', 'Duet - Traditional')
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' })
  await expect(sheet).toBeVisible()
  await expect(page.locator('#root')).toBeHidden()
  // alphaTab draws its mark as curves in the path of the staff lines it sits on.
  expect(await sheet.locator('path').evaluateAll(all => all.some(path => / ?C/.test(path.getAttribute('d') ?? '')))).toBe(true)
  await expect(sheet.getByText('secondtrackword')).toHaveCount(0)
  await expect(sheet.locator('img')).toHaveCount(0)
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  for (const fill of await inks()) expect(fill).toMatch(/^#(0{6}|4{6}|7{6})$/i)
  // Each system is one block, so that a page break cannot cut it.
  const blocks = sheet.locator('.at-surface > div')
  expect(await blocks.count()).toBeGreaterThan(5)
  for (const block of await blocks.all()) await expect(block).toHaveCSS('break-inside', 'avoid')
  const pdf = await page.pdf({ preferCSSPageSize: true })
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)!.length).toBeGreaterThan(1)
  await info.attach('print.pdf', { body: pdf, contentType: 'application/pdf' })

  await page.emulateMedia({ media: 'screen', colorScheme: 'dark' })
  await expect.poll(height).toBe(before)
  // The first press after the dialog clears the copy away.
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect(sheet).toHaveCount(0)
  await expect(page).toHaveTitle(title)
  // A second print replaces the first copy rather than adding one.
  await page.getByRole('button', { name: 'Pause' }).click()
  await print(page)
  await expect(sheet).toHaveCount(1)
  await page.getByRole('link', { name: 'Back to library' }).click()
  await expect(sheet).toHaveCount(0)
})

test('printing is offered only in the player', async ({ page, app }) => {
  await app.add('a.atex', tex('Ode to Joy'))
  await page.goto(app.url)
  await options(page, 'Ode to Joy')
  await expect(page.getByRole('menuitem', { name: 'Download', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Print' })).toHaveCount(0)
})
