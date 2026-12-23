import { expect, test } from 'vitest'
import { parseHelpers, type Helpers } from '../src/jam/helpers.ts'

const defaults: Helpers = { layers: { scale: true, chord: false, next: false }, label: 'note', tuning: 'guitar', position: null, chart: 'circle', chartOn: false }

test('starts with only the scale', () => {
  expect(parseHelpers(null, false)).toEqual(defaults)
  expect(parseHelpers(null, true)).toEqual({ ...defaults, position: 5 })
})

test('keeps what was chosen', () => {
  const chosen: Helpers = { layers: { scale: false, chord: true, next: true }, label: 'role', tuning: 'bass', position: 7, chart: 'key', chartOn: true }
  expect(parseHelpers(JSON.stringify(chosen), true)).toEqual(chosen)
  expect(parseHelpers(JSON.stringify({ ...chosen, position: null }), true).position).toBeNull()
})

test.each(['{', '[]', 'null', '7', '{"layers":7,"label":"x","tuning":"toString","position":99}', '{"position":1.5,"layers":{"scale":"yes"}}', '{"chart":"toString","chartOn":1}'])('ignores broken settings: %s', stored =>
  expect(parseHelpers(stored, false)).toEqual(defaults))

test('settings from before the charts keep their choices', () => expect(parseHelpers('{"label":"role"}', false)).toEqual({ ...defaults, label: 'role' }))
