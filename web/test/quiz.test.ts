import { expect, test } from 'vitest'
import { pitch, TUNINGS } from '../src/editor/tunings.ts'
import { nextWeight, pickQuestion, questionsFor, RANGES, weightKey, type Question } from '../src/tools/quiz.ts'
import { DEFAULT_QUIZ } from '../src/tools/quiz-settings.ts'

/** Chance that is the same on every run. */
function seeded(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

const tuningOf = (name: string) => TUNINGS.find(([other]) => other === name)![1].map(pitch)
const STANDARD = tuningOf('Standard')
const NATURAL = [0, 2, 4, 5, 7, 9, 11]
const even = () => 1

test('every choice of settings leaves questions that can be answered within it', () => {
  for (const [tuning, names] of TUNINGS) {
    const strings = names.map(pitch)
    for (const { name: range, from, to } of RANGES) {
      for (const string of strings.keys()) {
        for (const accidentals of [false, true]) {
          for (const mode of ['find', 'name'] as const) {
            const questions = questionsFor(strings, { mode, tuning, range, strings: [string + 1], accidentals })
            expect(questions.length, `${tuning} ${range} ${string}`).toBeGreaterThan(0)
            for (const question of questions) {
              expect(question.string).toBe(string + 1)
              expect(question.frets.length).toBeGreaterThan(0)
              for (const fret of question.frets) {
                expect(fret).toBeGreaterThanOrEqual(from)
                expect(fret).toBeLessThanOrEqual(to)
                expect((strings[string]! + fret) % 12).toBe(question.note)
              }
              if (!accidentals) expect(NATURAL).toContain(question.note)
            }
          }
        }
      }
    }
  }
})

test('a note found twice on a string is one thing to find, and two places to name', () => {
  const settings = { ...DEFAULT_QUIZ, strings: [1] }
  const frets = (mode: 'find' | 'name') => questionsFor(STANDARD, { ...settings, mode }).filter(({ note }) => note === 4).map(question => question.frets)
  expect(frets('find')).toEqual([[0, 12]])
  expect(frets('name')).toEqual([[0], [12]])
})

test('never asks for the same note twice in a row, unless there is no other', () => {
  const random = seeded(1)
  const questions = questionsFor(STANDARD, DEFAULT_QUIZ)
  let last: Question | null = null
  for (let count = 0; count < 2000; count++) {
    const next: Question = pickQuestion(questions, even, last, random)
    expect(next.note).not.toBe(last?.note)
    last = next
  }
  const only = questions.filter(({ note }) => note === 4)
  expect(pickQuestion(only, even, only[0]!, random).note).toBe(4)
})

test('asks for what was missed more often', () => {
  const random = seeded(2)
  const questions = questionsFor(STANDARD, DEFAULT_QUIZ)
  const same = (a: Question, b: Question) => a.string === b.string && a.note === b.note
  const weak = questions[5]!
  const counts = questions.map(() => 0)
  for (let count = 0; count < 20_000; count++) {
    const asked = pickQuestion(questions, question => (same(question, weak) ? 8 : 1), null, random)
    counts[questions.findIndex(question => same(question, asked))]!++
  }
  const usual = (20_000 - counts[5]!) / (questions.length - 1)
  expect(counts[5]! / usual).toBeGreaterThan(8 * 0.85)
  expect(counts[5]! / usual).toBeLessThan(8 * 1.15)
})

test('uses both spellings of a note', () => {
  const random = seeded(3)
  const questions = questionsFor(STANDARD, { ...DEFAULT_QUIZ, accidentals: true })
  const names = new Set(Array.from({ length: 2000 }, () => pickQuestion(questions, even, null, random).name))
  expect([...names].sort()).toEqual(['A', 'A♯', 'A♭', 'B', 'B♭', 'C', 'C♯', 'D', 'D♯', 'D♭', 'E', 'E♭', 'F', 'F♯', 'G', 'G♯', 'G♭'].sort())
})

test('a miss makes a place likelier, and a quick right answer less likely', () => {
  expect(nextWeight(4, true, 1000)).toBe(8)
  expect(nextWeight(8, true, 1000)).toBe(8)
  expect(nextWeight(4, false, 5000)).toBe(2)
  expect(nextWeight(4, false, 5001)).toBe(4)
  expect(nextWeight(1, false, 1000)).toBe(1)
})

test('tunings that share a string share what is known about it', () => {
  const key = (tuning: string, string: number, mode: 'find' | 'name' = 'find') => weightKey(mode, tuningOf(tuning)[string - 1]!, 3)
  expect(key('Standard', 5)).toBe(key('Drop D', 5))
  expect(key('Standard', 6)).not.toBe(key('Drop D', 6))
  expect(key('Standard', 5)).not.toBe(key('Standard', 5, 'name'))
})
