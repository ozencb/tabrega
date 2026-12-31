import { expect, test } from 'vitest'
import { pitch, TUNINGS } from '../src/editor/tunings.ts'
import { parseTex } from '../src/player/parse-song.ts'
import { findShapes, shapeNotes } from '../src/tools/shapes.ts'
import { strumTex } from '../src/tools/strum.ts'

const STEEL = 25
const programs: Record<string, number> = { Bass: 33, 'Bass, drop D': 33, 'Bass, 5 strings': 33, Ukulele: 24 }

test.each(TUNINGS)('writes one bar that sounds like the shape: %s', (name, names) => {
  const strings = names.map(pitch)
  const shape = findShapes(strings, 0, '')[0]!
  const parsed = parseTex(strumTex(strings, shape))
  if ('errors' in parsed) throw new Error(JSON.stringify(parsed.errors))
  const track = parsed.score.tracks[0]!
  expect(parsed.score.masterBars).toHaveLength(1)
  const beats = track.staves[0]!.bars[0]!.voices[0]!.beats
  expect(beats).toHaveLength(1)
  expect(beats[0]!.notes.map(note => note.realValue).sort()).toEqual(shapeNotes(strings, shape).sort())
  expect(beats[0]!.playbackDuration).toBe(parsed.score.masterBars[0]!.calculateDuration())
  expect(track.playbackInfo.program).toBe(programs[name] ?? STEEL)
})
