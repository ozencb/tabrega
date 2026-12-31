import type { Sound } from './pitch.ts'
import { centsFrom, frequency } from './tuning.ts'

const HELD_MS = 150
/** Further off than this it could be either of two notes. */
const NEAR_CENTS = 40
/** A string only fades until it is played again. */
const LOUDER = 2
/** A new note keeps getting louder until it fills the window that is listened to. */
const RISE_MS = 300
/** Nobody answers this soon after being asked. */
const TOO_SOON_MS = 150

/** Turns the pitches heard into played notes. A note that rings on is given only once. */
export class NewNote {
  private held: { note: number; since: number } | null = null
  /** Notes given before, with the least sound there has been since. */
  private readonly given = new Map<number, { at: number; least: number }>()
  private last = 0
  private from = 0

  /** Leaves out a note that sounds now or in a moment, as if it had been given. */
  skip(now: number): void {
    this.from = now + TOO_SOON_MS
    if (this.held) this.given.set(this.held.note, { at: now, least: this.last })
  }

  add({ hz, level }: Sound, now: number): number | null {
    this.last = level
    for (const known of this.given.values()) known.least = now - known.at < RISE_MS ? level : Math.min(known.least, level)
    const note = hz === null ? null : Math.round(69 + 12 * Math.log2(hz / frequency(69)))
    if (hz === null || note === null || Math.abs(centsFrom(hz, note)) > NEAR_CENTS) {
      this.held = null
      return null
    }
    if (this.held?.note !== note) {
      this.held = { note, since: now }
      if (now < this.from) this.given.set(note, { at: now, least: level })
    }
    const known = this.given.get(note)
    if (now - this.held.since < HELD_MS || (known && level < known.least * LOUDER)) return null
    this.given.set(note, { at: now, least: level })
    return note
  }
}
