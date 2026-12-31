import { expect, test } from 'vitest'
import { guessRhythm, type Length, type Signature, type Step } from '../src/paste/rhythm.ts'

const FOUR: Signature = { beats: 4, unit: 4 }
const columnsOf = (bar: string) => [...bar].flatMap((character, column) => (character === '-' ? [] : [column]))
const ticks = ({ duration, dotted, triplet }: Length) => ((3840 / duration) * (dotted ? 3 : 2)) / 2 / (triplet ? 1.5 : 1)
const total = (bar: Step[]) => bar.flatMap(step => step.lengths).reduce((sum, length) => sum + ticks(length), 0)
const show = (bar: Step[]) =>
  bar
    .map(({ event, lengths }) => (event === null ? 'r' : '') + lengths.map(length => `${length.duration}${length.dotted ? '.' : ''}${length.triplet ? 't' : ''}`).join('+'))
    .join(' ')
const guess = (bar: string, signature = FOUR) => guessRhythm(columnsOf(bar), bar.length, signature).map(show)

test.each([
  ['-0---2---3---5---', '4 4 4 4'],
  ['0---2---3---5---', '4 4 4 4'],
  ['--0--2--3--5--', '4 4 4 4'],
  ['---0---2---3---5---', '4 4 4 4'],
  ['-0---2---3---5--', '4 4 4 4'],
  ['-0---2---3---5----', '4 4 4 4'],
  ['--0---0---0---0-', '4 4 4 4'],
  ['---0---0---0---0-', '4 4 4 4'],
  ['--0-------0-----', '2 2'],
  ['--0---0---0---0---0---0---0---0', '8 8 8 8 8 8 8 8'],
  ['-0-2-3-5-0-2-3-5-', '8 8 8 8 8 8 8 8'],
  ['-0---0-0-0---0-0-', '4 8 8 4 8 8'],
  ['-0-----2-3---5---', '4. 8 4 4'],
  ['----0---2---3---', 'r4 4 4 4'],
  ['-0--0--0--0--0--0--0--0--0--0--0--0--', Array(12).fill('8t').join(' ')],
  // Triplets are grouped by beat, so the second and fifth notes are tied.
  ['-0--2--3--0--2--3--', '4t 8t+8t 4t 4t 8t+8t 4t'],
  ['-0--------------', '1'],
  ['0----2----------', '4+16 2+8.'],
])('%s in 4/4 is %s', (bar, expected) => {
  expect(guess(bar)).toEqual([expected])
})

test('follows the time signature', () => {
  expect(guess('-0-0-0-0-0-0-', { beats: 3, unit: 4 })).toEqual(['8 8 8 8 8 8'])
  expect(guess('-0-0-0-0-0-0-', { beats: 6, unit: 8 })).toEqual(['8 8 8 8 8 8'])
  expect(guess('-0-------', { beats: 6, unit: 8 })).toEqual(['2.'])
})

test('fills a bar without notes with rests', () => {
  expect(guess('----')).toEqual(['r1'])
  expect(guess('----', { beats: 5, unit: 4 })).toEqual(['r1+4'])
  expect(guess('----', { beats: 7, unit: 8 })).toEqual(['r2.+8'])
})

test('uses finer notes, then more bars, when there are many', () => {
  const [bar, ...others] = guessRhythm(Array.from({ length: 20 }, (_, index) => index), 20, FOUR)
  expect([others.length, total(bar!), bar!.map(step => step.event)]).toEqual([0, 3840, Array.from({ length: 20 }, (_, index) => index)])
  const bars = guessRhythm(Array.from({ length: 70 }, (_, index) => index), 70, FOUR)
  expect(bars).toHaveLength(2)
  expect(bars.map(total)).toEqual([3840, 3840])
  expect(bars.flat().map(step => step.event)).toEqual(Array.from({ length: 70 }, (_, index) => index))
})

test('every bar adds up and keeps every note', () => {
  let seed = 7
  const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below
  const signatures = [[2, 4], [3, 4], [4, 4], [5, 4], [3, 8], [6, 8], [7, 8], [9, 8], [12, 8]]
  for (let round = 0; round < 2000; round++) {
    const [beats, unit] = signatures[round % 9]!
    const width = 1 + random(90)
    const chance = 1 + random(12)
    const columns = Array.from({ length: width }, (_, column) => column).filter(() => random(chance) === 0)
    const bars = guessRhythm(columns, width, { beats: beats!, unit: unit! })
    for (const bar of bars) expect(total(bar)).toBeCloseTo((beats! * 3840) / unit!, 6)
    expect(bars.flat().flatMap(step => step.event ?? [])).toEqual(columns.map((_, index) => index))
    if (unit === 8) expect(bars.flat().flatMap(step => step.lengths).some(length => length.triplet)).toBe(false)
  }
})
