import { expect, test } from 'vitest'
import { parseChord } from '../src/jam/theory.ts'
import { chordOf, nameChord, spelled, type ChordType } from '../src/tools/chords.ts'

const named = (...notes: number[]) => nameChord(notes).names.map(({ name }) => name)

test.each<[number, ChordType, string]>([
  [1, 'm', 'C♯m'], [1, '', 'D♭'], [10, '7', 'B♭7'], [8, 'm', 'G♯m'], [3, '5', 'E♭5'], [6, '', 'F♯'], [0, 'm7b5', 'Cm7♭5'], [2, '7sus4', 'D7sus4'],
])('names root %i with "%s" as %s', (root, type, name) => {
  expect(chordOf(root, type)).toEqual({ root, type, name })
})

test('spells the notes of a chord', () => {
  expect(spelled(chordOf(1, ''))).toEqual(['D♭', 'F', 'A♭'])
  expect(spelled(chordOf(0, 'add9'))).toEqual(['C', 'E', 'G', 'D'])
  expect(spelled(chordOf(0, 'sus2'))).toEqual(['C', 'D', 'G'])
})

test('names a chord by its bass note first', () => {
  expect(named(48, 52, 55)).toEqual(['C'])
  expect(named(52, 55, 60)).toEqual(['C/E'])
  expect(named(45, 48, 52, 55)).toEqual(['Am7', 'C6/A'])
  expect(named(48, 52, 55, 57)).toEqual(['C6', 'Am7/C'])
  expect(named(48, 52, 57)[0]).toBe('Am/C')
  expect(named(42, 50, 57)).toEqual(['D/F♯'])
})

test('names a chord without its fifth, and a power chord', () => {
  expect(named(48, 52, 58)[0]).toBe('C7')
  expect(named(48, 55)).toEqual(['C5'])
  expect(named(43, 48)).toEqual(['C5/G'])
})

test('leaves out the bass where the strings have none', () => {
  expect(nameChord([60, 65, 69], false).names.map(({ name }) => name)).toEqual(['F'])
  expect(nameChord([60, 64, 67, 69], false).names.map(({ name }) => name)).toEqual(['Am7', 'C6'])
})

test('names symmetrical chords from each of their notes', () => {
  expect(named(48, 52, 56)).toHaveLength(3)
  expect(named(48, 51, 54, 57)).toHaveLength(4)
})

test('gives only the notes where no name fits', () => {
  expect(nameChord([48, 49, 50])).toMatchObject({ names: [], notes: ['C', 'C♯', 'D'] })
  expect(nameChord([48, 52])).toEqual({ names: [], notes: ['C', 'E'] })
  expect(nameChord([48])).toEqual({ names: [], notes: ['C'] })
  expect(nameChord([])).toEqual({ names: [], notes: [] })
})

test('order and octaves make no difference', () => {
  expect(nameChord([64, 55, 48, 60, 52])).toEqual(nameChord([48, 52, 55]))
})

test('jams take the same chords as before', () => {
  for (const name of ['Cdim', 'Caug', 'Csus2', 'Cadd9', 'C7sus4']) expect(parseChord(name), name).toBeNull()
})
