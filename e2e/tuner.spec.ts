import type { Page } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type TestApp } from './helpers.ts'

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

test('keeps listening when the tuning changes', async ({ page, app }) => {
  await page.goto(`${app.url}/tools/tuner`)
  await button(page, 'Use microphone').click()
  await button(page, 'E4').click()
  await expect(status(page)).toHaveText('E4 Too low')
  await page.getByLabel('Tuning').selectOption('Bass')
  await expect(strings(page)).toHaveText(['E1', 'A1', 'D2', 'G2'])
  await expect(page.locator('.tuner-strings [aria-pressed=true]')).toHaveCount(0)
  await expect(status(page)).toHaveText('G2 Too high')
  expect(await tracks(page)).toEqual(['live'])
  await button(page, 'Play reference tone').click()
  await page.getByLabel('Tuning').selectOption('Standard')
  await expect(button(page, 'Play reference tone')).toBeVisible({ timeout: 1000 })
  await expect(status(page)).toHaveText('A2 Too low')
  expect(await tracks(page)).toEqual(['live'])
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
    await expect(page.getByRole('alert')).toHaveText(text)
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
  await expect(page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Tools' })).toHaveAttribute('aria-current', 'page')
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

const panel = (page: Page) => page.getByRole('region', { name: 'Tuner' })
const playback = (page: Page) => page.getByRole('toolbar', { name: 'Playback' })

async function openSong(page: Page, app: TestApp, text: string) {
  await app.add('a.atex', `\\title "A"\n\\tempo 120\n${text}`)
  const [{ id }] = await app.call('GET', '/api/songs')
  await page.goto(`${app.url}/songs/${id}`)
  await expect(button(page, 'Play')).toBeEnabled({ timeout: 10_000 })
}

test('tunes to the open song, without its capo', async ({ page, app }) => {
  await openSong(page, app, '\\tuning (E4 B3 G3 D3 A2 D2)\n\\capo 2\n0.6.1 |')
  await page.keyboard.press('u')
  await expect(panel(page).getByText('Drop D', { exact: true })).toBeVisible()
  await expect(strings(page)).toHaveText(['D2', 'A2', 'D3', 'G3', 'B3', 'E4'])
  await expect(panel(page).getByText('Tune before putting the capo on fret 2.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(playback(page)).toBeVisible()
})

test('tunes to a tuning of its own', async ({ page, app }) => {
  await openSong(page, app, '\\tuning (D4 A3 F3 C3 G2 C2)\n0.6.1 |')
  await page.keyboard.press('u')
  await expect(panel(page).getByText('Custom tuning', { exact: true })).toBeVisible()
  await expect(strings(page).first()).toHaveText('C2')
})

test('offers standard tuning for a song without strings', async ({ page, app }) => {
  await openSong(page, app, '\\track "Piano"\n\\staff {score}\n\\tuning piano\n\\instrument piano\nc4.1 |')
  await page.keyboard.press('u')
  await expect(panel(page).getByText('Standard', { exact: true })).toBeVisible()
})

test('opens from the menu, and from the bar where there is room', async ({ page, app, isPhone }) => {
  await openSong(page, app, '0.6.1 |')
  await button(page, 'Options for A').click()
  await page.getByRole('menuitem', { name: 'Tuner' }).click()
  await expect(panel(page)).toBeVisible()
  await page.keyboard.press('Escape')
  const inBar = playback(page).getByRole('button', { name: 'Tuner' })
  if (isPhone) await expect(inBar).toBeHidden()
  else {
    await inBar.click()
    await expect(panel(page)).toBeVisible()
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  for (const control of await playback(page).locator('.controls button:visible').all()) await expect(control).toBeInViewport({ ratio: 1 })
})

test('pauses the song, and gives way when it plays again', async ({ page, app }) => {
  await openSong(page, app, '0.6.1 | '.repeat(20))
  await button(page, 'Play').click()
  await expect(button(page, 'Pause')).toBeVisible()
  await page.keyboard.press('u')
  await expect(button(page, 'Play')).toBeVisible()
  await button(page, 'Use microphone').click()
  await expect(button(page, 'Stop microphone')).toBeVisible()
  await button(page, 'A2').click()
  await page.keyboard.press('Space')
  await expect(button(page, 'Pause')).toBeVisible()
  await expect(panel(page)).toHaveCount(0)
  await expect.poll(() => tracks(page)).toEqual(['ended'])
})

test('follows the track that is shown', async ({ page, app }) => {
  await openSong(page, app, '\\track "Guitar"\n\\tuning (E4 B3 G3 D3 A2 E2)\n0.6.1 |\n\\track "Bass"\n\\tuning (G2 D2 A1 E1)\n0.4.1 |')
  await page.keyboard.press('u')
  await button(page, 'A2').click()
  await expect(button(page, 'A2')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('v')
  await button(page, 'Bass').click()
  await button(page, 'Guitar').click()
  await page.keyboard.press('u')
  await expect(strings(page)).toHaveText(['E1', 'A1', 'D2', 'G2'])
  await expect(page.locator('.tuner-strings [aria-pressed=true]')).toHaveCount(0)
})

test('leaves the other controls their room in a narrow window', async ({ page, app, isPhone }) => {
  test.skip(isPhone)
  await openSong(page, app, '0.6.1 |')
  for (const width of [768, 820, 860]) {
    await page.setViewportSize({ width, height: 800 })
    const squeezed = await playback(page)
      .locator('.controls .button')
      .evaluateAll(buttons => buttons.filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth + 1).map(({ ariaLabel }) => ariaLabel))
    expect(squeezed, `at ${width} px`).toEqual([])
  }
})

test('does not take the end of the reference tone for a string', async ({ page, app }) => {
  // A microphone next to the speaker, which hears the tone for as long as it plays.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext()
      const speaker = new GainNode(context, { gain: 0 })
      const tone = new OscillatorNode(context, { frequency: 440 * 2 ** (-29 / 12) })
      const heard = context.createMediaStreamDestination()
      tone.connect(speaker).connect(heard)
      tone.start()
      addEventListener('click', ({ target }) => {
        const name = (target as HTMLElement).textContent
        if (name === 'Play reference tone') speaker.gain.value = 1
        if (name === 'Stop tone') speaker.gain.value = 0
      }, true)
      return heard.stream
    }
  })
  await page.goto(`${app.url}/tools/tuner`)
  await button(page, 'Use microphone').click()
  await expect(status(page)).toHaveText('Play a string')
  await button(page, 'Play reference tone').click()
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    const element = document.querySelector('.tuner [role=status]')!
    new MutationObserver(() => seen.push(element.textContent!)).observe(element, { childList: true, characterData: true, subtree: true })
  })
  await button(page, 'Stop tone').click()
  await page.waitForTimeout(800)
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(['Play a string'])
})

test('Space plays the song after the tuner was opened from the menu', async ({ page, app }) => {
  await openSong(page, app, '0.6.1 | '.repeat(20))
  await button(page, 'Options for A').click()
  await page.getByRole('menuitem', { name: 'Tuner' }).click()
  await button(page, 'A2').click()
  await page.keyboard.press('Space')
  await expect(button(page, 'Pause')).toBeVisible()
  await expect(panel(page)).toHaveCount(0)
})
