import { expect, test } from 'vitest'
import { DEFAULT_EAR, readEar } from '../src/tools/ear-settings.ts'

const settings = { exercise: 'chords', levels: { intervals: 3, chords: 4, phrases: 2 }, direction: 'mix', tuning: 'Bass' }

test('reads what was saved', () => {
  expect(DEFAULT_EAR).toEqual({ exercise: 'intervals', levels: { intervals: 1, chords: 1, phrases: 1 }, direction: 'up', tuning: 'Standard' })
  const saved = { settings, weights: { 'chords major': 8 } }
  expect(readEar(JSON.stringify(saved))).toEqual(saved)
})

test('starts with the defaults when the settings are damaged', () => {
  for (const damaged of [null, '{', 'null', '7', '{}']) expect(readEar(damaged), String(damaged)).toEqual({ settings: DEFAULT_EAR, weights: {} })
  const levels = (part: object) => ({ levels: { ...settings.levels, ...part } })
  for (const part of [
    { exercise: 'x' }, { direction: 'x' }, { tuning: 'x' }, { levels: null }, { levels: {} },
    levels({ chords: 0 }), levels({ chords: 1.5 }), levels({ chords: 5 }), levels({ intervals: 4 }), levels({ phrases: '1' }),
  ]) {
    const saved = JSON.stringify({ settings: { ...settings, ...part }, weights: { a: 'x', b: 0, c: 9, good: 2 } })
    expect(readEar(saved), JSON.stringify(part)).toEqual({ settings: DEFAULT_EAR, weights: { good: 2 } })
  }
})
