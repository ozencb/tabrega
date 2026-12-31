import { expect, test } from 'vitest'
import { DEFAULT_QUIZ, readQuiz } from '../src/tools/quiz-settings.ts'

const settings = { mode: 'name', tuning: 'Bass', range: '5–12', strings: [1, 4], accidentals: true }

test('reads what was saved', () => {
  expect(DEFAULT_QUIZ).toEqual({ mode: 'find', tuning: 'Standard', range: '0–12', strings: [1, 2, 3, 4, 5, 6], accidentals: false })
  const saved = { settings, weights: { 'find 45 3': 8, 'name 40 0': 1 } }
  expect(readQuiz(JSON.stringify(saved))).toEqual(saved)
})

test('starts with the defaults when the settings are damaged', () => {
  for (const damaged of [null, '{', 'null', '7', '{}']) expect(readQuiz(damaged), String(damaged)).toEqual({ settings: DEFAULT_QUIZ, weights: {} })
  for (const part of [
    { mode: 'x' }, { tuning: 'x' }, { range: 'x' }, { accidentals: 1 },
    { strings: [] }, { strings: [1, 1] }, { strings: [5] }, { strings: [0] }, { strings: [1.5] }, { strings: '1' }, { strings: null },
  ]) {
    const saved = JSON.stringify({ settings: { ...settings, ...part }, weights: { 'find 45 3': 8 } })
    expect(readQuiz(saved), JSON.stringify(part)).toEqual({ settings: DEFAULT_QUIZ, weights: { 'find 45 3': 8 } })
  }
})

test('drops only the damaged weights', () => {
  const weights = { a: 'x', b: 0, c: 9, d: null, good: 2 }
  expect(readQuiz(JSON.stringify({ settings, weights }))).toEqual({ settings, weights: { good: 2 } })
  for (const damaged of [null, 7, 'x', [3]]) expect(readQuiz(JSON.stringify({ settings, weights: damaged })).settings).toEqual(settings)
})
