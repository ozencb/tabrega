import type { model } from '@coderline/alphatab'
import { expect, test } from 'vitest'
import { parseTex } from '../src/player/parse-song.ts'
import { heardNeck, neckStaff, neckWindow } from '../src/player/neck-notes.ts'

function score(text: string): model.Score {
  const parsed = parseTex(text)
  if ('errors' in parsed) throw new Error(parsed.errors[0]!.message)
  return parsed.score
}
const beats = (song: model.Score, bar: number, beat: number) => song.tracks[0]!.staves[0]!.bars[bar]!.voices.flatMap(voice => voice.beats[beat] ?? [])
const places = (song: model.Score, bar = 0, beat = 0) =>
  heardNeck(song.tracks[0]!.staves[0]!, beats(song, bar, beat)).marks.map(({ string, fret, note }) => [string, fret, note])

// Strings unlike each other, so that counting from the wrong side shows.
const ASYMMETRIC = '\\track "A" \\staff {tabs} \\tuning E4 B3 G3 D3 C2 \n'

test('counts strings from the highest, with the real tuning', () => {
  // In alphaTex, string 1 is the highest.
  const song = score(`${ASYMMETRIC}3.5.4 2.1.4`)
  expect(places(song)).toEqual([[5, 3, 3]])
  expect(places(song, 0, 1)).toEqual([[1, 2, 6]])
  expect(heardNeck(song.tracks[0]!.staves[0]!, []).strings).toEqual([64, 59, 55, 50, 36])
})

test('places frets above the capo', () => {
  const song = score('\\track "A" \\staff {tabs} \\capo 2 \n0.1.4 3.1.4')
  expect(places(song)).toEqual([[1, 2, 6]])
  expect(places(song, 0, 1)).toEqual([[1, 5, 9]])
  expect(heardNeck(song.tracks[0]!.staves[0]!, []).capo).toBe(2)
})

test('makes the neck as long as the song needs', () => {
  expect(heardNeck(score('3.1.4').tracks[0]!.staves[0]!, []).frets).toBe(15)
  expect(heardNeck(score('3.1.4 | 22.1.4').tracks[0]!.staves[0]!, []).frets).toBe(22)
  expect(heardNeck(score('27.1.4').tracks[0]!.staves[0]!, []).frets).toBe(27)
})

test('takes every voice, and keeps a tied note', () => {
  const song = score('\\track "A" \\staff {tabs} \n\\voice \n3.3.2 -.3.2 \n\\voice \n5.6.2 r.2')
  expect(places(song)).toEqual([[3, 3, 10], [6, 5, 9]])
  expect(places(song, 0, 1)).toEqual([[3, 3, 10]])
})

test('a rest marks nothing', () => {
  expect(places(score('r.4 3.1.4'))).toEqual([])
})

test('survives notes with no place on the neck', () => {
  const song = score('3.1.4')
  const note = song.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats[0]!.notes[0]!
  for (const [string, fret] of [[0, 3], [7, 3], [-1, -1], [1, -1]] as const) {
    note.string = string
    note.fret = fret
    expect(places(song)).toEqual([])
  }
})

test('a dead note has a place but no name', () => {
  expect(places(score('x.1.4'))).toEqual([[1, 0, -1]])
})

test('collects the fretted places of the whole bar', () => {
  const song = score('0.1.4 3.1.4 7.2.4 r.4 | 12.1.4')
  expect(heardNeck(song.tracks[0]!.staves[0]!, beats(song, 0, 0)).barFrets).toEqual([3, 7])
})

test('the rest of the bar is every other place in it, open strings and all voices too', () => {
  const song = score('\\track "A" \\staff {tabs} \n\\voice \n3.1.4 0.2.4 3.1.4 r.4 | 9.1.1 \n\\voice \n5.6.1 | r.1')
  const rest = (beat: number) => heardNeck(song.tracks[0]!.staves[0]!, beats(song, 0, beat)).rest.map(({ string, fret, kind }) => [string, fret, kind])
  expect(rest(0)).toEqual([[2, 0, 'bar']])
  expect(rest(1)).toEqual([[1, 3, 'bar'], [6, 5, 'bar']])
  expect(rest(3)).toEqual([[1, 3, 'bar'], [2, 0, 'bar'], [6, 5, 'bar']])
})

test('takes the first shown track that has strings and is not percussion', () => {
  const song = score('\\track "Voice" \n3.1.4 |\n\\track "Bass" \n3.4.4 |\n\\track "Drums" \n3.1.4 |')
  // Set by hand, which is shorter than writing drums and a voice in alphaTex.
  song.tracks[0]!.staves[0]!.stringTuning.tunings = []
  song.tracks[2]!.staves[0]!.isPercussion = true
  expect(neckStaff(song, [0, 1, 2])?.track.name).toBe('Bass')
  expect(neckStaff(song, [2, 1])?.track.name).toBe('Bass')
  expect(neckStaff(song, [0, 2])).toBeUndefined()
})

test('the window stays while the notes fit in it', () => {
  const window = (first: number, bar: number[], beat = bar) => neckWindow(first, { barFrets: bar, beatFrets: beat, span: 7, frets: 24 })
  expect(window(1, [2, 5, 7])).toEqual({ first: 1, span: 7 })
  expect(window(5, [6, 11])).toEqual({ first: 5, span: 7 })
  expect(window(5, [])).toEqual({ first: 5, span: 7 })
})

test('the window moves to take in a bar that left it', () => {
  const window = (first: number, bar: number[], beat = bar) => neckWindow(first, { barFrets: bar, beatFrets: beat, span: 7, frets: 24 })
  expect(window(1, [10, 12])).toEqual({ first: 9, span: 7 })
  expect(window(9, [2, 4])).toEqual({ first: 1, span: 7 })
  expect(window(1, [24])).toEqual({ first: 18, span: 7 })
})

test('a bar too wide for the window is followed beat by beat, and a wide beat widens it', () => {
  const window = (first: number, beat: number[]) => neckWindow(first, { barFrets: [1, 3, 15], beatFrets: beat, span: 7, frets: 24 })
  expect(window(1, [3])).toEqual({ first: 1, span: 7 })
  expect(window(1, [15])).toEqual({ first: 14, span: 7 })
  expect(window(1, [1, 15])).toEqual({ first: 1, span: 15 })
})
