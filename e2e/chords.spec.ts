import type { Page } from '@playwright/test'
import { expect, test, type TestApp } from './helpers.ts'
import { recordAudio } from './recorder.ts'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const heading = (page: Page) => page.locator('.chords').getByRole('heading', { level: 2 })
const shapes = (page: Page) => page.getByRole('group', { name: 'Shapes' }).getByRole('button')
const chosen = (page: Page) => page.getByRole('group', { name: 'Shapes' }).locator('[aria-pressed=true]')
const result = (page: Page) => page.locator('.chords').getByRole('status')
/** The places marked, as string.fret, counting strings from the highest. */
const marked = (page: Page) =>
  page.locator('.neck [data-string]').evaluateAll(marks => marks.map(mark => `${mark.getAttribute('data-string')}.${mark.getAttribute('data-fret')}${mark.textContent === '×' ? 'x' : ''}`).sort())

const STANDARD = ['E4', 'B3', 'G3', 'D3', 'A2', 'E2']
/** Taps a shape in standard tuning, written from the lowest string. Muted strings are left alone. */
async function tapShape(page: Page, shape: string) {
  for (const [index, fret] of [...shape].entries()) {
    if (fret !== 'x') await place(page, STANDARD[5 - index]!, Number(fret)).click()
  }
}
const place = (page: Page, string: string, fret: number) => button(page, `${string} string, ${fret ? `fret ${fret}` : 'open'}`)

const open = (page: Page, app: TestApp, mode: 'shapes' | 'name' = 'shapes') =>
  page.goto(`${app.url}/tools/chords`).then(() => (mode === 'name' ? button(page, 'Frets → name').click() : undefined))
const fits = (page: Page) => page.evaluate(() => [...document.querySelectorAll('html, .chords')].every(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth))

test.describe('chord to shapes', () => {
  test('shows how to play a chord', async ({ page, app, isPhone }) => {
    await page.goto(app.url)
    await page.getByRole('link', { name: 'Tools' }).click()
    await page.getByRole('link', { name: 'Chord finder' }).click()
    await expect(heading(page)).toHaveText('C')
    await expect(page.locator('.chord-notes')).toHaveText('C E G')
    await expect(chosen(page)).toHaveAccessibleName('x32010')
    expect(await marked(page)).toEqual(['1.0', '2.1', '3.0', '4.2', '5.3', '6.0x'])
    await page.getByLabel('Type').selectOption('m7')
    await button(page, 'A').click()
    await expect(heading(page)).toHaveText('Am7')
    await expect(chosen(page)).toHaveAccessibleName('x02010')
    await button(page, '575555').click()
    await expect(chosen(page)).toHaveAccessibleName('575555')
    expect(await marked(page)).toEqual(['1.5', '2.5', '3.5', '4.5', '5.7', '6.5'])
    expect(await fits(page)).toBe(true)
    await page.reload()
    await expect(heading(page)).toHaveText('Am7')
    await page.getByLabel('Tuning').selectOption('Bass')
    await expect(page.locator('.neck .string')).toHaveCount(4)
    await expect(shapes(page).first()).toHaveAccessibleName(/^\S{4,}$/)
  })

  test('puts the shapes next to the neck where there is room', async ({ page, app, isPhone }) => {
    await open(page, app)
    const neck = (await page.locator('.neck').boundingBox())!
    const first = (await shapes(page).first().boundingBox())!
    if (isPhone) expect(first.y).toBeGreaterThan(neck.y + neck.height - 1)
    else expect(first.x).toBeGreaterThan(neck.x + neck.width - 1)
  })

  test('shows the shapes without scrolling on a desktop', async ({ page, app, isPhone }) => {
    test.skip(isPhone)
    await open(page, app)
    await expect(shapes(page).first()).toBeInViewport({ ratio: 1 })
  })

  test('names a shape by its bass note, except on a ukulele', async ({ page, app }) => {
    await open(page, app)
    await page.getByLabel('Tuning').selectOption('Bass')
    await button(page, /^\S+, C\/E$/).first().click()
    await expect(heading(page)).toHaveText('C/E')
    await page.getByLabel('Tuning').selectOption('Ukulele')
    await button(page, 'F').click()
    await expect(chosen(page)).toHaveAccessibleName('2010')
    await expect(heading(page)).toHaveText('F')
    await button(page, 'Name this shape').click()
    await expect(heading(page)).toHaveText('F')
  })

  test('spells the roots for the chosen type', async ({ page, app }) => {
    await open(page, app)
    await button(page, 'D♭').click()
    await expect(heading(page)).toHaveText('D♭')
    await page.getByLabel('Type').selectOption('m')
    await expect(heading(page)).toHaveText('C♯m')
    await expect(button(page, 'C♯')).toHaveAttribute('aria-pressed', 'true')
  })

  test('fits the narrowest phones', async ({ page, app }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await open(page, app)
    await expect(chosen(page)).toBeVisible()
    expect(await fits(page)).toBe(true)
    await button(page, 'Frets → name').click()
    expect(await fits(page)).toBe(true)
  })
})

/** How much of one frequency there is in a recording. */
function loudness({ samples, sampleRate }: { samples: Float32Array; sampleRate: number }, hz: number): number {
  let real = 0
  let imaginary = 0
  samples.forEach((sample, at) => {
    const angle = (2 * Math.PI * hz * at) / sampleRate
    real += sample * Math.cos(angle)
    imaginary += sample * Math.sin(angle)
  })
  return Math.hypot(real, imaginary)
}

test.describe('sound', () => {
  test.use({ bypassCSP: true })

  test('loads on the first Play, and plays the shape chosen last', async ({ page, app }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const loaded: string[] = []
    page.on('request', request => loaded.push(new URL(request.url()).pathname))
    let release = () => {}
    const held = new Promise<void>(resolve => (release = resolve))
    await page.route('**/soundfont/**', async route => {
      await held
      await route.continue()
    })
    const finish = await recordAudio(page)
    await open(page, app)
    await expect(chosen(page)).toBeVisible()
    await page.waitForTimeout(300)
    expect(loaded.filter(path => /soundfont|alphatab|score-player/i.test(path))).toEqual([])
    await button(page, 'Play').click()
    await expect(page.locator('.chords').getByText('Loading…')).toBeVisible()
    await page.keyboard.press('Space')
    await button(page, 'E').click()
    await page.keyboard.press('Space')
    release()
    await expect(page.locator('.chords').getByText('Loading…')).toBeHidden({ timeout: 10_000 })
    // Only E major has a low E, and only C major a C.
    const E2 = 82.4
    const C3 = 130.8
    await page.waitForTimeout(3200)
    const first = await finish()
    expect(loudness(first, E2)).toBeGreaterThan(3 * loudness(first, C3))
    await button(page, 'C').click()
    await button(page, 'Play').click()
    await page.waitForTimeout(2000)
    const both = await finish()
    const second = { ...both, samples: both.samples.subarray(first.samples.length) }
    expect(loudness(second, C3)).toBeGreaterThan(3 * loudness(second, E2))
    await expect(page.locator('.toast')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('says when the sounds do not load, and tries again', async ({ page, app }) => {
    await page.route('**/soundfont/**', route => route.abort(), { times: 1 })
    await open(page, app)
    await button(page, 'Play').click()
    await expect(page.locator('.toast')).toHaveText('The sounds could not be loaded.')
    await expect(page.locator('.chords').getByText('Loading…')).toBeHidden()
    const again = page.waitForResponse('**/soundfont/**')
    await button(page, 'Play').click()
    expect((await again).ok()).toBe(true)
    await expect(page.locator('.chords').getByText('Loading…')).toBeHidden({ timeout: 10_000 })
  })
})

test.describe('frets to name', () => {
  test('names what is tapped', async ({ page, app }) => {
    await open(page, app, 'name')
    await tapShape(page, 'x32010')
    await expect(heading(page)).toHaveText('C')
    expect(await marked(page)).toEqual(['1.0', '2.1', '3.0', '4.2', '5.3', '6.0x'])
    await expect(place(page, 'A2', 3)).toHaveAttribute('aria-pressed', 'true')
    // Another fret replaces it, the same one again removes it, and the nut switches open and muted.
    await place(page, 'A2', 2).click()
    await expect(heading(page)).toHaveText('Cmaj7/B')
    await place(page, 'A2', 2).click()
    expect(await marked(page)).toContain('5.0x')
    await place(page, 'A2', 0).click()
    await place(page, 'B3', 1).click()
    await place(page, 'G3', 0).click()
    expect(await marked(page)).toEqual(['1.0', '2.0x', '3.0x', '4.2', '5.0', '6.0x'])
  })

  test('gives other names, slash chords, or only the notes', async ({ page, app }) => {
    await open(page, app, 'name')
    await tapShape(page, 'x02010')
    await expect(result(page)).toContainText('Am7')
    await expect(result(page)).toContainText('also C6/A')
    await button(page, 'Clear').click()
    await expect(result(page)).toHaveText('Tap the frets you press.')
    await tapShape(page, '200232')
    await expect(heading(page)).toHaveText('D/F♯')
    await button(page, 'Clear').click()
    await tapShape(page, '012xxx')
    await expect(heading(page)).toHaveText('No common name')
    await expect(page.locator('.chord-notes')).toHaveText('E B♭')
  })

  test('works by keyboard', async ({ page, app }) => {
    await open(page, app, 'name')
    await place(page, 'E4', 0).focus()
    await page.keyboard.press('Enter')
    await expect(place(page, 'E4', 0)).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowRight')
    await expect(place(page, 'B3', 1)).toBeFocused()
    await page.keyboard.press('Space')
    await expect(place(page, 'B3', 1)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.neck [tabindex="0"]')).toHaveCount(1)
  })

  test('goes from a shape to its name and back', async ({ page, app }) => {
    await open(page, app)
    await button(page, 'G').click()
    await button(page, '355433').click()
    await button(page, 'Name this shape').click()
    await expect(heading(page)).toHaveText('G')
    expect(await marked(page)).toEqual(['1.3', '2.3', '3.4', '4.5', '5.5', '6.3'])
    await place(page, 'G3', 3).click()
    await expect(heading(page)).toHaveText('Gm')
    await button(page, 'More shapes').click()
    await expect(heading(page)).toHaveText('Gm')
    await expect(chosen(page)).toHaveAccessibleName('355333')
    await button(page, 'Frets → name').click()
    await page.getByLabel('Tuning').selectOption('Drop D')
    await expect(result(page)).toHaveText('Tap the frets you press.')
  })

  test('works on a left-handed neck', async ({ page, app }) => {
    await page.addInitScript(() => localStorage.setItem('settings', JSON.stringify({ leftHanded: true })))
    await open(page, app, 'name')
    const first = (await place(page, 'E4', 1).boundingBox())!
    const second = (await place(page, 'E4', 2).boundingBox())!
    expect(first.x).toBeGreaterThan(second.x)
    await tapShape(page, 'x32010')
    await expect(heading(page)).toHaveText('C')
    await place(page, 'E4', 1).focus()
    await page.keyboard.press('ArrowLeft')
    await expect(place(page, 'E4', 2)).toBeFocused()
  })

  test('every fret can be reached and is large enough to tap', async ({ page, app, isPhone }) => {
    await open(page, app, 'name')
    const sizes = await page.locator('.neck .place').evaluateAll(places => places.map(item => item.getBoundingClientRect()).map(({ width, height }) => Math.min(width, height)))
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(24)
    if (isPhone) {
      await expect(button(page, 'Lower frets')).toBeDisabled()
      while (await button(page, 'Higher frets').isEnabled()) await button(page, 'Higher frets').click()
    }
    await expect(place(page, 'E4', 15)).toBeInViewport({ ratio: 1 })
    await place(page, 'E4', 15).click()
    await place(page, 'B3', 15).click()
    expect(await marked(page)).toEqual(['1.15', '2.15', '3.0x', '4.0x', '5.0x', '6.0x'])
  })
})

/** Two pretend keyboards. The second is not plugged in yet. */
const fakeMidi = (page: Page, wait = false) =>
  page.addInitScript(wait => {
    class Port extends EventTarget {
      id: string
      name: string
      type = 'input'
      state = 'connected'
      connection = 'closed'
      onmidimessage: ((event: { data: Uint8Array }) => void) | null = null
      constructor(id: string, name: string) {
        super()
        this.id = id
        this.name = name
      }
      open = () => Promise.resolve(this)
      close = () => {
        this.connection = 'closed'
        return Promise.resolve(this)
      }
    }
    const ports = [new Port('1', 'Keys'), new Port('2', 'Pads')]
    const access = Object.assign(new EventTarget(), { inputs: new Map([['1', ports[0]!]]), outputs: new Map(), onstatechange: null as (() => void) | null })
    const midi = {
      asked: [] as unknown[],
      allow: () => {},
      listening: () => ports.filter(port => port.onmidimessage).length,
      send: (index: number, ...data: number[]) => ports[index]!.onmidimessage?.({ data: Uint8Array.from(data) }),
      plug(index: number, isIn: boolean) {
        const port = ports[index]!
        port.state = isIn ? 'connected' : 'disconnected'
        if (isIn) access.inputs.set(port.id, port)
        else access.inputs.delete(port.id)
        access.onstatechange?.()
      },
    }
    Object.assign(window, { midi })
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async (options: unknown) => {
        midi.asked.push(options ?? null)
        if (wait) await new Promise<void>(resolve => (midi.allow = resolve))
        return access
      },
    })
  }, wait)

interface FakeMidi {
  asked: unknown[]
  allow(): void
  listening(): number
  send(index: number, ...data: number[]): void
  plug(index: number, isIn: boolean): void
}
const midi = <T>(page: Page, run: (midi: FakeMidi) => T) => page.evaluate(`(${run})(window.midi)`) as Promise<T>

test.describe('midi', () => {
  test('names the chord held on a keyboard', async ({ page, app }) => {
    await fakeMidi(page)
    await open(page, app, 'name')
    expect(await midi(page, midi => midi.asked.length)).toBe(0)
    await button(page, 'Use MIDI keyboard').click()
    await expect(page.getByText('Listening to Keys')).toBeVisible()
    expect(await midi(page, midi => midi.asked)).toEqual([null])
    await midi(page, midi => [48, 52, 55].forEach(note => midi.send(0, 0x90, note, 80)))
    await expect(heading(page)).toHaveText('C')
    await midi(page, midi => [48, 52, 55].forEach(note => midi.send(0, 0x80, note, 0)))
    await expect(heading(page)).toHaveText('C')
    await expect(button(page, 'Play')).toBeDisabled()
    await place(page, 'E4', 0).click()
    await expect(heading(page)).toHaveText('E')
    await midi(page, midi => [45, 48, 52].forEach(note => midi.send(0, 0x90, note, 80)))
    await button(page, 'More shapes').click()
    await expect(heading(page)).toHaveText('Am')
    await expect(chosen(page)).toHaveAccessibleName('x02210')
  })

  test('follows keyboards that come and go', async ({ page, app }) => {
    await fakeMidi(page)
    await open(page, app, 'name')
    await button(page, 'Use MIDI keyboard').click()
    await midi(page, midi => midi.plug(1, true))
    await expect(page.getByText('Listening to Keys, Pads')).toBeVisible()
    await midi(page, midi => [49, 50].forEach(note => midi.send(1, 0x90, note, 80)))
    await expect(page.locator('.chord-notes')).toHaveText('C♯ D')
    await midi(page, midi => midi.plug(1, false))
    await midi(page, midi => [48, 52, 55].forEach(note => midi.send(0, 0x90, note, 80)))
    await expect(heading(page)).toHaveText('C')
    await midi(page, midi => midi.plug(0, false))
    await expect(page.getByText('No keyboard connected. Plug one in.')).toBeVisible()
    await button(page, 'Stop MIDI').click()
    expect(await midi(page, midi => midi.listening())).toBe(0)
  })

  test('lets go of the keyboard on leaving, even if allowed only then', async ({ page, app }) => {
    await fakeMidi(page, true)
    await open(page, app, 'name')
    await button(page, 'Use MIDI keyboard').click()
    await page.getByRole('link', { name: 'Back to tools' }).click()
    await expect(page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Tools' })).toHaveAttribute('aria-current', 'page')
    await midi(page, midi => midi.allow())
    await page.waitForTimeout(100)
    expect(await midi(page, midi => midi.listening())).toBe(0)
    await page.getByRole('link', { name: 'Chord finder' }).click()
    await button(page, 'Use MIDI keyboard').click()
    await midi(page, midi => midi.allow())
    await expect(page.getByText('Listening to Keys')).toBeVisible()
    await page.getByRole('link', { name: 'Back to tools' }).click()
    await expect.poll(() => midi(page, midi => midi.listening())).toBe(0)
  })

  const NO_MIDI = {
    denied: "MIDI is blocked. Allow it for this site in your browser's settings, then try again.",
    unsupported: 'This browser has no MIDI. Safari does not offer it. You can still tap the neck.',
    insecure: 'Browsers allow MIDI only over HTTPS. You can still tap the neck.',
  }
  for (const [reason, text] of Object.entries(NO_MIDI)) {
    test(`says why there is no MIDI: ${reason}`, async ({ page, app }) => {
      await page.addInitScript(reason => {
        const value = reason === 'denied' ? () => Promise.reject(new DOMException('', 'NotAllowedError')) : undefined
        Object.defineProperty(navigator, 'requestMIDIAccess', { value })
        if (reason === 'insecure') Object.defineProperty(window, 'isSecureContext', { value: false })
      }, reason)
      await open(page, app, 'name')
      await button(page, 'Use MIDI keyboard').click()
      await expect(page.getByRole('alert')).toHaveText(text)
      await tapShape(page, 'x32010')
      await expect(heading(page)).toHaveText('C')
    })
  }
})
