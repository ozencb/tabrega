import { importer, Settings } from '@coderline/alphatab'
import { expect, test } from 'vitest'
import {
  barTex, DEFAULT_METRONOME, divisionsFor, METERS, nextBeat, readMetronome, TapTempo, withMeter, type Beat,
} from '../src/tools/metronome.ts'

const accents = (meter: string) => withMeter(DEFAULT_METRONOME, meter).beats.flatMap((beat, index) => (beat === 'accent' ? [index + 1] : []))

test('starts with the usual accents of a meter', () => {
  expect(DEFAULT_METRONOME).toEqual({ bpm: 120, meter: '4/4', division: 'none', beats: ['accent', 'normal', 'normal', 'normal'] })
  expect(accents('6/8')).toEqual([1, 4])
  expect(accents('7/8')).toEqual([1])
  expect(accents('12/8')).toEqual([1, 4, 7, 10])
})

test('offers only divisions that fit the meter', () => {
  expect(divisionsFor('4/4')).toEqual(['none', 'eighths', 'triplets', 'sixteenths'])
  expect(divisionsFor('6/8')).toEqual(['none', 'sixteenths'])
  expect(withMeter({ ...DEFAULT_METRONOME, division: 'triplets' }, '6/8').division).toBe('none')
  expect(withMeter({ ...DEFAULT_METRONOME, division: 'triplets' }, '3/4').division).toBe('triplets')
})

test('a beat goes from accent to normal to silent and round again', () => {
  expect((['accent', 'normal', 'silent'] as Beat[]).map(nextBeat)).toEqual(['normal', 'silent', 'accent'])
})

test('reads saved settings, and starts over from damaged ones', () => {
  const saved = { bpm: 93, meter: '3/4', division: 'eighths', beats: ['silent', 'accent', 'normal'] }
  expect(readMetronome(JSON.stringify(saved))).toEqual(saved)
  expect(readMetronome(JSON.stringify({ ...saved, bpm: 999 })).bpm).toBe(300)
  for (const damaged of [
    null, '{', 'null', '7',
    JSON.stringify({ ...saved, meter: '19/4' }),
    JSON.stringify({ ...saved, beats: ['accent'] }),
    JSON.stringify({ ...saved, beats: ['accent', 'loud', 'normal'] }),
    JSON.stringify({ ...saved, beats: 'abc' }),
    JSON.stringify({ ...saved, division: 'quintuplets' }),
    JSON.stringify({ ...saved, bpm: 'fast' }),
  ]) expect(readMetronome(damaged), String(damaged)).toEqual(DEFAULT_METRONOME)
})

const written = METERS.flatMap(({ name }) => divisionsFor(name).map(division => ({ ...withMeter(DEFAULT_METRONOME, name), division })))
test.each(written)('writes one full bar of $meter with $division', settings => {
  const beats = settings.beats.map((beat, index): Beat => (index === 1 ? 'silent' : beat))
  const reader = new importer.AlphaTexImporter()
  reader.initFromString(barTex({ ...settings, beats }), new Settings())
  const score = reader.readScore()
  expect(score.masterBars).toHaveLength(1)
  const played = score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats
  expect(played.reduce((sum, beat) => sum + beat.playbackDuration, 0)).toBe(beats.length * 960)
  expect(score.masterBars[0]!.calculateDuration()).toBe(beats.length * 960)
  // The second beat is silent all the way through.
  const parts = played.length / beats.length
  expect(played.map(beat => beat.isRest)).toEqual(played.map((_, index) => Math.floor(index / parts) === 1))
})

test('finds the tempo of taps', () => {
  const steady = new TapTempo()
  expect([0, 500, 1000].map(at => steady.tap(at))).toEqual([null, 120, 120])
  expect([3501, 4501].map(at => steady.tap(at))).toEqual([null, 60])
  const slowest = new TapTempo()
  expect([0, 2050, 4000].map(at => slowest.tap(at))).toEqual([null, 30, 30])
  const uneven = new TapTempo()
  expect([0, 480, 1020, 1500].map(at => uneven.tap(at)).at(-1)).toBe(120)
  const changing = new TapTempo()
  const taps = [0, 1000, ...Array.from({ length: 8 }, (_, index) => 1500 + index * 500)]
  expect(taps.map(at => changing.tap(at)).at(-1)).toBe(120)
  const fast = new TapTempo()
  expect([0, 100].map(at => fast.tap(at))).toEqual([null, 300])
})
