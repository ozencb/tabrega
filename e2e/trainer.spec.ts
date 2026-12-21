import { findClicks, intervalsMs } from '../web/test/clicks.ts'
import { expect, test, tex } from './helpers.ts'
import { recordAudio } from './recorder.ts'

const track = { mute: false, solo: false, volume: 100 }
const state = { speed: 75, loop: { startBar: 1, endBar: 1 }, tracks: [track, { ...track, mute: true }], shownTracks: [0], staff: 'both', click: false, countIn: false }

async function open(page: import('@playwright/test').Page, app: import('./helpers.ts').TestApp, content = tex('A'), overrides = {}) {
  await app.add('a.atex', content)
  const [{ id }] = await app.call('GET', '/api/songs')
  await app.call('PUT', `/api/songs/${id}/player-state`, { ...state, ...overrides })
  await page.goto(`${app.url}/songs/${id}`)
  const bar = page.getByRole('toolbar', { name: 'Playback' })
  await expect(bar.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })
  await bar.getByRole('button', { name: 'Trainer' }).click()
  return { bar, panel: page.getByRole('region', { name: 'Speed trainer' }) }
}

test('starts at the first speed and restores the old one when stopped', async ({ page, app }) => {
  const { bar, panel } = await open(page, app)
  await panel.getByRole('button', { name: 'Start trainer' }).click()
  await expect(bar.getByRole('button', { name: 'Speed 60%' })).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect(panel).toContainText('Now 60%. 2 passes until 65%.')
  await panel.getByRole('button', { name: 'Stop trainer' }).click()
  await expect(bar.getByRole('button', { name: 'Speed 75%' })).toBeVisible()
})

test('moving the speed slider stops the trainer and keeps the new speed', async ({ page, app }) => {
  const { bar, panel } = await open(page, app)
  await panel.getByRole('button', { name: 'Start trainer' }).click()
  await bar.getByRole('button', { name: /^Speed/ }).click()
  await page.getByRole('slider', { name: 'Speed' }).fill('90')
  await expect(bar.getByRole('button', { name: 'Speed 90%' })).toBeVisible()
  await bar.getByRole('button', { name: 'Trainer' }).click()
  await expect(panel.getByRole('button', { name: 'Start trainer' })).toBeVisible()
})

test('settings that cannot work are explained', async ({ page, app }) => {
  const { panel } = await open(page, app)
  await panel.getByRole('spinbutton', { name: 'Finish at (%)' }).fill('40')
  await expect(panel).toContainText('Finish must be')
  await expect(panel.getByRole('button', { name: 'Start trainer' })).toBeDisabled()
})

test.describe('sound', () => {
  test.use({ bypassCSP: true })
  test.skip(({ isPhone }) => isPhone, 'same audio path as desktop')

  test('speed changes land on the first beat, with clicks only', async ({ page, app }) => {
    const finish = await recordAudio(page)
    const notes = `\\title "A"\n\\tempo 120\n${'0.1.8 3.1.8 0.1.8 3.1.8 0.1.8 3.1.8 0.1.8 3.1.8 | '.repeat(4)}`
    const { bar, panel } = await open(page, app, notes, { tracks: [track] })
    await panel.getByRole('spinbutton', { name: 'Start at (%)' }).fill('100')
    await panel.getByRole('spinbutton', { name: 'Finish at (%)' }).fill('120')
    await panel.getByRole('spinbutton', { name: 'Speed up by (%)' }).fill('20')
    await panel.getByRole('spinbutton', { name: 'Passes at each speed' }).fill('1')
    await panel.getByRole('checkbox', { name: 'Click only, mute the tracks' }).check()
    await panel.getByRole('button', { name: 'Start trainer' }).click()
    await expect(bar.getByRole('button', { name: 'Speed 120%' })).toBeVisible()
    await page.waitForTimeout(3000)
    const { samples, sampleRate } = await finish()
    const intervals = intervalsMs(findClicks(samples, sampleRate), sampleRate)
    const expected = [500, 500, 500, 500, ...Array(5).fill(500 / 1.2)]
    expect(intervals.length).toBeGreaterThanOrEqual(expected.length)
    expected.forEach((beat, index) => expect(Math.abs(intervals[index]! - beat), `interval ${index}`).toBeLessThan(3))
  })
})
