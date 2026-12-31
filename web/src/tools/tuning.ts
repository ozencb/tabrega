import { pitch, TUNINGS } from '../editor/tunings.ts'

/** Cents either way that still count as in tune. */
export const IN_TUNE = 5
/** Cents either way that the needle shows. */
export const RANGE = 50
/** How long a reading stays after the sound has gone. */
export const HOLD_MS = 2000

const SMOOTHED = 5
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']

export const frequency = (note: number): number => 440 * 2 ** ((note - 69) / 12)

/** Below zero is too low. */
export const centsFrom = (hz: number, note: number): number => 1200 * Math.log2(hz / frequency(note))

const listed = (strings: number[]) => TUNINGS.find(([, names]) => names.map(pitch).join() === strings.join())

export const tuningName = (strings: number[]): string => listed(strings)?.[0] ?? 'Custom tuning'

export const stringNames = (strings: number[]): string[] =>
  listed(strings)?.[1] ?? strings.map(note => `${NAMES[note % 12]}${Math.floor(note / 12) - 1}`)

export function verdict(cents: number): 'In tune' | 'Too low' | 'Too high' {
  return Math.abs(cents) <= IN_TUNE ? 'In tune' : cents < 0 ? 'Too low' : 'Too high'
}

export interface Reading {
  /** Its place in the tuning, counted from 0, the highest string. */
  string: number
  cents: number
  /** When it was heard, in milliseconds. */
  at: number
}

/** Turns the pitches heard into a needle that holds still. */
export class Needle {
  private readonly strings: number[]
  private locked: number | null = null
  private last: Reading | null = null
  private recent: number[] = []
  /** Another string, heard once so far. */
  private other: number | null = null

  constructor(strings: number[]) {
    this.strings = strings
  }

  /** Listens for one string only, or with null for whichever is nearest. */
  lock(string: number | null): void {
    this.locked = string
    this.reset()
  }

  /** Forgets what was heard. */
  reset(): void {
    this.last = null
    this.recent = []
    this.other = null
  }

  add(hz: number | null, now: number): Reading | null {
    if (hz === null) {
      if (this.last && now - this.last.at > HOLD_MS) this.reset()
      return this.last
    }
    const string = this.locked ?? this.nearest(hz)
    if (this.last && string !== this.last.string) {
      // The moment a string is struck can sound like another one.
      if (this.other !== string) {
        this.other = string
        return this.last
      }
      this.recent = []
    }
    this.other = null
    this.recent = [...this.recent, centsFrom(hz, this.strings[string]!)].slice(-SMOOTHED)
    const sorted = this.recent.toSorted((a, b) => a - b)
    this.last = { string, cents: sorted[Math.floor(sorted.length / 2)]!, at: now }
    return this.last
  }

  private nearest(hz: number): number {
    const away = this.strings.map(note => Math.abs(centsFrom(hz, note)))
    return away.indexOf(Math.min(...away))
  }
}
