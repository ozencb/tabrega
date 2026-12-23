import { expect, test } from 'vitest'
import { FRETS, neckMarks, type Layers, type Mark, type TuningId } from '../src/jam/neck.ts'
import { parseChord } from '../src/jam/theory.ts'

function marks(layers: Partial<Layers>, { chord = 'A7', next = 'D7' as string | null, tuning = 'guitar' as TuningId } = {}): Mark[] {
  return neckMarks({
    tuning, key: 9, scale: 'minor-pentatonic', chord: parseChord(chord)!, next: next === null ? null : parseChord(next),
    layers: { scale: false, chord: false, next: false, ...layers },
  })
}
const at = (all: Mark[], string: number, fret: number) => all.find(mark => mark.string === string && mark.fret === fret)
const frets = (all: Mark[], string: number) => all.filter(mark => mark.string === string).map(mark => mark.fret)

test('scale layer alone', () => {
  const all = marks({ scale: true })
  expect(frets(all, 1)).toEqual([0, 3, 5, 8, 10, 12, 15])
  expect(at(all, 1, 5)?.kind).toBe('root')
  expect(at(all, 1, 8)?.kind).toBe('scale')
  expect([...new Set(all.map(mark => mark.note))].sort((a, b) => a - b)).toEqual([0, 2, 4, 7, 9])
  expect(Math.max(...all.map(mark => mark.fret))).toBe(FRETS)
  expect(all.some(mark => mark.coming)).toBe(false)
})

test('chord notes outside the scale still show', () => {
  const all = marks({ scale: true, chord: true })
  expect(at(all, 2, 2)?.kind).toBe('chord')
  expect(at(all, 3, 5)?.kind).toBe('scale')
})

test('the root follows the chord', () => {
  const all = marks({ scale: true, chord: true }, { chord: 'D7' })
  expect(at(all, 2, 3)?.kind).toBe('root')
  expect(at(all, 1, 5)?.kind).toBe('chord')
})

test('marks where the next chord is one fret away', () => {
  const all = marks({ scale: true, chord: true, next: true })
  expect(at(all, 1, 2)).toMatchObject({ kind: 'next', coming: true })
  expect(at(all, 2, 1)).toMatchObject({ kind: 'scale', coming: true })
  expect(at(all, 2, 3)).toMatchObject({ kind: 'scale', coming: true })
  for (const note of [1, 4, 9]) expect(all.filter(mark => mark.note === note && mark.coming)).toEqual([])
})

test('the next chord shows without the other layers', () => {
  const all = marks({ next: true })
  expect(all.length).toBeGreaterThan(0)
  expect(all.every(mark => mark.kind === 'next' && mark.coming)).toBe(true)
})

test('nothing is coming without a next chord', () => {
  expect(marks({ next: true }, { next: null })).toEqual([])
})

test('all layers off gives no marks', () => {
  expect(marks({})).toEqual([])
})

test('a bass has four strings', () => {
  const all = marks({ scale: true }, { tuning: 'bass' })
  expect(at(all, 4, 5)).toMatchObject({ note: 9, kind: 'root' })
  expect(frets(all, 5)).toEqual([])
})
