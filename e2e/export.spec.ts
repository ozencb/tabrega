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
