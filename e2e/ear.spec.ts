import type { Page } from '@playwright/test'
import { chordNotes, INTERVALS } from '../web/src/tools/ear.ts'
import { NewNote } from '../web/src/tools/new-note.ts'
import { hearNote, WINDOW } from '../web/src/tools/pitch.ts'
import { expect, openSidebar, test, type TestApp } from './helpers.ts'
import { recordAudio } from './recorder.ts'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const status = (page: Page) => page.locator('.ear').getByRole('status')
const count = (page: Page) => page.locator('.quiz-count')
const answers = (page: Page) => page.getByRole('group', { name: 'Answers' }).getByRole('button')
const fits = (page: Page) => page.evaluate(() => [...document.querySelectorAll('html, .ear')].every(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth))
const open = (page: Page, app: TestApp) => page.goto(`${app.url}/tools/ear`)
/** The guitar sounds take a moment to load. */
const loaded = (page: Page) => expect(page.locator('.ear').getByText('Loading…')).toBeHidden({ timeout: 15_000 })

interface Sound {
  samples: Float32Array
  sampleRate: number
}

/** Gives what has sounded since the last time. */
async function speakers(page: Page): Promise<() => Promise<Sound>> {
  const finish = await recordAudio(page)
  let from = 0
  return async () => {
    const { samples, sampleRate } = await finish()
    const latest = samples.subarray(from)
    from = samples.length
    return { samples: latest, sampleRate }
  }
}

/** The single notes in a recording, in order. */
function melody({ samples, sampleRate }: Sound): number[] {
  const notes = new NewNote()
  const heard: number[] = []
  for (let end = WINDOW; end <= samples.length; end += sampleRate / 20) {
    const note = notes.add(hearNote(samples.subarray(end - WINDOW, end), sampleRate), (end / sampleRate) * 1000)
    if (note !== null) heard.push(note)
  }
  return heard
}

const loudest = ({ samples }: Sound) => samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0)

/** How much of a note there is in a recording. */
function loudness({ samples, sampleRate }: Sound, note: number): number {
  const step = (2 * Math.PI * 440 * 2 ** ((note - 69) / 12)) / sampleRate
  let real = 0
  let imaginary = 0
  samples.forEach((sample, at) => {
    real += sample * Math.cos(step * at)
    imaginary += sample * Math.sin(step * at)
  })
  return Math.hypot(real, imaginary)
}

/** Whether a strummed chord is major or minor, by which shape's notes are in it. */
function quality(sound: Sound): 'major' | 'minor (m)' {
  const levels = new Map<number, number>()
  const level = (note: number) => levels.get(note) ?? levels.set(note, loudness(sound, note)).get(note)!
  let best = { fit: -1, name: 'major' as 'major' | 'minor (m)' }
  for (let root = 0; root < 12; root++) {
    for (const [type, name] of [['', 'major'], ['m', 'minor (m)']] as const) {
      const notes = [...new Set(chordNotes(root, type))]
      const fit = Math.exp(notes.reduce((sum, note) => sum + Math.log(level(note)), 0) / notes.length)
      if (fit > best.fit) best = { fit, name }
    }
  }
  return best.name
}

const intervalIn = (sound: Sound): string => {
  const notes = melody(sound)
  expect(notes).toHaveLength(2)
  return INTERVALS[Math.abs(notes[1]! - notes[0]!) - 1]!.name
}

test.describe('sound', () => {
  test.use({ bypassCSP: true })

  test('plays an interval, and takes its name', async ({ page, app, isPhone }) => {
    const requests: string[] = []
    page.on('request', request => requests.push(new URL(request.url()).pathname))
    const listen = await speakers(page)
    await page.goto(app.url)
    await openSidebar(page, isPhone)
    await page.getByRole('link', { name: 'Tools' }).click()
    await page.getByRole('link', { name: 'Ear training' }).click()
    await expect(button(page, 'Start')).toBeVisible()
    await page.waitForTimeout(300)
    expect(requests.filter(path => /soundfont|alphatab|score-player/i.test(path))).toEqual([])
    await page.keyboard.press('Space')
    await expect(count(page)).toHaveText('1 of 20')
    await loaded(page)
    for (let number = 1; number <= 3; number++) {
      await expect(count(page)).toHaveText(`${number} of 20`)
      await page.waitForTimeout(2800)
      const name = intervalIn(await listen())
      await button(page, name).click()
      await expect(status(page)).toContainText(`Right, it is a${name === 'Octave' ? 'n' : ''} ${name.toLowerCase()}.`)
    }
    await expect(count(page)).toHaveText('4 of 20')
  })

  test('plays a wrong answer and then the question', async ({ page, app }) => {
    const listen = await speakers(page)
    await open(page, app)
    await button(page, 'Start').click()
    await loaded(page)
    await page.waitForTimeout(2800)
    const right = melody(await listen())
    const name = INTERVALS[right[1]! - right[0]! - 1]!.name
    const wrong = name === 'Perfect 4th' ? { steps: 7, name: 'Perfect 5th' } : { steps: 5, name: 'Perfect 4th' }
    await button(page, wrong.name).click()
    await expect(status(page)).toContainText(`Not a ${wrong.name.toLowerCase()}. Try again.`)
    await page.waitForTimeout(5600)
    // The first note stays the same, and both second notes are heard after it.
    const both = await listen()
    expect(melody({ ...both, samples: both.samples.subarray(0, both.sampleRate * 2.2) })).toEqual([right[0], right[0]! + wrong.steps])
    expect(melody({ ...both, samples: both.samples.subarray(both.sampleRate * 2.7) })).toEqual(right)
    await expect(count(page)).toHaveText('1 of 20')
  })

  test('an answer cuts the question short', async ({ page, app }) => {
    const listen = await speakers(page)
    await open(page, app)
    await button(page, 'Start').click()
    await loaded(page)
    await page.waitForTimeout(2800)
    const right = melody(await listen())
    const name = INTERVALS[right[1]! - right[0]! - 1]!.name
    const wrong = name === 'Perfect 4th' ? { steps: 7, name: 'Perfect 5th' } : { steps: 5, name: 'Perfect 4th' }
    await page.keyboard.press('Space')
    await page.waitForTimeout(400)
    await button(page, wrong.name).click()
    await page.waitForTimeout(5600)
    const both = await listen()
    expect(melody({ ...both, samples: both.samples.subarray(-both.sampleRate * 2.9) })).toEqual(right)
    expect(loudest(both)).toBeLessThan(0.6)
    await page.keyboard.press('Space')
    await page.waitForTimeout(400)
    await button(page, name).click()
    await page.waitForTimeout(200)
    await listen()
    await page.waitForTimeout(500)
    expect(loudest(await listen())).toBeLessThan(0.02)
  })

  test('says it is ready after an answer while the sounds load', async ({ page, app }) => {
    let release = () => {}
    const held = new Promise<void>(resolve => (release = resolve))
    await page.route('**/*score-player*', async route => {
      await held
      await route.continue()
    })
    await open(page, app)
    await button(page, 'Play it back').click()
    await button(page, 'Start').click()
    await expect(page.locator('.ear').getByText('Loading…')).toBeVisible()
    const [string, fret] = await page.locator('.neck [data-string]').evaluate(mark => [mark.getAttribute('data-string'), mark.getAttribute('data-fret')].map(Number))
    await place(page, string!, fret!).click()
    await expect(status(page)).toContainText('1 of 3')
    release()
    await loaded(page)
  })

  test('plays chords', async ({ page, app }) => {
    const listen = await speakers(page)
    await open(page, app)
    await button(page, 'Chords').click()
    await expect(answers(page)).toHaveCount(0)
    await button(page, 'Start').click()
    await expect(answers(page)).toHaveText(['major', 'minor (m)'])
    await loaded(page)
    for (let number = 1; number <= 4; number++) {
      await expect(count(page)).toHaveText(`${number} of 20`)
      await page.waitForTimeout(2300)
      await button(page, quality(await listen())).click()
      await expect(status(page)).toContainText('Right')
    }
  })

  test('plays again as often as asked, without piling up', async ({ page, app }) => {
    const listen = await speakers(page)
    await open(page, app)
    await button(page, 'Start').click()
    await loaded(page)
    await page.waitForTimeout(2800)
    const first = await listen()
    for (let press = 0; press < 5; press++) await page.keyboard.press('Space')
    await page.waitForTimeout(3000)
    const again = await listen()
    expect(melody(again).slice(-2)).toEqual(melody(first))
    expect(loudest(again)).toBeLessThan(loudest(first) * 1.5)
    await expect(count(page)).toHaveText('1 of 20')
  })

  for (const [way, go] of [
    ['leaving', (page: Page) => page.getByRole('link', { name: 'Back to tools' }).click()],
    ['changing the exercise', async (page: Page) => {
      if (await button(page, 'Change settings').isVisible()) await button(page, 'Change settings').click()
      await button(page, 'Chords').click()
    }],
  ] as const) {
    test(`stays silent after ${way} while the sounds load`, async ({ page, app }) => {
      let release = () => {}
      const held = new Promise<void>(resolve => (release = resolve))
      await page.route('**/soundfont/**', async route => {
        await held
        await route.continue()
      })
      const listen = await speakers(page)
      await open(page, app)
      await button(page, 'Start').click()
      await expect(page.locator('.ear').getByText('Loading…')).toBeVisible()
      await go(page)
      release()
      await page.waitForTimeout(3000)
      expect(loudest(await listen())).toBe(0)
    })
  }

  test('goes on when the page is shown again', async ({ page, app }) => {
    const listen = await speakers(page)
    const show = (state: 'hidden' | 'visible') =>
      page.evaluate(state => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
        document.dispatchEvent(new Event('visibilitychange'))
      }, state)
    await open(page, app)
    await button(page, 'Start').click()
    await loaded(page)
    await page.waitForTimeout(2800)
    await button(page, intervalIn(await listen())).click()
    await show('hidden')
    await page.waitForTimeout(2000)
    await expect(count(page)).toHaveText('1 of 20')
    await show('visible')
    await expect(count(page)).toHaveText('2 of 20')
  })
})

/** Answers without listening, by trying one after the other. */
async function guess(page: Page): Promise<string[]> {
  const wrong: string[] = []
  for (const name of await answers(page).allTextContents()) {
    await button(page, name).click()
    if ((await status(page).textContent())!.includes('Right')) return wrong
    wrong.push(name)
  }
  throw new Error('no answer was right')
}

test('ends a round with the score and what was mixed up', async ({ page, app }) => {
  await page.clock.install()
  await open(page, app)
  await button(page, 'Start').click()
  let right = 0
  let slips = 0
  for (let number = 1; number <= 20; number++) {
    await expect(count(page)).toHaveText(`${number} of 20`)
    if (number === 2) {
      await button(page, 'Show me').click()
      await expect(status(page)).toContainText(/It is an? /)
      await page.keyboard.press('Space')
      continue
    }
    const wrong = await guess(page)
    if (!wrong.length) right++
    slips += wrong.length
    await page.clock.runFor(1000)
  }
  await expect(status(page).getByRole('heading')).toHaveText(`${right} of 20`)
  const lines = await status(page).getByRole('listitem').allTextContents()
  expect(lines.length).toBeGreaterThan(0)
  expect(lines.length).toBeLessThanOrEqual(5)
  expect(slips).toBeGreaterThan(0)
  for (const line of lines) expect(line).toMatch(/^[A-Z]\w+( \w+)?, taken for [a-z ]+(2nd|3rd|4th|5th|octave|tritone): (once|\d+ times)$/)
  await button(page, 'New round').click()
  await expect(count(page)).toHaveText('1 of 20')
})

test('the page does not give the answer away', async ({ page, app }) => {
  await open(page, app)
  await button(page, 'Start').click()
  await loaded(page)
  const looks = await answers(page).evaluateAll(all => all.map(item => (item as HTMLElement).outerHTML.replace(item.textContent!, '')))
  expect(new Set(looks).size).toBe(1)
  expect(await status(page).textContent()).toBe('What interval is this?')
  expect(await page.locator('.ear').evaluate(main => main.parentElement!.querySelector('.offscreen-score')?.getAttribute('aria-hidden'))).toBe('true')
})

test.describe('settings', () => {
  test('are kept for each exercise, and changing one ends the round', async ({ page, app, isPhone }) => {
    await open(page, app)
    await page.getByLabel('Level').selectOption('3')
    await page.getByLabel('Direction').selectOption('Down')
    await button(page, 'Chords').click()
    await expect(page.getByLabel('Level')).toHaveValue('1')
    await expect(page.getByLabel('Direction')).toHaveCount(0)
    await page.getByLabel('Level').selectOption('4')
    await button(page, 'Start').click()
    await expect(answers(page)).toHaveCount(11)
    if (isPhone) await button(page, 'Change settings').click()
    await button(page, 'Intervals').click()
    await expect(button(page, 'Start')).toBeVisible()
    await page.reload()
    await expect(page.getByLabel('Level')).toHaveValue('3')
    await expect(page.getByLabel('Direction')).toHaveValue('down')
    await button(page, 'Start').click()
    await expect(answers(page)).toHaveCount(12)
  })

  test('progress is kept until forgotten', async ({ page, app }) => {
    const weights = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('tabrega-ear')!).weights))
    await open(page, app)
    await button(page, 'Start').click()
    await button(page, 'Show me').click()
    await expect.poll(weights).toEqual([8])
    await page.reload()
    await button(page, 'Forget progress').click()
    await button(page, 'Cancel').click()
    expect(await weights()).toEqual([8])
    await button(page, 'Forget progress').click()
    await button(page, 'Forget').click()
    await expect.poll(weights).toEqual([])
  })
})

test('keeps the place of the keyboard when a button goes', async ({ page, app }) => {
  await open(page, app)
  await button(page, 'Start').focus()
  await page.keyboard.press('Enter')
  await expect(status(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(answers(page).first()).toBeFocused()
  await button(page, 'Show me').focus()
  await page.keyboard.press('Enter')
  await expect(status(page)).toBeFocused()
})

test('fits the narrowest phones, with every answer in view', async ({ page, app }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await open(page, app)
  expect(await fits(page)).toBe(true)
  for (const [exercise, level] of [['Intervals', '3'], ['Chords', '4']] as const) {
    if (await button(page, 'Change settings').isVisible()) await button(page, 'Change settings').click()
    await button(page, exercise).click()
    await page.getByLabel('Level').selectOption(level)
    await button(page, 'Start').click()
    await expect(answers(page).last()).toBeInViewport({ ratio: 1 })
    expect(await fits(page)).toBe(true)
  }
})

/** Standard tuning, the highest string first. */
const OPEN = [64, 59, 55, 50, 45, 40]
const place = (page: Page, string: number, fret: number) => button(page, new RegExp(`^String ${string} \\(\\S+\\), ${fret ? `fret ${fret}` : 'open'}$`))

/** Taps a note at its lowest fret, first moving there where the whole neck does not fit. */
async function tapNote(page: Page, note: number, strings = OPEN) {
  const string = strings.findIndex(open => note >= open && note <= open + 12) + 1
  const target = place(page, string, note - strings[string - 1]!)
  if (!(await target.count())) {
    while (await button(page, 'Lower frets').isEnabled()) await button(page, 'Lower frets').click()
    while (!(await target.count())) await button(page, 'Higher frets').click()
  }
  await target.click()
}

async function beginPhrases(page: Page, app: TestApp, tuning = 'Standard') {
  await open(page, app)
  await button(page, 'Play it back').click()
  if (tuning !== 'Standard') await page.getByLabel('Tuning').selectOption(tuning)
  await button(page, 'Start').click()
  await loaded(page)
}
/** A phrase of three notes, and the rest after it. */
const PHRASE_MS = 3700

/** A microphone that hears what the test plays, or also the speakers. */
const fakeMic = (page: Page, hearsSpeakers = false) =>
  page.addInitScript(hearsSpeakers => {
    const tracks: MediaStreamTrack[] = []
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => AudioNode
    let room: { node: MediaStreamAudioDestinationNode; pitch: OscillatorNode; volume: GainNode } | null = null
    if (hearsSpeakers) {
      AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
        if (args[0] instanceof AudioDestinationNode) {
          // Another context can only be reached through a stream.
          const tap = (this.context as AudioContext).createMediaStreamDestination()
          connect.call(this, tap)
          if (room) connect.call((room.node.context as AudioContext).createMediaStreamSource(tap.stream), room.node)
        }
        return connect.apply(this, args)
      } as typeof AudioNode.prototype.connect
    }
    Object.assign(window, {
      mic: {
        live: () => tracks.filter(track => track.readyState === 'live').length,
        play(note: number | null) {
          if (!room) return
          const now = room.node.context.currentTime
          if (note !== null) room.pitch.frequency.setValueAtTime(440 * 2 ** ((note - 69) / 12), now)
          room.volume.gain.setValueAtTime(note === null ? 0 : 0.3, now)
        },
      },
    })
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext()
      const node = context.createMediaStreamDestination()
      const pitch = new OscillatorNode(context, { type: 'triangle' })
      const volume = new GainNode(context, { gain: 0 })
      connect.call(connect.call(pitch, volume), node)
      pitch.start()
      room = { node, pitch, volume }
      tracks.push(...node.stream.getTracks())
      return node.stream
    }
  }, hearsSpeakers)
interface FakeMic {
  live(): number
  play(note: number | null): void
}
const sing = (page: Page, note: number | null) => page.evaluate(note => (window as unknown as { mic: FakeMic }).mic.play(note), note)
const live = (page: Page) => page.evaluate(() => (window as unknown as { mic: FakeMic }).mic.live())

const fakeMidi = (page: Page) =>
  page.addInitScript(() => {
    const port = { id: '1', name: 'Keys', state: 'connected', onmidimessage: null as ((event: { data: Uint8Array }) => void) | null, close: () => Promise.resolve() }
    Object.assign(window, { midi: { listening: () => port.onmidimessage !== null, send: (...data: number[]) => port.onmidimessage?.({ data: Uint8Array.from(data) }) } })
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => ({ inputs: new Map([['1', port]]), onstatechange: null }) })
  })
interface FakeMidi {
  listening(): boolean
  send(...data: number[]): void
}
const keyDown = (page: Page, note: number) => page.evaluate(note => (window as unknown as { midi: FakeMidi }).midi.send(0x90, note, 80), note)
const listening = (page: Page) => page.evaluate(() => (window as unknown as { midi: FakeMidi }).midi.listening())

const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']

test.describe('play it back', () => {
  test.use({ bypassCSP: true })

  test('takes the phrase on the neck', async ({ page, app }) => {
    const listen = await speakers(page)
    await beginPhrases(page, app)
    await page.waitForTimeout(PHRASE_MS)
    const notes = melody(await listen())
    expect(notes).toHaveLength(3)
    const first = NOTES[notes[0]! % 12]!
    await expect(status(page).getByRole('heading')).toHaveText(`Play it back. It starts on ${first}.`)
    await expect(page.locator('.neck [data-string]')).toHaveText(first)
    // No two notes of the first five in a major scale are this far apart.
    const wrong = notes[0]! + (notes[0]! < 60 ? 6 : -6)
    await tapNote(page, wrong)
    await expect(status(page)).toContainText(`That is ${NOTES[wrong % 12]}. It starts on ${first}.`)
    await tapNote(page, notes[0]!)
    await expect(status(page)).toContainText('1 of 3')
    await tapNote(page, wrong)
    await expect(status(page)).toContainText(`That is ${NOTES[wrong % 12]}. Start again from ${first}.`)
    await page.waitForTimeout(PHRASE_MS)
    // Only the phrase again: the taps are silent.
    expect(melody(await listen())).toEqual(notes)
    for (const note of notes) await tapNote(page, note)
    await expect(status(page)).toContainText('Right')
    await expect(count(page)).toHaveText('2 of 20')
    expect(loudest(await listen())).toBeLessThan(0.5)
  })

  for (const [tuning, strings] of [['Bass', [43, 38, 33, 28]], ['Ukulele', [69, 64, 60, 67]]] as const) {
    test(`works on another instrument: ${tuning}`, async ({ page, app }) => {
      const listen = await speakers(page)
      await beginPhrases(page, app, tuning)
      await page.waitForTimeout(PHRASE_MS)
      const notes = melody(await listen())
      expect(notes).toHaveLength(3)
      for (const note of notes) await tapNote(page, note, [...strings])
      await expect(status(page)).toContainText('Right')
    })
  }

  test('hearing it again starts it over, at no cost', async ({ page, app }) => {
    const listen = await speakers(page)
    await beginPhrases(page, app)
    await page.waitForTimeout(PHRASE_MS)
    const notes = melody(await listen())
    await tapNote(page, notes[0]!)
    await tapNote(page, notes[1]!)
    await expect(status(page)).toContainText('2 of 3')
    await expect(page.locator('.neck [data-string]').filter({ hasText: new RegExp(`^${NOTES[notes[1]! % 12]}$`) })).toHaveCount(1)
    await button(page, 'Play again').click()
    await expect(status(page)).not.toContainText('of 3')
    await expect(page.locator('.neck [data-string]').filter({ hasText: new RegExp(`^${NOTES[notes[1]! % 12]}$`) })).toHaveCount(0)
    for (const note of notes) {
      await tapNote(page, note)
      await expect(status(page)).not.toContainText('That is')
    }
    await expect(status(page)).toContainText('Right')
  })

  test('shows the phrase in order', async ({ page, app }) => {
    const listen = await speakers(page)
    await beginPhrases(page, app)
    await page.waitForTimeout(PHRASE_MS)
    const notes = melody(await listen())
    await button(page, 'Show me').click()
    await expect(status(page)).toContainText(`It is ${notes.map(note => NOTES[note % 12]).join(', ')}.`)
    await page.waitForTimeout(PHRASE_MS)
    expect(melody(await listen())).toEqual(notes)
    await button(page, 'Next').click()
    await expect(count(page)).toHaveText('2 of 20')
  })

  test('takes the phrase from the microphone, in any octave', async ({ page, app }) => {
    await fakeMic(page)
    const listen = await speakers(page)
    await beginPhrases(page, app)
    await button(page, 'Use microphone').click()
    for (const shift of [0, 12]) {
      await expect(page.getByText('Wait for the phrase to end.')).toBeVisible()
      await expect(page.getByText('Listening.')).toBeVisible()
      const notes = melody(await listen())
      expect(notes).toHaveLength(3)
      // Down an octave, unless that is lower than a microphone hears well.
      const octave = shift && notes.every(note => note > 50) ? -12 : shift
      for (const note of notes) {
        await sing(page, note + octave)
        await page.waitForTimeout(600)
      }
      await expect(status(page)).toContainText('Right')
      await sing(page, null)
    }
    await expect(count(page)).toHaveText('3 of 20')
  })

  test('a note given at the start is no miss when it is wrong', async ({ page, app }) => {
    await page.addInitScript(() => localStorage.setItem('tabrega-ear', JSON.stringify({ settings: { exercise: 'phrases', levels: { intervals: 1, chords: 1, phrases: 1 }, direction: 'up', tuning: 'Standard' }, weights: {} })))
    const listen = await speakers(page)
    await open(page, app)
    await button(page, 'Start').click()
    await loaded(page)
    await page.waitForTimeout(PHRASE_MS)
    const notes = melody(await listen())
    await tapNote(page, notes[0]! + (notes[0]! < 60 ? 6 : -6))
    for (const note of notes) await tapNote(page, note)
    await expect(status(page)).toContainText('Right')
    await page.waitForTimeout(500)
    expect(loudest(await listen())).toBeLessThan(0.02)
    for (let number = 2; number <= 20; number++) {
      await expect(count(page)).toHaveText(`${number} of 20`)
      await button(page, 'Show me').click()
      await button(page, 'Next').click()
    }
    await expect(status(page).getByRole('heading')).toHaveText('1 of 20')
  })

  test('does not hear itself', async ({ page, app }) => {
    await fakeMic(page, true)
    const listen = await speakers(page)
    await open(page, app)
    await button(page, 'Play it back').click()
    await button(page, 'Use microphone').click()
    await expect.poll(() => live(page)).toBe(1)
    await button(page, 'Start').click()
    await loaded(page)
    await page.waitForTimeout(PHRASE_MS + 700)
    await page.keyboard.press('Space')
    await page.waitForTimeout(PHRASE_MS + 700)
    expect(melody(await listen())).toHaveLength(6)
    // Only the question itself.
    await expect(status(page)).toHaveText(/^Play it back\. It starts on [A-G][♯♭]?\.$/)
    await expect(count(page)).toHaveText('1 of 20')
  })

  test('takes overlapping MIDI keys', async ({ page, app }) => {
    await fakeMidi(page)
    const listen = await speakers(page)
    await beginPhrases(page, app)
    await button(page, 'Use MIDI keyboard').click()
    await expect(page.getByText('Listening to Keys')).toBeVisible()
    await page.waitForTimeout(PHRASE_MS)
    for (const note of melody(await listen())) await keyDown(page, note)
    await expect(status(page)).toContainText('Right')
  })
})

test('lets go of the microphone and the keyboard', async ({ page, app }) => {
  await fakeMic(page)
  await fakeMidi(page)
  await open(page, app)
  await expect(button(page, /^Use/)).toHaveCount(0)
  for (const leave of ['Chords', 'link'] as const) {
    await button(page, 'Play it back').click()
    await button(page, 'Use microphone').click()
    await button(page, 'Use MIDI keyboard').click()
    await expect.poll(() => live(page)).toBe(1)
    await expect.poll(() => listening(page)).toBe(true)
    if (leave === 'link') await page.getByRole('link', { name: 'Back to tools' }).click()
    else await button(page, leave).click()
    await expect.poll(() => live(page)).toBe(0)
    await expect.poll(() => listening(page)).toBe(false)
  }
})

test('says why there is no microphone or MIDI', async ({ page, app }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => Promise.reject(new DOMException('', 'NotAllowedError')) } })
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined })
  })
  await open(page, app)
  await button(page, 'Play it back').click()
  await button(page, 'Use microphone').click()
  await button(page, 'Use MIDI keyboard').click()
  await expect(page.getByRole('alert')).toHaveText([
    "The microphone is blocked. Allow it for this site in your browser's settings, then try again.",
    'This browser has no MIDI. Safari does not offer it. You can still tap the neck.',
  ])
})

test('phrases fit the narrowest phones', async ({ page, app }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await open(page, app)
  await button(page, 'Play it back').click()
  await button(page, 'Start').click()
  expect(await fits(page)).toBe(true)
  await expect(page.locator('.neck [data-string]')).toHaveCount(1)
  await expect(page.locator('.neck')).toBeInViewport({ ratio: 1 })
})
