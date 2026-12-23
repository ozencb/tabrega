import type { StyleId } from './chart.ts'
import { chordNotes, type Chord } from './theory.ts'

export type PartKind = 'drums' | 'bass' | 'chords'

export interface Part {
  kind: PartKind
  name: string
  /** What comes between the track and its first bar. Volumes go up to 16, and 9 is already very quiet. */
  setup: string
  /** The alphaTex of each bar. */
  bars: string[]
}

export interface Style {
  id: StyleId
  name: string
  /** What a new jam starts at. */
  tempo: number
  parts(bars: Chord[][], key: number): Part[]
}

export const GUITAR = [64, 59, 55, 50, 45, 40]
export const BASS = [43, 38, 33, 28]
export const GUITAR_TUNING = '\\tuning (E4 B3 G3 D3 A2 E2)'
export const BASS_SETUP = '\\clef F4\n\\tuning (G2 D2 A1 E1)'
export const DRUM_SETUP = '\\instrument percussion\n\\articulation defaults'
const HIGHEST_FRET = 15

/** Puts notes on strings, one on each, where the hand stretches least. */
export function place(notes: number[], tuning: number[]): string {
  let best: { frets: [number, number][]; cost: number } | null = null
  const descending = [...notes].sort((a, b) => b - a)
  const tryFrom = (string: number, frets: [number, number][]): void => {
    const note = descending[frets.length]
    if (note === undefined) {
      const used = frets.map(([fret]) => fret)
      const cost = (Math.max(...used) - Math.min(...used)) * 100 + Math.max(...used)
      if (!best || cost < best.cost) best = { frets, cost }
      return
    }
    for (let next = string; next < tuning.length; next++) {
      const fret = note - tuning[next]!
      if (fret >= 0 && fret <= HIGHEST_FRET) tryFrom(next + 1, [...frets, [fret, next + 1]])
    }
  }
  tryFrom(0, [])
  if (!best) throw new Error(`No place for ${notes.join(', ')}`)
  const placed = (best as { frets: [number, number][] }).frets.map(([fret, string]) => `${fret}.${string}`)
  return placed.length > 1 ? `(${placed.join(' ')})` : placed[0]!
}

/** Two or three notes that tell the chord apart. The bass has the root, so fuller chords leave it out. */
function core(chord: Chord): number[] {
  const notes = chordNotes(chord)
  if (notes.length === 5) return [notes[1]!, notes[3]!, notes[4]!]
  return notes.length === 4 ? notes.slice(1) : notes
}

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0)

/** The voicing within the range that moves least from the one before. Power chords need a range of 18 semitones. */
export function voiceNear(chord: Chord, previous: number[], [low, high]: [number, number]): number[] {
  const notes = core(chord)
  const target = previous.length ? previous : [0, 1, 2].map(() => (low + high) / 2)
  let best: { voicing: number[]; cost: number } | null = null
  for (let turn = 0; turn < notes.length; turn++) {
    const order = [...notes.slice(turn), ...notes.slice(0, turn)]
    // A power chord has two notes, so the lower one is doubled an octave up.
    if (order.length === 2) order.push(order[0]!)
    for (let bottom = low; bottom <= high; bottom++) {
      if (bottom % 12 !== order[0]) continue
      const voicing = [bottom]
      for (const note of order.slice(1)) {
        const last = voicing.at(-1)!
        voicing.push(last + ((((note - last) % 12) + 12) % 12))
      }
      if (voicing.at(-1)! > high) continue
      const cost = sum(voicing.map((note, index) => Math.abs(note - target[index]!)))
      if (!best || cost < best.cost) best = { voicing, cost }
    }
  }
  return (best as { voicing: number[] } | null)!.voicing
}

/** The voicings of a whole form, each led into from the one before. */
export function voiceAll(bars: Chord[][], range: [number, number]): number[][][] {
  let last: number[] = []
  return bars.map(chords => chords.map(chord => (last = voiceNear(chord, last, range))))
}

const LOWEST_BASS = BASS.at(-1)!

/** From the low E up to the D sharp above it. */
export const bassRoot = (chord: Chord): number => LOWEST_BASS + ((((chord.root - LOWEST_BASS) % 12) + 12) % 12)

/** The last bass note before a chord: a semitone from its root, or a chord note if the root stays. */
export function bassTo(from: Chord, next: Chord, after?: number): number {
  const root = bassRoot(from)
  const target = bassRoot(next)
  const others = chordNotes(from).slice(1).map(note => root + ((note - from.root + 12) % 12))
  const options = from.root === next.root ? others.reverse() : [target - 1, target + 1].filter(note => note >= LOWEST_BASS)
  return options.find(note => note !== after) ?? root + 12
}

/** The chord after a bar, from the last one back to the first. */
export const following = (bars: Chord[][], bar: number): Chord => bars[(bar + 1) % bars.length]![0]!

export const nameOf = (chord: Chord): string => `ch ${JSON.stringify(chord.name)}`

/** Whether a bar ends the form. A single bar has nowhere to put a fill. */
export const isLast = (bars: Chord[][], bar: number): boolean => bars.length > 1 && bar === bars.length - 1

/** Four quarter notes that walk through a bar and lead into the next. */
export function walk(bars: Chord[][], bar: number): number[] {
  const [first, second] = bars[bar] as [Chord, Chord?]
  const next = following(bars, bar)
  const root = bassRoot(first)
  if (second) return [root, bassTo(first, second), bassRoot(second), bassTo(second, next)]
  const above = chordNotes(first).slice(1).map(note => root + ((note - first.root + 12) % 12))
  const [low, high] = above.length > 1 ? [above[0]!, above[1]!] : [above[0]!, root + 12]
  return bar % 2 ? [root, high, high === root + 12 ? low : root + 12, bassTo(first, next, root + 12)] : [root, low, high, bassTo(first, next, high)]
}

/** The same effect on every note of a chord. */
export const eachNote = (notes: string, effect: string): string => notes.replace(/\d+\.\d/g, `$&{${effect}}`)
