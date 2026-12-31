import { expect, test } from 'vitest'
import { pitch, TUNINGS } from '../src/editor/tunings.ts'
import { CHORD_TYPES } from '../src/tools/chords.ts'
import { DEFAULT_EAR } from '../src/tools/ear-settings.ts'
import { answersOf, chordNotes, INTERVALS, LEVELS, makeQuestion, mixUps, PhraseCheck, weightName, type EarQuestion, type EarSettings, type Exercise } from '../src/tools/ear.ts'
import { seeded } from './seeded.ts'

const MAJOR = [0, 2, 4, 5, 7, 9, 11]

const at = (exercise: Exercise, level: number, more: Partial<EarSettings> = {}): EarSettings => ({
  ...DEFAULT_EAR, exercise, levels: { ...DEFAULT_EAR.levels, [exercise]: level }, ...more,
})
function many<K extends Exercise>(kind: K, settings: EarSettings, count: number): Extract<EarQuestion, { kind: K }>[] {
  const random = seeded(1)
  return Array.from({ length: count }, () => {
    const question = makeQuestion(settings, {}, random)
    if (question.kind !== kind) throw new Error(question.kind)
    return question as Extract<EarQuestion, { kind: K }>
  })
}

test('every level adds to the one before', () => {
  const one = [2, 4, 5, 7, 12]
  const two = [1, 2, 3, 4, 5, 7, 9, 12]
  expect(LEVELS.intervals).toEqual([one, two, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]])
  expect(LEVELS.chords.map(types => types.toSorted())).toEqual(
    [
      ['', 'm'],
      ['', 'm', '7', 'maj7', 'm7'],
      ['', 'm', '7', 'maj7', 'm7', 'sus2', 'sus4', 'dim', 'aug'],
      ['', 'm', '7', 'maj7', 'm7', 'sus2', 'sus4', 'dim', 'aug', 'dim7', 'm7b5'],
    ].map(types => types.toSorted()),
  )
  expect(LEVELS.phrases).toEqual([
    { notes: 3, from: [0, 2, 4, 5, 7] },
    { notes: 4, from: MAJOR },
    { notes: 5, from: MAJOR },
    { notes: 5, from: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  ])
})

test('asks for everything a level has, and nothing else', () => {
  for (const exercise of ['intervals', 'chords'] as const) {
    for (const index of LEVELS[exercise].keys()) {
      const settings = at(exercise, index + 1)
      expect(answersOf(settings)).toHaveLength(LEVELS[exercise][index]!.length)
      const asked = new Set(many(exercise, settings, 2000).map(({ answer }) => answer))
      expect([...asked].sort()).toEqual(answersOf(settings).toSorted())
    }
  }
  expect(answersOf(at('intervals', 1))).toEqual(['Major 2nd', 'Major 3rd', 'Perfect 4th', 'Perfect 5th', 'Octave'])
  expect(answersOf(at('phrases', 1))).toEqual([])
})

test('intervals start between E2 and E4, in the chosen direction', () => {
  const lows = new Set(many('intervals', at('intervals', 3), 2000).map(({ low }) => low))
  expect([Math.min(...lows), Math.max(...lows), lows.size]).toEqual([40, 64, 25])
  for (const direction of ['up', 'down', 'together'] as const) {
    expect(new Set(many('intervals', at('intervals', 1, { direction }), 50).map(question => question.direction))).toEqual(new Set([direction]))
  }
  expect(new Set(many('intervals', at('intervals', 1, { direction: 'mix' }), 200).map(question => question.direction))).toEqual(new Set(['up', 'down', 'together']))
})

test('chords have every note, with the root lowest, on any root', () => {
  expect(new Set(many('chords', at('chords', 1), 1000).map(({ root }) => root)).size).toBe(12)
  for (const type of LEVELS.chords.at(-1)!) {
    const { steps } = CHORD_TYPES.find(({ id }) => id === type)!
    for (let root = 0; root < 12; root++) {
      const notes = chordNotes(root, type)
      expect(Math.min(...notes) % 12, `${root} ${type}`).toBe(root)
      expect([...new Set(notes.map(note => (note - root) % 12))].sort(), `${root} ${type}`).toEqual([...steps].sort())
    }
  }
})

test.each(TUNINGS)('phrases can be played on the neck: %s', (tuning, names) => {
  const strings = names.map(pitch)
  const fits = (notes: number[]) => Array.from({ length: 12 }, (_, root) => root).some(root => notes.every(note => MAJOR.includes((note - root + 12) % 12)))
  LEVELS.phrases.forEach(({ notes: count }, index) => {
    const phrases = many('phrases', at('phrases', index + 1, { tuning }), 500).map(({ notes }) => notes)
    for (const notes of phrases) {
      expect(notes).toHaveLength(count)
      expect(new Set(notes).size).toBe(count)
      for (const [at, note] of notes.entries()) {
        if (at) expect(Math.abs(note - notes[at - 1]!)).toBeLessThan(12)
        expect(strings.some(open => note >= open && note <= open + 12), `${note}`).toBe(true)
      }
      if (index === 0) expect(Math.max(...notes) - Math.min(...notes)).toBeLessThanOrEqual(7)
      if (index < 3) expect(fits(notes), notes.join()).toBe(true)
    }
    if (index === 3) expect(phrases.some(notes => !fits(notes))).toBe(true)
  })
})

test('asks for what was missed more often', () => {
  const random = seeded(2)
  const settings = at('intervals', 3)
  const weights = Object.fromEntries(answersOf(settings).map(answer => [`intervals ${answer}`, answer === 'Tritone' ? 8 : 1]))
  const asked = Array.from({ length: 20_000 }, () => weightName(makeQuestion(settings, weights, random)))
  const weak = asked.filter(name => name === 'intervals Tritone').length
  const ratio = weak / ((asked.length - weak) / 11)
  expect(ratio).toBeGreaterThan(8 * 0.85)
  expect(ratio).toBeLessThan(8 * 1.15)
  expect(weightName(makeQuestion(at('phrases', 1), {}, random))).toBeNull()
})

test('sums up what was mixed up, the most frequent first', () => {
  const wrong = [
    { asked: 'Octave', taken: 'Perfect 5th' },
    ...Array.from({ length: 3 }, () => ({ asked: 'Minor 3rd', taken: 'Major 3rd' })),
    ...Array.from({ length: 2 }, () => ({ asked: 'm7', taken: 'minor (m)' })),
  ]
  expect(mixUps(wrong)).toEqual(['Minor 3rd, taken for major 3rd: 3 times', 'm7, taken for minor (m): 2 times', 'Octave, taken for perfect 5th: once'])
  expect(mixUps([])).toEqual([])
  expect(mixUps(INTERVALS.map(({ name }) => ({ asked: 'Tritone', taken: name })))).toHaveLength(5)
})

test('checks a phrase in the octave it is begun in', () => {
  const play = (...notes: number[]) => {
    const check = new PhraseCheck([60, 64, 62])
    return notes.map(note => check.add(note))
  }
  expect(play(60, 64, 62)).toEqual(['more', 'more', 'done'])
  expect(play(48, 52, 50)).toEqual(['more', 'more', 'done'])
  expect(play(84, 88, 86)).toEqual(['more', 'more', 'done'])
  expect(play(60, 52)).toEqual(['more', 'wrong'])
  expect(play(61)).toEqual(['wrong'])
  expect(play(60, 65, 64)).toEqual(['more', 'wrong', 'wrong'])
  expect(play(60, 65, 48, 52, 50)).toEqual(['more', 'wrong', 'more', 'more', 'done'])
  // One more note does not undo a phrase that is over.
  expect(play(60, 64, 62, 63, 60)).toEqual(['more', 'more', 'done', 'done', 'done'])
  const check = new PhraseCheck([60, 64, 62])
  check.add(60)
  check.add(64)
  expect(check.count).toBe(2)
  check.add(60)
  expect(check.count).toBe(0)
})
