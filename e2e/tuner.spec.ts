import type { Page } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, openSidebar, test } from './helpers.ts'

const RATE = 48000

/** What the microphone hears: an A string 12 cents flat, in whole cycles so that it repeats without a click. */
function recording(): string {
  const hz = 110 * 2 ** (-12 / 1200)
  const samples = Math.round((437 * RATE) / hz)
  const wav = Buffer.alloc(44 + samples * 2)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + samples * 2, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(RATE, 24)
  wav.writeUInt32LE(RATE * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(samples * 2, 40)
  for (let at = 0; at < samples; at++) {
    const angle = (2 * Math.PI * 437 * at) / samples
    wav.writeInt16LE(Math.round(6000 * (0.5 * Math.sin(angle) + Math.sin(2 * angle) + 0.8 * Math.sin(3 * angle))), 44 + at * 2)
  }
  const file = join(mkdtempSync(join(tmpdir(), 'tabrega-mic-')), 'a-string.wav')
  writeFileSync(file, wav)
  return file
}

test.use({
  launchOptions: {
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${recording()}`,
    ],
  },
})

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    const streams: MediaStream[] = []
    Object.assign(window, { streams })
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await real(constraints)
      streams.push(stream)
      return stream
    }
  }),
)

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const status = (page: Page) => page.locator('.tuner').getByRole('status')
const strings = (page: Page) => page.getByRole('group', { name: 'Strings' }).getByRole('button')
/** The state of every microphone track opened so far. */
const tracks = (page: Page) =>
  page.evaluate(() => (window as unknown as { streams: MediaStream[] }).streams.flatMap(stream => stream.getTracks().map(track => track.readyState)))

test('tunes a string, and lets go of the microphone on leaving', async ({ page, app, isPhone }) => {
  await page.goto(app.url)
  await openSidebar(page, isPhone)
  await page.getByRole('link', { name: 'Tools' }).click()
  await page.getByRole('link', { name: 'Tuner' }).click()
  await button(page, 'Use microphone').click()
  await expect(status(page)).toHaveText('A2 Too low')
  await expect(page.locator('.tuner .cents')).toHaveText(/^−1[0-4] cents$/)
  expect(await tracks(page)).toEqual(['live'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  await page.getByRole('link', { name: 'Back to tools' }).click()
  await expect.poll(() => tracks(page)).toEqual(['ended'])
})

test('listens for one string when it is chosen', async ({ page, app }) => {
  await page.goto(`${app.url}/tools/tuner`)
  await button(page, 'Use microphone').click()
  await button(page, 'E2').click()
  await expect(button(page, 'E2')).toHaveAttribute('aria-pressed', 'true')
  await expect(status(page)).toHaveText('E2 Too high')
  await button(page, 'E2').click()
  await expect(button(page, 'E2')).toHaveAttribute('aria-pressed', 'false')
  await expect(status(page)).toHaveText('A2 Too low')
})

test('remembers the tuning', async ({ page, app }) => {
  await page.goto(`${app.url}/tools/tuner`)
  await expect(strings(page)).toHaveText(['E2', 'A2', 'D3', 'G3', 'B3', 'E4'])
  await page.getByLabel('Tuning').selectOption('Drop D')
  await page.reload()
  await expect(page.getByLabel('Tuning')).toHaveValue('Drop D')
  await expect(strings(page)).toHaveText(['D2', 'A2', 'D3', 'G3', 'B3', 'E4'])
})

const NO_MIC = {
  NotAllowedError: "The microphone is blocked. Allow it for this site in your browser's settings, then try again.",
  NotFoundError: 'No microphone could be opened. Check that one is connected and not in use.',
  insecure: 'Browsers allow the microphone only over HTTPS. You can still tune by ear with the reference tone.',
}
for (const [reason, text] of Object.entries(NO_MIC)) {
  test(`says why there is no microphone: ${reason}`, async ({ page, app }) => {
    await page.addInitScript(name => {
      if (name === 'insecure') Object.defineProperty(navigator, 'mediaDevices', { value: undefined })
      else navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', name))
    }, reason)
    await page.goto(`${app.url}/tools/tuner`)
    await button(page, 'Use microphone').click()
    await expect(page.getByText(text)).toBeVisible()
    await button(page, 'Play reference tone').click()
    await expect(button(page, 'Stop tone')).toBeVisible()
    await expect(button(page, 'Play reference tone')).toBeVisible()
  })
}

test('a microphone allowed after leaving is let go at once', async ({ page, app }) => {
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async constraints => {
      await new Promise<void>(resolve => Object.assign(window, { allow: resolve }))
      return real(constraints)
    }
  })
  await page.goto(`${app.url}/tools/tuner`)
  await button(page, 'Use microphone').click()
  await page.getByRole('link', { name: 'Back to tools' }).click()
  await expect(page.getByRole('heading', { name: 'Tools' })).toBeVisible()
  await page.evaluate(() => (window as unknown as { allow(): void }).allow())
  await expect.poll(() => tracks(page)).toEqual(['ended'])
})

test('says when the microphone is unplugged', async ({ page, app }) => {
  await page.goto(`${app.url}/tools/tuner`)
  await button(page, 'Use microphone').click()
  await expect(status(page)).toHaveText('A2 Too low')
  await page.evaluate(() => (window as unknown as { streams: MediaStream[] }).streams[0]!.getTracks()[0]!.dispatchEvent(new Event('ended')))
  await expect(page.getByText('The microphone was disconnected.')).toBeVisible()
  await expect(button(page, 'Use microphone')).toBeVisible()
})

test('lets go of the microphone when the page is hidden', async ({ page, app }) => {
  await page.goto(`${app.url}/tools/tuner`)
  await button(page, 'Use microphone').click()
  await expect(button(page, 'Stop microphone')).toBeVisible()
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => tracks(page)).toEqual(['ended'])
  await expect(button(page, 'Use microphone')).toBeVisible()
})
