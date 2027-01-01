import { findClicks } from '../web/test/clicks.ts'
import { expect, test } from './helpers.ts'
import { recordAudio } from './recorder.ts'

test.use({ bypassCSP: true })
test.skip(({ isPhone }) => isPhone, 'same drawing code as desktop')

const cases = [
  { name: 'straight through', speed: 100, loop: null, frets: [1, 2, 3, 4, 5, 6, 7, 8] },
  { name: 'looped and slowed down', speed: 80, loop: { startBar: 1, endBar: 1 }, frets: [5, 6, 7, 8, 5, 6, 7, 8] },
]

for (const { name, speed, loop, frets } of cases) {
  test(`the highlight rests on the note being heard: ${name}`, async ({ page, app }) => {
    // Every note has its own fret number, so each can be found on the page.
    await app.add('a.atex', '\\title "A"\n\\tempo 120\n1.1.4 2.1.4 3.1.4 4.1.4 | 5.1.4 6.1.4 7.1.4 8.1.4 | 9.1.4 10.1.4 11.1.4 12.1.4 |')
    const [{ id }] = await app.call('GET', '/api/songs')
    const tracks = [{ mute: true, solo: false, volume: 100 }]
    await app.call('PUT', `/api/songs/${id}/player-state`, { speed, loop, tracks, shownTracks: [0], staff: 'tab', click: true, countIn: false })
    const finish = await recordAudio(page)
    await page.goto(`${app.url}/songs/${id}`)
    await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })
    await page.evaluate(() => {
      const { recording } = window as unknown as { recording: { now(): number } }
      const log: [number, number][] = []
      Object.assign(window, { log })
      const watch = () => {
        const box = document.querySelector('.note-band')?.getBoundingClientRect()
        if (box) log.push([recording.now(), box.x + box.width / 2])
        requestAnimationFrame(watch)
      }
      watch()
    })
    await page.getByRole('button', { name: 'Play' }).click()
    const beat = 60 / (120 * (speed / 100))
    await page.waitForTimeout((frets.length + 1.5) * beat * 1000)

    // The highlight waits for the speakers, which are this far behind what is recorded.
    const latency = await page.evaluate(() => (window as unknown as { recording: { latency(): number } }).recording.latency())
    const { samples, sampleRate, startFrame } = await finish()
    const { log, notes } = await page.evaluate(() => ({
      log: (window as unknown as { log: [number, number][] }).log,
      notes: Object.fromEntries(
        [...document.querySelectorAll('.score svg text')].reverse().map(text => {
          const box = text.getBoundingClientRect()
          return [text.textContent, box.x + box.width / 2]
        }),
      ),
    }))
    const clicks = findClicks(samples, sampleRate).map(click => (click + startFrame) / sampleRate)
    frets.forEach((fret, index) => {
      const heard = clicks[index]!
      const during = log.filter(([time]) => time > heard + latency + 0.06 && time < heard + beat - 0.03)
      expect(during.length, `samples for beat ${index}`).toBeGreaterThan(5)
      const farthest = Math.max(...during.map(([, x]) => Math.abs(x - notes[fret]!)))
      expect(farthest, `distance from fret ${fret}, beat ${index}`).toBeLessThan(4)
    })
  })
}
