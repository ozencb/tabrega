import { expect, test } from 'vitest'
import { DEFAULT_CHORDS, readChords } from '../src/tools/chord-settings.ts'

test('reads what was saved, and starts over from anything else', () => {
  expect(DEFAULT_CHORDS).toEqual({ mode: 'shapes', tuning: 'Standard', root: 0, type: '' })
  const saved = { mode: 'name', tuning: 'DADGAD', root: 9, type: 'm7' }
  expect(readChords(JSON.stringify(saved))).toEqual(saved)
  for (const damaged of [
    null, '{', 'null', '7', '{}',
    ...[{ mode: 'x' }, { tuning: 'x' }, { type: 'x' }, { root: 12 }, { root: 1.5 }, { root: '1' }].map(part => JSON.stringify({ ...saved, ...part })),
  ]) expect(readChords(damaged), String(damaged)).toEqual(DEFAULT_CHORDS)
})
