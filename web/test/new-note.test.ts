import { expect, test } from 'vitest'
import { NewNote } from '../src/tools/new-note.ts'
import { frequency } from '../src/tools/tuning.ts'

type Part = [note: number | null | 'unclear', ms: number, level?: number]

/** Reads every 50 ms. Gives the notes that came out, with the time of each. */
function listen(...parts: Part[]): [number, number][] {
  const notes = new NewNote()
  const heard: [number, number][] = []
  let now = 0
  for (const [note, ms, level = note === null ? 0 : 0.1] of parts) {
    for (const end = now + ms; now < end; now += 50) {
      const given = notes.add({ hz: typeof note === 'number' ? frequency(note) : null, level }, now)
      if (given !== null) heard.push([given, now])
    }
  }
  return heard
}

test('gives a note once it has held, and only once', () => {
  expect(listen([45, 5000])).toEqual([[45, 150]])
  expect(listen([45, 150])).toEqual([])
  expect(listen([45, 100], [47, 100], [45, 100])).toEqual([])
})

test('leaves out what is between two notes', () => {
  expect(listen([45.45, 1000])).toEqual([])
  expect(listen([45.35, 1000])).toEqual([[45, 150]])
})

test('gives a note again after silence, or when it gets louder', () => {
  expect(listen([45, 500], [null, 250], [45, 500]).map(([note]) => note)).toEqual([45, 45])
  expect(listen([45, 500], [45, 500, 0.04], [45, 500, 0.1]).map(([note]) => note)).toEqual([45, 45])
})

test('a ringing note is not new when another one or a noise ends', () => {
  expect(listen([45, 500], [47, 500, 0.12], [45, 500, 0.09]).map(([note]) => note)).toEqual([45, 47])
  expect(listen([45, 500], ['unclear', 1000, 0.3], [45, 500, 0.08])).toHaveLength(1)
})

test('a note that has begun can be left out', () => {
  const notes = new NewNote()
  const add = (note: number, now: number, level = 0.1) => notes.add({ hz: frequency(note), level }, now)
  add(45, 0, 0.03)
  notes.skip(0)
  for (const now of [50, 100, 150, 200, 500]) expect(add(45, now)).toBeNull()
  add(47, 550)
  expect(add(47, 700)).toBe(47)
})

test('a note too early to be an answer is left out, until it is played again', () => {
  const notes = new NewNote()
  const add = (note: number, now: number, level = 0.1) => notes.add({ hz: frequency(note), level }, now)
  notes.skip(1000)
  for (const now of [1100, 1250, 1400, 1600]) expect(add(45, now)).toBeNull()
  expect(add(45, 1700, 0.25)).toBe(45)
  notes.skip(3000)
  add(47, 3150)
  expect(add(47, 3300)).toBe(47)
})
