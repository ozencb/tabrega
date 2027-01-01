import type { Page } from '@playwright/test'
import { expect, test, type TestApp } from './helpers.ts'

const toggle = (page: Page) => page.getByRole('button', { name: 'Neck', exact: true })
const neck = (page: Page) => page.locator('.player-neck')
/** The places marked, as string.fret, counting strings from the highest. */
const marked = (page: Page) =>
  neck(page)
    .locator('[data-string]')
    .evaluateAll(marks => marks.map(mark => `${mark.getAttribute('data-string')}.${mark.getAttribute('data-fret')}`).sort())

async function open(page: Page, app: TestApp, text: string, state: object = {}) {
  await app.add('a.atex', `\\title "A"\n\\tempo 120\n${text}`)
  const [{ id }] = await app.call('GET', '/api/songs')
  const defaults = { speed: 100, loop: null, tracks: [], shownTracks: [0], staff: 'both', click: false, countIn: false }
  await app.call('PUT', `/api/songs/${id}/player-state`, { ...defaults, ...state })
  await page.goto(`${app.url}/songs/${id}`)
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })
}

test('shows the notes at the cursor on the neck of the track', async ({ page, app }) => {
  await open(page, app, '\\tuning E4 B3 G3 D3 C2\n3.5.4 r.4 2.1.2 | (5.2 7.3).2 -.2.2 | 22.1.1 |')
  await expect(neck(page)).toHaveCount(0)
  await toggle(page).click()
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => marked(page)).toEqual(['5.3'])
  await expect(neck(page).locator('[data-string] text')).toHaveText('D♯')
  await expect(neck(page).locator('.string')).toHaveCount(5)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => marked(page)).toEqual(['2.5', '3.7'])
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => marked(page)).toEqual(['1.22'])
  await expect(neck(page).locator('[data-fret="22"]')).toBeInViewport({ ratio: 1 })

  // The score keeps useful room, with the neck between it and the controls.
  const sheet = (await page.locator('.score-sheet').boundingBox())!
  expect(sheet.height).toBeGreaterThan(280)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  for (const button of await page.getByRole('toolbar', { name: 'Playback' }).locator('.controls button:visible').all()) {
    await expect(button).toBeInViewport({ ratio: 1 })
  }

  await page.reload()
  await expect.poll(() => marked(page)).not.toEqual([])
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })
  await page.keyboard.press('n')
  await expect(neck(page)).toHaveCount(0)
})

test('a click on the score shows that beat, and a capo is drawn', async ({ page, app }) => {
  await open(page, app, '\\capo 2\n3.1.4 0.2.4 r.2 |', { staff: 'tab' })
  await toggle(page).click()
  await expect.poll(() => marked(page)).toEqual(['1.5'])
  await expect(neck(page).locator('.capo')).toHaveCount(1)
  const second = (await page.locator('.score svg text').getByText('0', { exact: true }).boundingBox())!
  await page.mouse.click(second.x + second.width / 2, second.y + second.height / 2)
  await expect.poll(() => marked(page)).toEqual(['2.2'])
})

test('says why there is no neck', async ({ page, app }) => {
  await open(page, app, '\\track "Piano"\n\\staff {score}\n\\tuning piano\n\\instrument piano\nc4.1 |')
  await toggle(page).click()
  await expect(neck(page)).toHaveText('No neck: none of the shown tracks has strings.')
})

test('the neck agrees with the highlight while playing', async ({ page, app }) => {
  // Every note has its own fret number, so each can be found on the page.
  await open(page, app, '1.1.4 2.1.4 3.1.4 4.1.4 | 5.1.4 6.1.4 7.1.4 8.1.4 |', { staff: 'tab' })
  await toggle(page).click()
  await expect.poll(() => marked(page)).toEqual(['1.1'])
  await page.evaluate(() => {
    const seen = new Set<string>()
    const wrong: string[] = []
    Object.assign(window, { seen, wrong })
    const watch = () => {
      const band = document.querySelector('.note-band')!.getBoundingClientRect()
      const note = [...document.querySelectorAll('.score svg text')].find(text => {
        const box = text.getBoundingClientRect()
        return /^\d$/.test(text.textContent!) && Math.abs(box.x + box.width / 2 - band.x - band.width / 2) < 4 && box.bottom > band.top && box.top < band.bottom
      })?.textContent
      const fret = document.querySelector('.player-neck [data-fret]')?.getAttribute('data-fret')
      if (note && fret) seen.add(fret)
      if (note && note !== fret) wrong.push(`${note} on the score, ${fret} on the neck`)
      requestAnimationFrame(watch)
    }
    watch()
  })
  await page.getByRole('button', { name: 'Play' }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { seen: Set<string> }).seen.size), { timeout: 10_000 }).toBe(8)
  expect(await page.evaluate(() => (window as unknown as { wrong: string[] }).wrong)).toEqual([])
})

test('keeps a tied note, and shows every voice', async ({ page, app }) => {
  await open(page, app, '\\voice\n3.3.2 -.3.2 |\n\\voice\n5.6.4 7.6.4 9.6.4 10.6.4 |', { staff: 'tab' })
  await toggle(page).click()
  await expect.poll(() => marked(page)).toEqual(['3.3', '6.5'])
  const later = (await page.locator('.score svg text').getByText('9', { exact: true }).boundingBox())!
  await page.mouse.click(later.x + later.width / 2, later.y + later.height / 2)
  await expect.poll(() => marked(page)).toEqual(['3.3', '6.9'])
})

test('shows the whole bar faintly when that is turned on', async ({ page, app }) => {
  await open(page, app, '3.1.4 0.2.4 5.3.2 | 7.4.1 |')
  await toggle(page).click()
  await expect.poll(() => marked(page)).toEqual(['1.3'])
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('checkbox', { name: 'Show the whole bar' }).check()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect.poll(() => marked(page)).toEqual(['1.3', '2.0', '3.5'])
  await expect(neck(page).locator('[data-kind="heard"]')).toHaveAttribute('data-string', '1')
  await expect(neck(page).locator('[data-kind="bar"]')).toHaveCount(2)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => marked(page)).toEqual(['4.7'])
  await page.reload()
  await expect.poll(() => marked(page)).toEqual(['1.3', '2.0', '3.5'])
})
