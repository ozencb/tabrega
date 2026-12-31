import { frequency, centsFrom } from './tuning.ts'

const HELD_MS = 150
/** Further off than this it could be either of two notes. */
const NEAR_CENTS = 40
/** A ringing string can be lost for a moment without having stopped. */
const GONE_MS = 200

/** Turns the pitches heard into played notes. A note that rings on is given only once. */
export class NewNote {
  private held: { note: number; since: number } | null = null
  private given: number | null = null
  private silentSince: number | null = null

  /** Leaves out the note that sounds now, as if it had been given. */
  skip(): void {
    if (this.held) this.given = this.held.note
  }

  add(hz: number | null, now: number): number | null {
    if (hz === null) {
      this.held = null
      this.silentSince ??= now
      if (now - this.silentSince >= GONE_MS) this.given = null
      return null
    }
    this.silentSince = null
    const note = Math.round(69 + 12 * Math.log2(hz / frequency(69)))
    if (Math.abs(centsFrom(hz, note)) > NEAR_CENTS) {
      this.held = null
      return null
    }
    if (this.held?.note !== note) this.held = { note, since: now }
    if (note === this.given || now - this.held.since < HELD_MS) return null
    this.given = note
    return note
  }
}
