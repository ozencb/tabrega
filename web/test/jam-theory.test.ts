import { expect, test } from 'vitest'
import { chordNotes, keyName, moveChord, noteName, parseChord, role, SCALES, scaleNotes, type Quality } from '../src/jam/theory.ts'

const QUALITIES: Quality[] = ['', 'm', '5', '6', 'm6', '7', 'maj7', 'm7', 'm7b5', 'dim7', 'sus4', '9', 'm9']
const chord = (text: string) => parseChord(text)!

test.each([
  ['A7', 9, '7'], ['am7', 9, 'm7'], [' Bbmin7 ', 10, 'm7'], ['bb', 10, ''], ['b', 11, ''], ['F#ø', 6, 'm7b5'], ['CM7', 0, 'maj7'],
  ['Cm7', 0, 'm7'], ['Dsus', 2, 'sus4'], ['E-9', 4, 'm9'], ['Bdim7', 11, 'dim7'], ['E♭maj7', 3, 'maj7'],
])('reads %s', (text, root, quality) => expect(parseChord(text)).toMatchObject({ root, quality }))

test.each(['', ' ', 'H7', 'C/G', 'N.C.', 'A7b13', 'Am7x', 'A 7', '<b>'])('refuses %j', text => expect(parseChord(text)).toBeNull())

test('reads its own names back', () => {
  for (const quality of QUALITIES) {
    const first = chord(`Bb${quality}`)
    expect(parseChord(first.name)).toEqual(first)
  }
  expect(chord('bbM7').name).toBe('B♭maj7')
})

test('knows the notes of chords and scales', () => {
  expect(chordNotes(chord('A7'))).toEqual([9, 1, 4, 7])
  expect(chordNotes(chord('Bm7b5'))).toEqual([11, 2, 5, 9])
  expect(chordNotes(chord('E5'))).toEqual([4, 11])
  expect(scaleNotes(9, 'minor-pentatonic')).toEqual([9, 0, 2, 4, 7])
  expect(scaleNotes(4, 'phrygian')).toEqual([4, 5, 7, 9, 11, 0, 2])
})

test('spells notes for the key', () => {
  expect(noteName(3, 0, 'minor', null)).toBe('E♭')
  expect(noteName(3, 4, 'major', null)).toBe('D♯')
  expect(noteName(10, 5, 'major', null)).toBe('B♭')
  expect(noteName(3, 9, 'blues', null)).toBe('E♭')
  expect(keyName(10, 'minor-pentatonic')).toBe('B♭')
  expect(keyName(6, 'minor')).toBe('F♯')
})

test('spells chord notes from the chord', () => {
  expect(noteName(6, 9, 'minor-pentatonic', chord('D7'))).toBe('F♯')
  expect(noteName(1, 2, 'minor', chord('A7'))).toBe('C♯')
})

test('never gives one note two names', () => {
  for (let key = 0; key < 12; key++) {
    for (const { id } of SCALES) {
      for (const quality of QUALITIES) {
        const over = moveChord(chord(`C${quality}`), key, key, id)
        const names = Array.from({ length: 12 }, (_, note) => noteName(note, key, id, over))
        expect(new Set(names).size, `${key} ${id} ${quality}: ${names}`).toBe(12)
        for (const name of names) expect(name).toMatch(/^[A-G][♭♯]?$/)
      }
    }
  }
})

test('moves chords', () => {
  expect(moveChord(chord('D7'), 3, 0, 'minor-pentatonic').name).toBe('F7')
  expect(moveChord(chord('E7'), 1, 10, 'minor-pentatonic').name).toBe('F7')
  expect(moveChord(chord('A'), 1, 10, 'minor-pentatonic').name).toBe('B♭')
  expect(moveChord(chord('C'), -1, 11, 'major').name).toBe('B')
})

test('names roles', () => {
  expect([role(1, 9), role(7, 9), role(9, 9), role(0, 9)]).toEqual(['3', '♭7', 'R', '♭3'])
})
