import { expect, test } from 'vitest'
import { changeKey, changeStyle, draftOf, readDraft } from '../src/jam/draft.ts'
import { BUILT_IN } from '../src/jam/tracks.ts'

const blues = BUILT_IN[0]!.jam
const draft = draftOf(blues)

test('a draft becomes the same jam again', () => {
  expect(readDraft(draft)).toEqual({ jam: blues })
})

test('says what is wrong with each bar', () => {
  const result = readDraft({ ...draft, bars: ['', 'A7', 'H'] })
  expect(result).toMatchObject({ problems: { bars: ['The first bar needs a chord.', null, expect.stringContaining('"H" is not a chord')] } })
})

test.each(['', '39', '241', '80.5', 'fast'])('refuses the tempo %j', tempo => {
  expect(readDraft({ ...draft, tempo })).toMatchObject({ problems: { tempo: 'Choose a tempo from 40 to 240.' } })
})

test('needs a title', () => {
  expect(readDraft({ ...draft, title: ' ' })).toMatchObject({ problems: { title: 'Give the jam a title.' } })
})

test('a new key moves what it can read', () => {
  expect(changeKey({ ...draft, bars: ['A7', 'D7 E7', '', 'H'] }, 0)).toMatchObject({ key: 0, bars: ['C7', 'F7 G7', '', 'H'] })
})

test('a new style brings its tempo, unless another was chosen', () => {
  expect(changeStyle(draft, 'swing')).toMatchObject({ style: 'swing', tempo: '120' })
  expect(changeStyle({ ...draft, tempo: '93' }, 'swing')).toMatchObject({ style: 'swing', tempo: '93' })
})
