import type { Page } from '@playwright/test'
import { expect, openSidebar, test, type TestApp } from './helpers.ts'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const status = (page: Page) => page.locator('.quiz').getByRole('status')
const question = (page: Page) => status(page).getByRole('heading')
const count = (page: Page) => page.locator('.quiz-count')
/** The places marked, as string.fret:label, counting strings from the highest. */
const marked = (page: Page) =>
  page.locator('.neck [data-string]').evaluateAll(marks => marks.map(mark => `${mark.getAttribute('data-string')}.${mark.getAttribute('data-fret')}:${mark.textContent}`).sort())
const fits = (page: Page) => page.evaluate(() => [...document.querySelectorAll('html, .quiz')].every(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth))

const NOTES: Record<string, number> = { C: 0, 'C♯': 1, 'D♭': 1, D: 2, 'D♯': 3, 'E♭': 3, E: 4, F: 5, 'F♯': 6, 'G♭': 6, G: 7, 'G♯': 8, 'A♭': 8, A: 9, 'A♯': 10, 'B♭': 10, B: 11 }
/** Standard tuning, the highest string first. */
const OPEN = [64, 59, 55, 50, 45, 40]
const NAMES = ['E', 'B', 'G', 'D', 'A', 'E']

const place = (page: Page, string: number, fret: number) => button(page, `String ${string} (${NAMES[string - 1]}), ${fret ? `fret ${fret}` : 'open'}`)

/** What is asked, and the lowest fret it is at. */
async function asked(page: Page) {
  const [, name, string] = /^Find (\S+) on string (\d) \(\S+\)$/.exec((await question(page).textContent())!)!
  return { name: name!, string: Number(string), fret: (NOTES[name!]! - (OPEN[Number(string) - 1]! % 12) + 12) % 12 }
}

/** Taps a place, first moving to it where the whole neck does not fit. */
async function tap(page: Page, string: number, fret: number) {
  const target = place(page, string, fret)
  if (!(await target.count())) {
    while (await button(page, 'Lower frets').isEnabled()) await button(page, 'Lower frets').click()
    while (!(await target.count())) await button(page, 'Higher frets').click()
  }
  await target.click()
}

const open = (page: Page, app: TestApp) => page.goto(`${app.url}/tools/fretboard`)

async function begin(page: Page, app: TestApp) {
  await open(page, app)
  await button(page, 'Start').click()
  await expect(count(page)).toHaveText('1 of 20')
}

/** Answers the questions left, without waiting between them. Needs the clock installed. */
async function finish(page: Page, from = 1) {
  for (let number = from; number <= 20; number++) {
    await expect(count(page)).toHaveText(`${number} of 20`)
    const { string, fret } = await asked(page)
    await tap(page, string, fret)
    await expect(status(page)).toContainText('Right')
    await page.clock.runFor(700)
  }
}

/** Pretends that the page is hidden or shown again. */
const show = (page: Page, state: 'hidden' | 'visible') =>
  page.evaluate(state => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)

test.describe('find the note', () => {
  test('asks for a note, and moves on when it is tapped', async ({ page, app, isPhone }) => {
    await page.goto(app.url)
    await openSidebar(page, isPhone)
    await page.getByRole('link', { name: 'Tools' }).click()
    await page.getByRole('link', { name: 'Fretboard quiz' }).click()
    await expect(button(page, 'Start')).toBeVisible()
    await expect(question(page)).toHaveCount(0)
    await page.keyboard.press('Space')
    await expect(count(page)).toHaveText('1 of 20')
    const { name, string, fret } = await asked(page)
    expect(await marked(page)).toEqual([])
    await tap(page, string, fret)
    await expect(status(page)).toContainText('Right')
    expect(await marked(page)).toContain(`${string}.${fret}:${name}`)
    await expect(count(page)).toHaveText('2 of 20')
    expect(await marked(page)).toEqual([])
    expect((await asked(page)).name).not.toBe(name)
  })

  test('says what a wrong place is', async ({ page, app }) => {
    await begin(page, app)
    const { string, fret } = await asked(page)
    const wrong = fret === 3 ? 5 : 3
    const [name] = Object.entries(NOTES).find(([, note]) => note === (OPEN[string - 1]! + wrong) % 12)!
    await tap(page, string, wrong)
    // Sharps and flats have two names, and the test does not care which one is shown.
    await expect(status(page)).toContainText(name.length === 1 ? `That is ${name}. Try again.` : /That is [A-G][♯♭]\. Try again\./)
    await expect(count(page)).toHaveText('1 of 20')
    const other = string === 1 ? 2 : 1
    await tap(page, other, (fret + OPEN[string - 1]! - OPEN[other - 1]! + 48) % 12)
    await expect(status(page)).toContainText('Right note, wrong string. Try again.')
    await expect(count(page)).toHaveText('1 of 20')
    expect(await marked(page)).toEqual([])
  })

  test('takes the note at either end of the octave', async ({ page, app }) => {
    await page.clock.install()
    await page.addInitScript(() => localStorage.setItem('tabrega-fretboard', JSON.stringify({ settings: { mode: 'find', tuning: 'Standard', range: '0–12', strings: [5], accidentals: false }, weights: {} })))
    await begin(page, app)
    for (let number = 1; ; number++) {
      const { string, fret } = await asked(page)
      if (fret === 0) {
        await tap(page, string, 12)
        await expect(status(page)).toContainText('Right')
        expect(await marked(page)).toEqual(['5.0:A', '5.12:A'])
        break
      }
      await tap(page, string, fret)
      await page.clock.runFor(700)
      if (number === 20) await button(page, 'New round').click()
    }
  })

  test('shows the answer when asked, and waits', async ({ page, app }) => {
    await begin(page, app)
    const { name, string, fret } = await asked(page)
    await tap(page, string, fret === 3 ? 5 : 3)
    await button(page, 'Show me').click()
    await expect(status(page).locator('p')).toHaveText(fret ? `Fret ${fret}` : /^Open string/)
    await expect(page.locator(`.neck [data-string='${string}'][data-fret='${fret}']`)).toHaveText(name)
    await page.waitForTimeout(900)
    await expect(count(page)).toHaveText('1 of 20')
    await page.keyboard.press('Space')
    await expect(count(page)).toHaveText('2 of 20')
  })

  test('takes one answer for each question', async ({ page, app }) => {
    await begin(page, app)
    const { string, fret } = await asked(page)
    await tap(page, string, fret)
    await place(page, string, fret).click()
    await expect(count(page)).toHaveText('2 of 20')
    await page.waitForTimeout(900)
    await expect(count(page)).toHaveText('2 of 20')
    await expect(status(page)).not.toContainText('Try again')
  })

  test('ends a round with the score and what was missed', async ({ page, app }) => {
    await page.clock.install()
    await begin(page, app)
    const { string, fret } = await asked(page)
    await tap(page, string, fret === 3 ? 5 : 3)
    await tap(page, string, fret === 3 ? 5 : 3)
    await finish(page)
    await expect(question(page)).toHaveText('19 of 20')
    await expect(status(page)).toContainText(/\d+\.\d s per note/)
    await expect(page.locator('.neck [data-string]').first()).toBeVisible()
    expect((await marked(page)).every(mark => mark.startsWith(`${string}.`))).toBe(true)
    await button(page, 'New round').click()
    await expect(count(page)).toHaveText('1 of 20')
  })

  test('does not count time while the page is hidden', async ({ page, app }) => {
    await page.clock.install()
    await begin(page, app)
    await show(page, 'hidden')
    await page.clock.runFor(600_000)
    await show(page, 'visible')
    // Hidden again between two questions, which starts the next one unseen.
    const { string, fret } = await asked(page)
    await tap(page, string, fret)
    await show(page, 'hidden')
    await page.clock.runFor(600_000)
    await show(page, 'visible')
    await finish(page, 2)
    const seconds = parseFloat((await status(page).locator('p').textContent())!)
    expect(Number(seconds)).toBeLessThan(10)
  })

  test('works by keyboard', async ({ page, app }) => {
    await begin(page, app)
    const { string, fret } = await asked(page)
    await place(page, 1, 0).focus()
    for (let at = 1; at < string; at++) await page.keyboard.press('ArrowDown')
    for (let at = 0; at < Math.min(fret, 5); at++) await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
    await expect(status(page)).toContainText(fret <= 5 ? 'Right' : 'Try again')
    await expect(page.locator('.neck .place:focus')).toHaveCount(1)
  })

  test('says a wrong answer again when it is given again', async ({ page, app }) => {
    await begin(page, app)
    const { string, fret } = await asked(page)
    await tap(page, string, fret === 3 ? 5 : 3)
    // Screen readers speak only what is new on the page.
    const before = await status(page).locator('p').elementHandle()
    await tap(page, string, fret === 3 ? 5 : 3)
    await expect.poll(() => before!.evaluate(line => line.isConnected)).toBe(false)
    await expect(status(page)).toContainText('Try again')
    await expect(page.locator('.neck .place[aria-pressed]')).toHaveCount(0)
  })

  test('keeps the place of the keyboard when a button goes', async ({ page, app, isPhone }) => {
    await open(page, app)
    await button(page, 'Start').focus()
    await page.keyboard.press('Enter')
    await expect(status(page)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.locator('.neck .place:focus')).toHaveCount(1)
    await button(page, 'Show me').focus()
    await page.keyboard.press('Enter')
    await expect(status(page)).toBeFocused()
    await button(page, 'Next').focus()
    await page.keyboard.press('Enter')
    await expect(count(page)).toHaveText('2 of 20')
    await expect(status(page)).toBeFocused()
    if (!isPhone) return
    await button(page, 'Change settings').focus()
    await page.keyboard.press('Enter')
    await expect(status(page)).toBeFocused()
  })

  test('works on a left-handed neck', async ({ page, app }) => {
    await page.addInitScript(() => localStorage.setItem('settings', JSON.stringify({ leftHanded: true })))
    await begin(page, app)
    expect((await place(page, 1, 1).boundingBox())!.x).toBeGreaterThan((await place(page, 1, 2).boundingBox())!.x)
    const { string, fret } = await asked(page)
    await tap(page, string, fret)
    await expect(status(page)).toContainText('Right')
  })

  test('every fret can be reached and is large enough to tap', async ({ page, app, isPhone }) => {
    await open(page, app)
    await page.getByLabel('Frets').selectOption('0–15')
    await button(page, 'Start').click()
    const sizes = await page.locator('.neck .place').evaluateAll(places => places.map(item => item.getBoundingClientRect()).map(({ width, height }) => Math.min(width, height)))
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(24)
    if (isPhone) while (await button(page, 'Higher frets').isEnabled()) await button(page, 'Higher frets').click()
    await expect(place(page, 1, 15)).toBeInViewport({ ratio: 1 })
  })

  test('shows only the chosen frets', async ({ page, app, isPhone }) => {
    await open(page, app)
    await page.getByLabel('Frets').selectOption('5–12')
    await button(page, 'Start').click()
    if (isPhone) await expect(button(page, 'Lower frets')).toBeDisabled()
    await expect(place(page, 1, 5)).toBeVisible()
    await expect(place(page, 1, 4)).toHaveCount(0)
    await expect(place(page, 1, 0)).toHaveCount(0)
    if (isPhone) while (await button(page, 'Higher frets').isEnabled()) await button(page, 'Higher frets').click()
    await expect(place(page, 1, 12)).toBeVisible()
    await expect(place(page, 1, 13)).toHaveCount(0)
  })

  test('fits the narrowest phones', async ({ page, app }) => {
    await page.clock.install()
    await page.setViewportSize({ width: 320, height: 568 })
    await open(page, app)
    expect(await fits(page)).toBe(true)
    await button(page, 'Start').click()
    expect(await fits(page)).toBe(true)
    const sizes = await page.locator('.neck .place').evaluateAll(places => places.map(item => item.getBoundingClientRect()).map(({ width, height }) => Math.min(width, height)))
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(24)
    await button(page, 'Show me').click()
    expect(await fits(page)).toBe(true)
    await button(page, 'Next').click()
    await finish(page, 2)
    expect(await fits(page)).toBe(true)
  })
})

test.describe('settings', () => {
  const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('tabrega-fretboard')!))

  test('are kept, and changing one ends the round', async ({ page, app, isPhone }) => {
    await begin(page, app)
    if (isPhone) await button(page, 'Change settings').click()
    await page.getByLabel('Sharps and flats').check()
    await expect(button(page, 'Start')).toBeVisible()
    await page.getByLabel('Tuning').selectOption('Bass')
    const strings = page.getByRole('group', { name: 'Strings' }).getByRole('button')
    await expect(strings).toHaveCount(4)
    for (const name of ['String 1 (G)', 'String 2 (D)', 'String 4 (E)']) await button(page, name).click()
    await expect(button(page, 'String 3 (A)')).toBeDisabled()
    await page.reload()
    await expect(page.getByLabel('Tuning')).toHaveValue('Bass')
    await expect(page.getByLabel('Sharps and flats')).toBeChecked()
    await expect(button(page, 'String 3 (A)')).toHaveAttribute('aria-pressed', 'true')
    await expect(button(page, 'String 1 (G)')).toHaveAttribute('aria-pressed', 'false')
    await button(page, 'Start').click()
    await expect(question(page)).toHaveText(/^Find \S+ on string 3 \(A\)$/)
  })

  test('progress is kept until forgotten', async ({ page, app }) => {
    await begin(page, app)
    const { string, fret } = await asked(page)
    await button(page, 'Show me').click()
    const key = `find ${OPEN[string - 1]} ${fret}`
    await expect.poll(async () => (await saved(page)).weights).toEqual({ [key]: 8 })
    await page.reload()
    await button(page, 'Forget progress').click()
    await button(page, 'Cancel').click()
    expect((await saved(page)).weights).toEqual({ [key]: 8 })
    await button(page, 'Forget progress').click()
    await button(page, 'Forget').click()
    await expect.poll(async () => (await saved(page)).weights).toEqual({})
    await expect(button(page, 'Forget progress')).toBeDisabled()
  })

  test('a round runs without storage', async ({ page, app }) => {
    await page.addInitScript(() => {
      const fail = () => {
        throw new DOMException('', 'QuotaExceededError')
      }
      Storage.prototype.setItem = fail
      Storage.prototype.getItem = fail
    })
    await begin(page, app)
    const { string, fret } = await asked(page)
    await tap(page, string, fret)
    await expect(count(page)).toHaveText('2 of 20')
  })
})

/** A microphone that hears whatever note the test plays, once it is asked for. */
const fakeMic = (page: Page) =>
  page.addInitScript(() => {
    const tracks: MediaStreamTrack[] = []
    let sound: { pitch: OscillatorNode; volume: GainNode; now: () => number } | null = null
    Object.assign(window, {
      mic: {
        live: () => tracks.filter(track => track.readyState === 'live').length,
        play(note: number | null) {
          if (!sound) return
          if (note !== null) sound.pitch.frequency.setValueAtTime(440 * 2 ** ((note - 69) / 12), sound.now())
          sound.volume.gain.setValueAtTime(note === null ? 0 : 0.3, sound.now())
        },
      },
    })
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext()
      const pitch = new OscillatorNode(context, { type: 'triangle' })
      const volume = new GainNode(context, { gain: 0 })
      const out = context.createMediaStreamDestination()
      pitch.connect(volume).connect(out)
      pitch.start()
      sound = { pitch, volume, now: () => context.currentTime }
      tracks.push(...out.stream.getTracks())
      return out.stream
    }
  })

interface FakeMic {
  live(): number
  play(note: number | null): void
}
const play = (page: Page, note: number | null) => page.evaluate(note => (window as unknown as { mic: FakeMic }).mic.play(note), note)
const live = (page: Page) => page.evaluate(() => (window as unknown as { mic: FakeMic }).mic.live())
const askedNote = async (page: Page) => {
  // Nobody answers sooner than this, so the page takes it for an earlier note.
  await page.waitForTimeout(200)
  const { string, fret } = await asked(page)
  return OPEN[string - 1]! + fret
}

test.describe('microphone', () => {
  test.beforeEach(({ page }) => fakeMic(page))

  test('takes a played note', async ({ page, app }) => {
    await open(page, app)
    await button(page, 'Use microphone').click()
    await expect(page.getByText('Any string with this exact pitch counts.')).toBeVisible()
    await button(page, 'Start').click()
    await play(page, await askedNote(page))
    await expect(status(page)).toContainText('Right')
    await expect(count(page)).toHaveText('2 of 20')
    expect(await live(page)).toBe(1)
  })

  test('says what a wrong note was', async ({ page, app }) => {
    await begin(page, app)
    await button(page, 'Use microphone').click()
    await expect(button(page, 'Stop microphone')).toBeVisible()
    const note = await askedNote(page)
    await play(page, note - 12)
    await expect(status(page)).toContainText('Right note, wrong octave. Try again.')
    await play(page, note + 1)
    await expect(status(page)).toContainText(/That is [A-G][♯♭]?\. Try again\./)
    await play(page, note)
    await expect(count(page)).toHaveText('2 of 20')
  })

  test('a note that rings on says nothing about the next question', async ({ page, app }) => {
    await begin(page, app)
    await button(page, 'Use microphone').click()
    await expect(button(page, 'Stop microphone')).toBeVisible()
    await play(page, await askedNote(page))
    await expect(count(page)).toHaveText('2 of 20')
    await page.waitForTimeout(1000)
    await expect(status(page).locator('p')).toHaveText('')
    await play(page, await askedNote(page))
    await expect(count(page)).toHaveText('3 of 20')
  })

  test('is not heard before the round, or between questions', async ({ page, app }) => {
    await open(page, app)
    await button(page, 'Use microphone').click()
    await expect(button(page, 'Stop microphone')).toBeVisible()
    await play(page, 61)
    await page.waitForTimeout(600)
    await button(page, 'Start').click()
    await page.waitForTimeout(600)
    await expect(status(page).locator('p')).toHaveText('')
    await play(page, await askedNote(page))
    await expect(status(page)).toContainText('Right')
    await play(page, 63)
    await expect(count(page)).toHaveText('2 of 20')
    await page.waitForTimeout(600)
    await expect(status(page).locator('p')).toHaveText('')
  })

  test('is let go on stopping and leaving', async ({ page, app }) => {
    await open(page, app)
    await button(page, 'Use microphone').click()
    await expect.poll(() => live(page)).toBe(1)
    await button(page, 'Stop microphone').click()
    await expect.poll(() => live(page)).toBe(0)
    await button(page, 'Use microphone').click()
    await expect.poll(() => live(page)).toBe(1)
    await page.getByRole('link', { name: 'Back to tools' }).click()
    await expect.poll(() => live(page)).toBe(0)
  })
})

const NO_MIC = {
  denied: "The microphone is blocked. Allow it for this site in your browser's settings, then try again.",
  missing: 'No microphone could be opened. Check that one is connected and not in use.',
  insecure: 'Browsers allow the microphone only over HTTPS. You can still tap the neck.',
}
for (const [reason, text] of Object.entries(NO_MIC)) {
  test(`says why there is no microphone: ${reason}`, async ({ page, app }) => {
    await page.addInitScript(reason => {
      const getUserMedia = () => Promise.reject(new DOMException('', reason === 'denied' ? 'NotAllowedError' : 'NotFoundError'))
      Object.defineProperty(navigator, 'mediaDevices', { value: reason === 'insecure' ? undefined : { getUserMedia } })
    }, reason)
    await begin(page, app)
    await button(page, 'Use microphone').click()
    await expect(page.getByRole('alert')).toHaveText(text)
    const { string, fret } = await asked(page)
    await tap(page, string, fret)
    await expect(count(page)).toHaveText('2 of 20')
  })
}

/** A pretend MIDI keyboard. */
const fakeMidi = (page: Page) =>
  page.addInitScript(() => {
    const port = { id: '1', name: 'Keys', state: 'connected', onmidimessage: null as ((event: { data: Uint8Array }) => void) | null, close: () => Promise.resolve() }
    Object.assign(window, {
      midi: { listening: () => port.onmidimessage !== null, send: (...data: number[]) => port.onmidimessage?.({ data: Uint8Array.from(data) }) },
    })
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => ({ inputs: new Map([['1', port]]), onstatechange: null }) })
  })
interface FakeMidi {
  listening(): boolean
  send(...data: number[]): void
}
const keyDown = (page: Page, note: number) => page.evaluate(note => (window as unknown as { midi: FakeMidi }).midi.send(0x90, note, 80), note)
const keyUp = (page: Page, note: number) => page.evaluate(note => (window as unknown as { midi: FakeMidi }).midi.send(0x80, note, 0), note)
const listening = (page: Page) => page.evaluate(() => (window as unknown as { midi: FakeMidi }).midi.listening())

const answers = (page: Page) => page.getByRole('group', { name: 'Notes' }).getByRole('button')

/** The marked place, as its question says it. */
async function markedNote(page: Page) {
  const [, string, fret] = /^String (\d) \(\S+\), (open|fret \d+)$/.exec((await question(page).textContent())!)!
  const at = fret === 'open' ? 0 : Number(fret!.slice(5))
  await expect(page.locator(`.neck [data-string='${string}'][data-fret='${at}']`)).toHaveText('?')
  return (OPEN[Number(string) - 1]! + at) % 12
}

async function beginNaming(page: Page, app: TestApp) {
  await open(page, app)
  await button(page, 'Name the note').click()
  await button(page, 'Start').click()
  await expect(count(page)).toHaveText('1 of 20')
}

const NATURAL = ['C', 'D', 'E', 'F', 'G', 'A', 'B']

test.describe('name the note', () => {
  test('takes the button of the marked note', async ({ page, app }) => {
    await beginNaming(page, app)
    await expect(answers(page)).toHaveText(NATURAL)
    await expect(page.locator('.neck .place')).toHaveCount(0)
    const note = await markedNote(page)
    const right = NATURAL.find(name => NOTES[name] === note)!
    const wrong = NATURAL.find(name => name !== right)!
    await button(page, wrong).click()
    await expect(status(page)).toContainText(`Not ${wrong}. Try again.`)
    await button(page, right).click()
    await expect(status(page)).toContainText('Right')
    await expect(page.locator('.neck [data-string]')).toHaveText(right)
    await expect(count(page)).toHaveText('2 of 20')
    await markedNote(page)
  })

  test('has all twelve notes with sharps and flats', async ({ page, app }) => {
    await open(page, app)
    await button(page, 'Name the note').click()
    await page.getByLabel('Sharps and flats').check()
    await button(page, 'Start').click()
    await expect(answers(page)).toHaveText(['C', 'C♯ D♭', 'D', 'D♯ E♭', 'E', 'F', 'F♯ G♭', 'G', 'G♯ A♭', 'A', 'A♯ B♭', 'B'])
    await answers(page).nth(await markedNote(page)).click()
    await expect(status(page)).toContainText('Right')
  })

  test('keeps the marked place in view, and shows it with the answer', async ({ page, app }) => {
    await page.clock.install()
    await beginNaming(page, app)
    for (let number = 1; number <= 20; number++) {
      await expect(count(page)).toHaveText(`${number} of 20`)
      await expect(page.locator('.neck [data-string]')).toHaveCount(1)
      const note = await markedNote(page)
      if (number % 2) {
        await button(page, 'Show me').click()
        await expect(page.locator('.neck [data-string]')).toHaveText(NATURAL.find(name => NOTES[name] === note)!)
        await button(page, 'Next').click()
      } else {
        await button(page, NATURAL.find(name => NOTES[name] === note)!).click()
        await page.clock.runFor(700)
      }
    }
    await expect(question(page)).toHaveText('10 of 20')
  })

  test('is remembered, and ends a round of the other kind', async ({ page, app, isPhone }) => {
    await begin(page, app)
    if (isPhone) await button(page, 'Change settings').click()
    await button(page, 'Name the note').click()
    await expect(button(page, 'Start')).toBeVisible()
    await page.reload()
    await expect(button(page, 'Name the note')).toHaveAttribute('aria-pressed', 'true')
  })

  test('fits the narrowest phones', async ({ page, app }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await open(page, app)
    await button(page, 'Name the note').click()
    await page.getByLabel('Sharps and flats').check()
    await button(page, 'Start').click()
    await expect(answers(page)).toHaveCount(12)
    // Without scrolling.
    await expect(answers(page).last()).toBeInViewport({ ratio: 1 })
    expect(await fits(page)).toBe(true)
  })

  test('takes one MIDI key at a time, in any octave', async ({ page, app }) => {
    await fakeMidi(page)
    await beginNaming(page, app)
    await button(page, 'Use MIDI keyboard').click()
    await expect(page.getByText('Listening to Keys')).toBeVisible()
    const note = await markedNote(page)
    await keyDown(page, 84 + ((note + 1) % 12))
    await expect(status(page)).toContainText('Try again.')
    // Together with the first key this is no single note.
    await keyDown(page, 24 + note)
    await page.waitForTimeout(100)
    await expect(status(page)).toContainText('Try again.')
    await keyUp(page, 84 + ((note + 1) % 12))
    await keyUp(page, 24 + note)
    await keyDown(page, 24 + note)
    await expect(status(page)).toContainText('Right')
    await keyUp(page, 24 + note)
    await keyDown(page, 24 + ((note + 1) % 12))
    await expect(count(page)).toHaveText('2 of 20')
    await expect(status(page).locator('p')).toHaveText('')
  })

  test('has MIDI, and finding has the microphone', async ({ page, app }) => {
    await fakeMidi(page)
    await fakeMic(page)
    await open(page, app)
    await expect(button(page, 'Use MIDI keyboard')).toHaveCount(0)
    await button(page, 'Use microphone').click()
    await expect.poll(() => live(page)).toBe(1)
    await button(page, 'Name the note').click()
    await expect.poll(() => live(page)).toBe(0)
    await expect(button(page, 'Use microphone')).toHaveCount(0)
    await button(page, 'Use MIDI keyboard').click()
    await expect.poll(() => listening(page)).toBe(true)
    await button(page, 'Find the note').click()
    await expect.poll(() => listening(page)).toBe(false)
    await button(page, 'Name the note').click()
    await button(page, 'Use MIDI keyboard').click()
    await expect.poll(() => listening(page)).toBe(true)
    await page.getByRole('link', { name: 'Back to tools' }).click()
    await expect.poll(() => listening(page)).toBe(false)
  })

  const NO_MIDI = {
    denied: "MIDI is blocked. Allow it for this site in your browser's settings, then try again.",
    unsupported: 'This browser has no MIDI. Safari does not offer it. You can still use the buttons.',
    insecure: 'Browsers allow MIDI only over HTTPS. You can still use the buttons.',
  }
  for (const [reason, text] of Object.entries(NO_MIDI)) {
    test(`says why there is no MIDI: ${reason}`, async ({ page, app }) => {
      await page.addInitScript(reason => {
        const value = reason === 'denied' ? () => Promise.reject(new DOMException('', 'NotAllowedError')) : undefined
        Object.defineProperty(navigator, 'requestMIDIAccess', { value })
        if (reason === 'insecure') Object.defineProperty(window, 'isSecureContext', { value: false })
      }, reason)
      await beginNaming(page, app)
      await button(page, 'Use MIDI keyboard').click()
      await expect(page.getByRole('alert')).toHaveText(text)
    })
  }
})
