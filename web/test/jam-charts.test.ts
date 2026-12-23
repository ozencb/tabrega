import { expect, test } from 'vitest'
import { circleSegments, intervalCells, keyChords, notesOutside } from '../src/jam/charts.ts'
import { parseChord, SCALES, type ScaleId } from '../src/jam/theory.ts'

const chord = (text: string) => parseChord(text)!
const pairs = (key: number, scale: ScaleId) => keyChords(key, scale).map(c => `${c.numeral} ${c.name}`)
const lit = (chords: string[], current: string) =>
  circleSegments({ key: 9, scale: 'minor-pentatonic', chords: chords.map(chord), current: chord(current), next: null })
    .filter(s => s.current).map(s => `${s.ring} ${s.index}`)

test('builds the chords of a key', () => {
  expect(pairs(0, 'major')).toEqual(['I C', 'ii Dm', 'iii Em', 'IV F', 'V G', 'vi Am', 'vii° B°'])
  expect(pairs(9, 'harmonic-minor')).toEqual(['i Am', 'ii° B°', '♭III+ C+', 'iv Dm', 'V E', '♭VI F', 'vii° G♯°'])
  expect(pairs(9, 'blues')).toEqual(['i Am', 'ii° B°', '♭III C', 'iv Dm', 'v Em', '♭VI F', '♭VII G'])
})

test('every scale in every key has seven chords', () => {
  for (const { id } of SCALES) for (let key = 0; key < 12; key++) expect(new Set(keyChords(key, id).map(c => c.root)).size).toBe(7)
})

test('finds what takes a chord out of the key', () => {
  expect(['A7', 'D7', 'E7', 'Am7'].map(name => notesOutside(chord(name), 9, 'minor-pentatonic'))).toEqual([[1], [6], [8], []])
})

test('places chords on the circle', () => {
  expect(lit(['A7'], 'A7')).toEqual(['major 3'])
  expect(lit(['Am'], 'Am')).toEqual(['minor 0'])
  expect(lit(['F#7'], 'F#7')).toEqual(['major 6'])
  expect(lit(['C', 'Cm'], 'Cm')).toEqual(['minor 9'])
})

test('marks the key, the jam and what comes next', () => {
  const all = circleSegments({ key: 9, scale: 'minor-pentatonic', chords: ['A7', 'D7'].map(chord), current: chord('A7'), next: chord('D7') })
  expect(all).toHaveLength(24)
  expect(all.filter(s => s.home).map(s => s.label)).toEqual(['C', 'Am'])
  expect(all.filter(s => s.used).map(s => s.label)).toEqual(['D', 'A'])
  expect(all.filter(s => s.next).map(s => s.label)).toEqual(['D'])
})

test('lays the chord and scale over twelve notes', () => {
  const kinds = intervalCells(chord('A7'), 9, 'minor-pentatonic').map(c => (c.chord && c.scale ? 'b' : c.chord ? 'c' : c.scale ? 's' : '-')).join('')
  expect(kinds).toBe('b--scs-b--b-')
  expect(intervalCells(chord('A7'), 9, 'minor-pentatonic')[4]).toMatchObject({ role: '3', name: 'C♯' })
})

test('a chord with no third takes the one its key gives it', () => {
  const at = (name: string, key: number, scale: ScaleId) =>
    circleSegments({ key, scale, chords: [chord(name)], current: chord(name), next: null }).filter(s => s.current).map(s => s.label)
  expect(at('E5', 4, 'phrygian')).toEqual(['Em'])
  expect(at('F5', 4, 'phrygian')).toEqual(['F'])
  expect(at('D5', 2, 'minor')).toEqual(['Dm'])
  expect(at('Asus4', 9, 'minor-pentatonic')).toEqual(['Am'])
  expect(at('E5', 9, 'major')).toEqual(['E'])
})
