import { expect, test } from 'vitest'
import { checkJam, chordAt, moveJam, nextChord, parseBar, resolveBars, type Jam } from '../src/jam/chart.ts'

const blues: Jam = {
  title: 'Slow blues in A', key: 9, scale: 'minor-pentatonic', style: 'shuffle', tempo: 80,
  bars: [['A7'], ['D7'], ['A7'], [], ['D7'], [], ['A7'], [], ['E7'], ['D7'], ['A7'], ['E7']],
}
const barsOf = (bars: string[][]) => resolveBars({ ...blues, bars })

test('empty bars repeat the chord before', () => {
  expect(resolveBars(blues).map(bar => bar.map(({ name }) => name).join(' ')).join(' ')).toBe('A7 D7 A7 A7 D7 D7 A7 A7 E7 D7 A7 E7')
  expect(barsOf([['Dm7', 'G7'], []])[1]!.map(({ name }) => name)).toEqual(['G7'])
})

test('finds the next change', () => {
  expect(nextChord(resolveBars(blues), 2, 0)).toMatchObject({ chord: { name: 'D7' }, beats: 8 })
  expect(nextChord(resolveBars(blues), 11, 3)).toMatchObject({ chord: { name: 'A7' }, beats: 1 })
})

test('two chords share a bar', () => {
  const bars = barsOf([['Dm7', 'G7'], ['Cmaj7']])
  expect([0, 1, 2, 3].map(beat => chordAt(bars, 0, beat).name)).toEqual(['Dm7', 'Dm7', 'G7', 'G7'])
  expect(nextChord(bars, 0, 1)).toMatchObject({ chord: { name: 'G7' }, beats: 1 })
  expect(nextChord(bars, 0, 2)).toMatchObject({ chord: { name: 'Cmaj7' }, beats: 2 })
})

test('one chord never changes', () => {
  expect(nextChord(barsOf([['Dm7'], []]), 0, 0)).toBeNull()
  expect(nextChord(barsOf([['Dm7', 'Dmin7']]), 0, 0)).toBeNull()
})

test('moves to another key and back', () => {
  const inC = moveJam(blues, 0)
  expect(inC).toMatchObject({ key: 0, title: 'Slow blues in A' })
  expect(inC.bars).toEqual([['C7'], ['F7'], ['C7'], [], ['F7'], [], ['C7'], [], ['G7'], ['F7'], ['C7'], ['G7']])
  expect(moveJam(inC, 9)).toEqual(blues)
})

test('accepts a chart and keeps only what it knows', () => {
  expect(checkJam({ ...blues, extra: 1 })).toEqual(blues)
  expect(checkJam({ ...blues, bars: Array(64).fill(['A7']) })).not.toBeNull()
})

test.each<[string, unknown]>([
  ['no bars', { ...blues, bars: [] }],
  ['too many bars', { ...blues, bars: Array(65).fill(['A7']) }],
  ['three chords in a bar', { ...blues, bars: [['A', 'B', 'C']] }],
  ['an empty first bar', { ...blues, bars: [[], ['A7']] }],
  ['slow', { ...blues, tempo: 39 }],
  ['fast', { ...blues, tempo: 241 }],
  ['no tempo', { ...blues, tempo: NaN }],
  ['half a beat', { ...blues, tempo: 80.5 }],
  ['a key that is not there', { ...blues, key: 12 }],
  ['an unknown scale', { ...blues, scale: 'x' }],
  ['a scale from the prototype', { ...blues, scale: 'toString' }],
  ['an unknown style', { ...blues, style: 'polka' }],
  ['an unknown chord', { ...blues, bars: [['C/G']] }],
  ['a chord that is not text', { ...blues, bars: [[7]] }],
  ['a bar that is not a list', { ...blues, bars: ['A7'] }],
  ['no title', { ...blues, title: ' ' }],
  ['a long title', { ...blues, title: 'a'.repeat(201) }],
  ['nothing', null],
  ['a list', []],
])('refuses %s', (_, value) => expect(checkJam(value)).toBeNull())

test('reads a bar as typed', () => {
  expect(parseBar(' Dm7  G7 ')).toEqual(['Dm7', 'G7'])
  expect(parseBar('bbmin7')).toEqual(['B♭m7'])
  expect(parseBar('  ')).toEqual([])
  expect(parseBar('A B C')).toEqual({ problem: 'A bar can hold two chords.' })
  expect(parseBar('A C/G')).toEqual({
    problem: '"C/G" is not a chord Tabrega knows. Try A, Am, A5, A6, Am6, A7, Amaj7, Am7, Am7b5, Adim7, Asus4, A9 or Am9.',
  })
})
