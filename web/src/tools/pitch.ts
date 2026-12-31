/** Samples needed for one reading. About five periods of the lowest bass string. */
export const WINDOW = 8192

const LOWEST_HZ = 25
/** Root mean square of the quietest sound that counts. */
const QUIET = 0.001
/** How alike the periods of a clear note are, up to 1. */
const CLEAR = 0.8
/** The first peak this close to the highest one is the period. Later ones are its multiples. */
const NEARLY_HIGHEST = 0.9

export interface PitchDetail {
  highestHz: number
  /** How many samples the first look takes as one. High notes need fewer, which takes longer. */
  coarse: number
}

const OPEN_STRINGS: PitchDetail = { highestHz: 550, coarse: 4 }
/** Reaches the 15th fret of every listed tuning. */
export const WIDE: PitchDetail = { highestHz: 1100, coarse: 2 }

/** How alike the sound is to itself this many samples later: 1 for the same, 0 for unrelated. */
function likeness(samples: Float32Array, lag: number): number {
  let product = 0
  let energy = 0
  for (let at = 0; at + lag < samples.length; at++) {
    const now = samples[at]!
    const later = samples[at + lag]!
    product += now * later
    energy += now * now + later * later
  }
  return energy === 0 ? 0 : (2 * product) / energy
}

/** The period in samples, to the nearest one, or null if no note is clear. */
function findPeriod(samples: Float32Array, sampleRate: number, highestHz: number): number | null {
  const last = Math.ceil(sampleRate / LOWEST_HZ)
  const values = Array.from({ length: last + 2 }, (_, lag) => likeness(samples, lag))
  // Every sound is like itself a moment later, so the slope down from no lag at all does not count.
  const start = Math.max(values.findIndex(value => value < 0), Math.floor(sampleRate / highestHz))
  if (values.every(value => value >= 0)) return null
  const peaks: number[] = []
  for (let lag = Math.max(start, 1); lag <= last; lag++) {
    if (values[lag]! > values[lag - 1]! && values[lag]! >= values[lag + 1]!) peaks.push(lag)
  }
  const highest = Math.max(...peaks.map(lag => values[lag]!))
  if (highest < CLEAR) return null
  return peaks.find(lag => values[lag]! >= highest * NEARLY_HIGHEST) ?? null
}

/**
 * The frequency of the note in a sound, in Hz, or null if none is clear. This is the McLeod pitch method.
 * It looks at less detail first, as looking at every sample is too slow for phones.
 */
export function findPitch(samples: Float32Array, sampleRate: number, { highestHz, coarse: step }: PitchDetail = OPEN_STRINGS): number | null {
  const energy = samples.reduce((sum, sample) => sum + sample * sample, 0)
  if (Math.sqrt(energy / samples.length) < QUIET) return null

  const coarse = new Float32Array(Math.floor(samples.length / step))
  for (let at = 0; at < coarse.length * step; at++) coarse[Math.floor(at / step)]! += samples[at]! / step
  const period = findPeriod(coarse, sampleRate / step, highestHz)
  if (period === null) return null

  const from = Math.max(1, period * step - 6)
  const values = Array.from({ length: 13 }, (_, index) => likeness(samples, from + index))
  const best = Math.min(Math.max(values.indexOf(Math.max(...values)), 1), values.length - 2)
  const [before, peak, after] = [values[best - 1]!, values[best]!, values[best + 1]!]
  const bend = before - 2 * peak + after
  return sampleRate / (from + best + (bend === 0 ? 0 : (before - after) / (2 * bend)))
}

/** A harmonic this much weaker than the strongest one is not there. */
const ABSENT = 0.03
/** Harmonics that two notes sounding together mostly leave out. */
const TELLING = [2, 3, 5, 7]

/** How strong one frequency is in a sound. */
function strength(samples: Float32Array, sampleRate: number, hz: number): number {
  const turn = 2 * Math.cos((2 * Math.PI * hz) / sampleRate)
  const fade = (2 * Math.PI) / samples.length
  let one = 0
  let two = 0
  for (let at = 0; at < samples.length; at++) {
    const next = samples[at]! * (1 - Math.cos(fade * at)) + turn * one - two
    two = one
    one = next
  }
  return Math.sqrt(Math.max(0, one * one + two * two - turn * one * two))
}

/**
 * Two notes together repeat like one lower note that nobody played. Such a note lacks its
 * first harmonic and several others, while a real one lacks only the first at most.
 */
function isTwoNotes(samples: Float32Array, sampleRate: number, hz: number): boolean {
  const harmonics = Array.from({ length: 8 }, (_, index) => strength(samples, sampleRate, hz * (index + 1)))
  const present = Math.max(...harmonics) * ABSENT
  return harmonics[0]! < present && TELLING.filter(number => harmonics[number - 1]! < present).length >= 2
}

export interface Sound {
  /** Null if no note is clear. */
  hz: number | null
  /** Root mean square. */
  level: number
}

/** Hears a note up to the 15th fret, and tells one note from two. */
export function hearNote(samples: Float32Array, sampleRate: number): Sound {
  const level = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)
  const hz = findPitch(samples, sampleRate, WIDE)
  return { hz: hz !== null && isTwoNotes(samples, sampleRate, hz) ? null : hz, level }
}
