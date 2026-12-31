import { expect, test } from 'vitest'
import { pitch, TUNINGS } from '../src/editor/tunings.ts'
import { canDropFifth, CHORD_TYPES, nameChord, type ChordType } from '../src/tools/chords.ts'
import { fingersFor, findShapes, shapeNotes, shapeText } from '../src/tools/shapes.ts'

const stringsOf = (name: string) => TUNINGS.find(([other]) => other === name)![1].map(pitch)
const texts = (tuning: string, root: number, type: ChordType) => findShapes(stringsOf(tuning), root, type).map(shapeText)

test.each<[number, ChordType, string]>([
  [0, '', 'x32010'], [9, '', 'x02220'], [7, '', '320003'], [4, '', '022100'], [2, '', 'xx0232'], [5, '', '133211'], [10, '', 'x13331'],
  [9, 'm', 'x02210'], [4, 'm', '022000'], [2, 'm', 'xx0231'], [11, 'm', 'x24432'], [6, 'm', '244222'],
  [4, '7', '020100'], [9, '7', 'x02020'], [11, '7', 'x21202'], [0, '7', 'x32310'], [7, '7', '320001'],
  [2, 'm7', 'xx0211'], [4, '5', '022xxx'], [0, 'add9', 'x32030'], [1, 'm', 'x46654'], [8, '', '466544'],
])('the usual guitar shape comes first: %i%s %s', (root, type, shape) => {
  expect(texts('Standard', root, type)[0]).toBe(shape)
})

test('other usual shapes are near the front', () => {
  expect(texts('Standard', 0, 'm').slice(0, 3)).toContain('x35543')
  expect(texts('Standard', 5, 'maj7').slice(0, 3)).toContain('xx3210')
})

test.each<[string, number, ChordType, string]>([
  ['7 strings', 0, '', 'xx32010'], ['7 strings', 2, '', 'xxx0232'], ['7 strings', 7, '', 'x320003'], ['7 strings', 9, 'm', 'xx02210'],
  ['Drop D', 2, '', '000232'], ['Drop D', 0, '', 'x32010'], ['Open G', 7, '', 'x00000'], ['Open D', 2, '', '000000'], ['Half step down', 3, '', '022100'],
])('the usual shape comes first in %s: %i%s %s', (tuning, root, type, shape) => {
  expect(texts(tuning, root, type)[0]).toBe(shape)
})

test.each<[number, ChordType, string]>([
  [0, '', '0003'], [7, '', '0232'], [5, '', '2010'], [9, 'm', '2000'], [9, '', '2100'], [2, '', '2220'], [7, '7', '0212'],
])('the usual ukulele shape comes first: %i%s %s', (root, type, shape) => {
  expect(texts('Ukulele', root, type)[0]).toBe(shape)
})

test.each(TUNINGS)('every shape can be played and is the chord: %s', (_, names) => {
  const strings = names.map(pitch)
  // One list, as an expectation for each of so many shapes would take seconds.
  const wrong: string[] = []
  for (const type of CHORD_TYPES) {
    for (let root = 0; root < 12; root++) {
      const shapes = findShapes(strings, root, type.id)
      if (shapes.length < 1 || shapes.length > 12) wrong.push(`${root}${type.id}: ${shapes.length} shapes`)
      const wanted = type.steps.map(step => (root + step) % 12)
      shapes.forEach((shape, index) => {
        const sounding = shapeNotes(strings, shape)
        const missing = wanted.filter(note => !sounding.some(other => other % 12 === note))
        const pressed = shape.flatMap(fret => fret || [])
        const rules: Record<string, boolean> = {
          'has another note': sounding.every(note => wanted.includes(note % 12)),
          'misses a note': !missing.length || (canDropFifth(type) && missing.join() === String((root + 7) % 12)),
          'takes too many fingers': fingersFor(shape) <= 4,
          'is too wide': !pressed.length || Math.max(...pressed) - Math.min(...pressed) < 4,
          'is too high': pressed.every(fret => fret <= 15),
          'is part of a better one': !shapes.slice(0, index).some(better => shape.every((fret, string) => fret === null || fret === better[string])),
          'has another name': nameChord(sounding).names.some(name => name.root === root && name.type === type.id),
        }
        for (const [rule, holds] of Object.entries(rules)) if (!holds) wrong.push(`${root}${type.id} ${shapeText(shape)} ${rule}`)
      })
    }
  }
  expect(wrong).toEqual([])
})

test('writes a shape from the lowest string, and counts its fingers', () => {
  expect(shapeText([10, 7, 7, 7, 9, 10])).toBe('(10)9777(10)')
  expect(shapeText([0, 1, 0, 2, 3, null])).toBe('x32010')
  expect(fingersFor([1, 1, 2, 3, 3, 1])).toBe(4)
  expect(fingersFor([0, 2, 2, 2, 0, null])).toBe(1)
  expect(fingersFor([2, 0, 2, 2, null, null])).toBe(3)
  expect(fingersFor([0, 0, 0, 0, 0, 0])).toBe(0)
})
