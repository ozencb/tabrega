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
