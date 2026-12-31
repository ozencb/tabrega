import { expect, test } from 'vitest'
import { NewNote } from '../src/tools/new-note.ts'
import { frequency } from '../src/tools/tuning.ts'

/** Reads every 50 ms. Gives the notes that came out, with the time of each. */
function listen(...parts: [note: number | null, ms: number][]): [number, number][] {
  const notes = new NewNote()
  const heard: [number, number][] = []
  let now = 0
  for (const [note, ms] of parts) {
    for (const end = now + ms; now < end; now += 50) {
      const given = notes.add(note === null ? null : frequency(note), now)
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

test('gives a note again after another one or silence', () => {
  expect(listen([45, 500], [47, 500], [45, 500]).map(([note]) => note)).toEqual([45, 47, 45])
  expect(listen([45, 500], [null, 250], [45, 500]).map(([note]) => note)).toEqual([45, 45])
})

test('a ringing note that flickers is not new', () => {
  expect(listen([45, 500], [null, 50], [45, 500])).toHaveLength(1)
  expect(listen([45, 500], [47, 50], [45, 500])).toHaveLength(1)
  expect(listen([45, 500], [null, 100], [46.5, 50], [null, 50], [45, 500])).toHaveLength(1)
})

test('a note that has begun can be left out', () => {
  const notes = new NewNote()
  notes.add(frequency(45), 0)
  notes.skip()
  expect(notes.add(frequency(45), 200)).toBeNull()
  notes.add(frequency(47), 250)
  expect(notes.add(frequency(47), 400)).toBe(47)
  notes.add(null, 450)
  notes.skip()
  notes.add(frequency(45), 500)
  expect(notes.add(frequency(45), 650)).toBe(45)
})
