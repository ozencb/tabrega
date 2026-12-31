import { expect, test } from 'vitest'
import { NewNote } from '../src/tools/new-note.ts'
import { hearNote, WINDOW } from '../src/tools/pitch.ts'
import { frequency } from '../src/tools/tuning.ts'

const RATE = 48000
const LEVELS = [0.6, 1, 0.7, 0.5, 0.35, 0.25, 0.18, 0.12]

interface Pluck {
  note: number
  at: number
  /** How long until it has faded to a third, in seconds. */
  fade?: number
  loud?: number
}

/** Strings that ring over each other, a few cents off and a little inharmonic, as real ones are. */
function strings(plucks: Pluck[], seconds: number): Float32Array {
  const sound = new Float32Array(seconds * RATE)
  plucks.forEach(({ note, at, fade = 1.5, loud = 0.1 }, index) => {
    const hz = frequency(note + (index % 2 ? 0.03 : -0.04))
    LEVELS.forEach((level, order) => {
      const k = order + 1
      const step = (2 * Math.PI * hz * k * Math.sqrt(1 + 0.00005 * k * k)) / RATE
      const start = Math.round(at * RATE)
      for (let i = start; i < sound.length; i++) {
        const time = (i - start) / RATE
        sound[i]! += loud * level * Math.min(1, time / 0.005) * Math.exp((-time * (1 + order * 0.2)) / fade) * Math.sin(step * (i - start) + order)
      }
    })
  })
  return sound
}

/** What the quiz makes of a recording, read every 50 ms. */
function listen(sound: Float32Array): { note: number; at: number }[] {
  const notes = new NewNote()
  const heard: { note: number; at: number }[] = []
  for (let end = WINDOW; end <= sound.length; end += RATE / 20) {
    const at = end / RATE
    const note = notes.add(hearNote(sound.subarray(end - WINDOW, end), RATE), at * 1000)
    if (note !== null) heard.push({ note, at })
  }
  return heard
}

/** Neighbouring strings, and further intervals either way. */
const PAIRS = [[45, 50], [50, 45], [64, 59], [40, 45], [55, 59], [48, 55], [50, 59], [52, 60], [57, 45], [47, 64], [33, 38], [67, 64]] as const

test.each(PAIRS.flatMap(([first, second]) => [1, 2].map(gap => [first, second, gap] as const)))('hears only %i and then %i while the first rings on, %i s later', (first, second, gap) => {
  const heard = listen(strings([{ note: first, at: 0.2 }, { note: second, at: 0.2 + gap }], gap + 2.7)).map(({ note }) => note)
  expect([[first], [first, second]]).toContainEqual(heard)
})

test('cannot tell an octave above a ringing note from that note played again, but hears no third one', () => {
  const heard = listen(strings([{ note: 45, at: 0.2 }, { note: 57, at: 1.7 }], 4.5)).map(({ note }) => note)
  expect(heard.filter(note => note !== 45 && note !== 57)).toEqual([])
})

test.each([[45, 50], [64, 59], [48, 55], [45, 57]])('hears %i and then %i when the first has faded', (first, second) => {
  const heard = listen(strings([{ note: first, at: 0.2, fade: 0.4 }, { note: second, at: 2.2 }], 3.2))
  expect(heard.map(({ note }) => note)).toEqual([first, second])
})

test('a knock does not make a ringing note new', () => {
  for (const ms of [50, 100, 200, 400]) {
    const sound = strings([{ note: 45, at: 0.2 }], 2.8)
    let seed = 1
    for (let i = RATE * 1.5; i < RATE * (1.5 + ms / 1000); i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      sound[i]! += (seed / 2 ** 32 - 0.5) * 0.6
    }
    expect(listen(sound).map(({ note }) => note), `${ms} ms`).toEqual([45])
  }
})

test('a note played again while it rings is new', () => {
  const heard = listen(strings([{ note: 45, at: 0.2 }, { note: 45, at: 3, loud: 0.12 }], 5))
  expect(heard.map(({ note }) => note)).toEqual([45, 45])
})
