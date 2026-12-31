import type { Page } from '@playwright/test'
import { findClicks, intervalsMs } from '../web/test/clicks.ts'
import { expect, openSidebar, test, type TestApp } from './helpers.ts'
import { keepBusy, recordAudio } from './recorder.ts'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const beats = (page: Page) => page.getByRole('group', { name: 'Beats' }).getByRole('button')
const lit = (page: Page) => page.locator('.beats [aria-current=true]')
const tempo = (page: Page) => page.getByRole('slider', { name: 'Tempo' })

async function open(page: Page, app: TestApp) {
  await page.goto(`${app.url}/tools/metronome`)
  await expect(button(page, 'Start')).toBeEnabled({ timeout: 10_000 })
}

test('opens from the tools, and shows the beat while it plays', async ({ page, app, isPhone }) => {
  await page.goto(app.url)
  await openSidebar(page, isPhone)
  await page.getByRole('link', { name: 'Tools' }).click()
  await page.getByRole('link', { name: 'Metronome' }).click()
  await expect(button(page, 'Start')).toBeEnabled({ timeout: 10_000 })
  await expect(lit(page)).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(button(page, 'Stop')).toBeVisible()
  await expect(lit(page)).toHaveAccessibleName('Beat 1, accent')
  await expect(lit(page)).toHaveAccessibleName('Beat 2, normal')
  await page.keyboard.press('Space')
  await expect(button(page, 'Start')).toBeVisible()
  await expect(lit(page)).toHaveCount(0)
})

test('changes the tempo within its limits', async ({ page, app }) => {
  await open(page, app)
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await expect(tempo(page)).toHaveValue('122')
  await button(page, '5 slower').click()
  await expect(tempo(page)).toHaveValue('117')
  await tempo(page).fill('300')
  await button(page, '5 faster').click()
  await expect(tempo(page)).toHaveValue('300')
  await tempo(page).fill('30')
  await button(page, '1 slower').click()
  await expect(tempo(page)).toHaveValue('30')
})

test('Space starts it after the tempo was dragged', async ({ page, app }) => {
  await open(page, app)
  await tempo(page).click()
  await page.keyboard.press('Space')
  await expect(button(page, 'Stop')).toBeVisible()
})

test('a beat can be changed many times while it plays', async ({ page, app }) => {
  await open(page, app)
  const second = beats(page).nth(1)
  await expect(second).toHaveAccessibleName('Beat 2, normal')
  await second.click()
  await expect(second).toHaveAccessibleName('Beat 2, silent')
  await second.click()
  await expect(second).toHaveAccessibleName('Beat 2, accent')
  await button(page, 'Start').click()
  await expect(lit(page)).toHaveCount(1)
  for (let i = 0; i < 4; i++) await second.click()
  await expect(second).toHaveAccessibleName('Beat 2, normal')
  await expect(button(page, 'Stop')).toBeVisible()
  await expect(lit(page)).toHaveAccessibleName(/^Beat 3/)
  await expect(lit(page)).toHaveAccessibleName(/^Beat 1/)
})

test('stopping right after a change keeps it stopped', async ({ page, app }) => {
  await open(page, app)
  await button(page, 'Start').click()
  await expect(lit(page)).toHaveCount(1)
  await beats(page).nth(1).click()
  await button(page, 'Stop').click()
  await page.waitForTimeout(1000)
  await expect(button(page, 'Start')).toBeVisible()
  await expect(lit(page)).toHaveCount(0)
})

test('remembers the meter, division, beats and tempo', async ({ page, app }) => {
  await open(page, app)
  await page.getByLabel('Meter').selectOption('6/8')
  await expect(beats(page)).toHaveCount(6)
  await expect(page.getByLabel('Subdivision').getByRole('option')).toHaveText(['None', 'Sixteenths'])
  await page.getByLabel('Subdivision').selectOption('Sixteenths')
  await beats(page).nth(5).click()
  await page.keyboard.press('+')
  await page.reload()
  await expect(page.getByLabel('Meter')).toHaveValue('6/8')
  await expect(page.getByLabel('Subdivision').locator('option:checked')).toHaveText('Sixteenths')
  await expect(beats(page).nth(5)).toHaveAccessibleName('Beat 6, silent')
  await expect(tempo(page)).toHaveValue('121')
})

test('takes the tempo from taps', async ({ page, app }) => {
  await open(page, app)
  await tempo(page).fill('60')
  for (let i = 0; i < 4; i++) {
    if (i) await page.waitForTimeout(500)
    await button(page, 'Tap').click()
  }
  const value = Number(await tempo(page).inputValue())
  // The clicks themselves take a while here, so the taps come a little slower than planned.
  expect(value).toBeGreaterThan(95)
  expect(value).toBeLessThan(125)
})

test('fits the screen with the most beats', async ({ page, app }) => {
  await open(page, app)
  await page.getByLabel('Meter').selectOption('12/8')
  await expect(beats(page)).toHaveCount(12)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  await expect(button(page, 'Start')).toBeInViewport({ ratio: 1 })
  for (const beat of await beats(page).all()) expect((await beat.boundingBox())!.width).toBeGreaterThanOrEqual(40)
})

test('fits the narrowest phones', async ({ page, app }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await open(page, app)
  await tempo(page).fill('300')
  const buttons = await page.locator('.tempo .button').all()
  expect(buttons).toHaveLength(4)
  for (const step of buttons) await expect(step).toBeInViewport({ ratio: 1 })
  expect(await page.locator('.tempo').evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)).toBeLessThanOrEqual(0)
})

test.describe('sound', () => {
  test.use({ bypassCSP: true })

  test('clicks stay in time, even when the page is busy', async ({ page, app, isPhone }) => {
    test.skip(isPhone, 'same audio path as desktop')
    test.setTimeout(30_000)
    await page.addInitScript(() =>
      localStorage.setItem('tabrega-metronome', JSON.stringify({ bpm: 120, meter: '4/4', division: 'none', beats: Array(4).fill('normal') })),
    )
    const finish = await recordAudio(page)
    await open(page, app)
    await keepBusy(page)
    await button(page, 'Start').click()
    await page.waitForTimeout(8000)
    const { samples, sampleRate } = await finish()
    const intervals = intervalsMs(findClicks(samples, sampleRate), sampleRate)
    expect(intervals.length).toBeGreaterThan(12)
    expect(Math.max(...intervals.map(interval => Math.abs(interval - 500)))).toBeLessThan(3)
  })
})
