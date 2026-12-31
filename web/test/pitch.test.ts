import { expect, test } from 'vitest'
import { findPitch, hearNote, WIDE, WINDOW } from '../src/tools/pitch.ts'

const cents = (a: number, b: number) => 1200 * Math.log2(a / b)
const hertz = (note: number) => 440 * 2 ** ((note - 69) / 12)

/** Noise that is the same on every run. */
function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return (seed / 2 ** 32) * 2 - 1
  }
}

/** A sound with a peak of at most 0.5. The levels are those of the first, second and further harmonics. */
function tone(hz: number, rate: number, levels: number[], noise = 0): Float32Array {
  const next = random(1)
  const total = levels.reduce((sum, level) => sum + level, 0)
  return Float32Array.from({ length: WINDOW }, (_, at) => {
    const sound = levels.reduce((sum, level, index) => sum + level * Math.sin((2 * Math.PI * hz * (index + 1) * at) / rate + index), 0)
    return 0.5 * (sound / total + noise * next())
  })
}

const off = (hz: number, rate: number, levels: number[], noise = 0) => Math.abs(cents(findPitch(tone(hz, rate, levels, noise), rate) ?? 1, hz))

const NOTES = [23, 28, 40, 45, 50, 55, 59, 64, 69]

for (const rate of [44100, 48000]) {
  test.each(NOTES)(`finds note %i to a cent at ${rate} Hz, whatever its harmonics`, note => {
    expect(off(hertz(note), rate, [1])).toBeLessThan(1)
    expect(off(hertz(note), rate, [0.5, 1, 0.8, 0.5, 0.3])).toBeLessThan(1)
    expect(off(hertz(note), rate, [0.05, 1, 0.8, 0.6])).toBeLessThan(1)
  })
}

test.each([40, 64])('finds note %i through noise', note => {
  expect(off(hertz(note), 48000, [0.5, 1, 0.8, 0.5, 0.3], 0.05)).toBeLessThan(3)
})

test.each([27.5, 523])('finds a badly detuned string at %f Hz', hz => {
  expect(off(hz, 48000, [1, 0.5])).toBeLessThan(1)
})

test('finds nothing in silence, a very quiet sound or noise', () => {
  expect(findPitch(new Float32Array(WINDOW), 48000)).toBeNull()
  expect(findPitch(tone(110, 48000, [1]).map(sample => sample * 0.001), 48000)).toBeNull()
  const next = random(7)
  expect(findPitch(Float32Array.from({ length: WINDOW }, () => next() * 0.5), 48000)).toBeNull()
})

const MIXES = [[1], [1, 0.8, 0.6, 0.4, 0.3, 0.2], [0.3, 1, 0.7, 0.5, 0.3, 0.2], [0.12, 1, 0.5, 0.6, 0.2, 0.3], [0.6, 0.7, 0.9, 0.8, 0.6, 0.5]]

for (const rate of [44100, 48000]) {
  test.each(MIXES.map(levels => [levels]))(`hears every note up to the 15th fret at ${rate} Hz, with harmonics %j`, levels => {
    for (let note = 23; note <= 84; note++) {
      for (const cents of [-20, 0, 20]) {
        const { hz } = hearNote(tone(hertz(note + cents / 100), rate, levels, 0.05), rate)
        expect(Math.round(69 + 12 * Math.log2(hz! / 440)), `note ${note}, ${cents} cents`).toBe(note)
      }
    }
  })
}

test('finds nothing in silence or noise with the wider range either', () => {
  expect(findPitch(new Float32Array(WINDOW), 48000, WIDE)).toBeNull()
  const next = random(7)
  expect(findPitch(Float32Array.from({ length: WINDOW }, () => next() * 0.5), 48000, WIDE)).toBeNull()
})
