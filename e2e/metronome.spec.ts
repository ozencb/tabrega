import { findClicks, intervalsMs } from '../web/test/clicks.ts'
import { expect, test } from './helpers.ts'
import { keepBusy, recordAudio } from './recorder.ts'

test.use({ bypassCSP: true })

const muted = { mute: true, solo: false, volume: 100 }

test('clicks stay in time across loops, even when the page is busy', async ({ page, app, isPhone }) => {
  test.skip(isPhone, 'same audio path as desktop')
  test.setTimeout(45_000)
  await app.add('a.atex', `\\title "A"\n\\tempo 120\n${'0.1.4 0.1.4 0.1.4 0.1.4 | '.repeat(16)}`)
  const [{ id }] = await app.call('GET', '/api/songs')
  await app.call('PUT', `/api/songs/${id}/player-state`, {
    speed: 100, loop: { startBar: 2, endBar: 3 }, tracks: [muted], shownTracks: [0], staff: 'both', click: true, countIn: false,
  })
  const finish = await recordAudio(page)
  await page.goto(`${app.url}/songs/${id}`)
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })
  await keepBusy(page)
  await page.getByRole('button', { name: 'Play' }).click()
  await page.waitForTimeout(12_000)
  const { samples, sampleRate } = await finish()
  const intervals = intervalsMs(findClicks(samples, sampleRate), sampleRate)
  expect(intervals.length).toBeGreaterThan(20)
  expect(Math.max(...intervals.map(interval => Math.abs(interval - 500)))).toBeLessThan(3)
})
