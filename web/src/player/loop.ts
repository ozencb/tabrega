import type { midi, model } from '@coderline/alphatab'

/** Zero-based bars, both included. */
export interface BarRange {
  startBar: number
  endBar: number
}

export const barRange = (a: number, b: number): BarRange => ({ startBar: Math.min(a, b), endBar: Math.max(a, b) })

/** From the first tick to the last, with every repeat played. */
export function wholeSong(lookup: midi.MidiTickLookup): { startTick: number; endTick: number } {
  return { startTick: 0, endTick: lookup.masterBars.at(-1)?.end ?? 0 }
}

/**
 * alphaTab ends its own selections 50 ticks early, which cuts every pass of a
 * loop short and throws the beat off. This keeps the full length of the last bar.
 */
export function exactRange(lookup: midi.MidiTickLookup, score: model.Score, range: BarRange): { startTick: number; endTick: number } {
  const last = score.masterBars[range.endBar]!
  return {
    startTick: lookup.getMasterBarStart(score.masterBars[range.startBar]!),
    endTick: lookup.getMasterBarStart(last) + last.calculateDuration(),
  }
}

/** Loops from a bar on: to the end already set, or else to the last bar. */
export function withStart(loop: BarRange | null, bar: number, last: number): BarRange {
  return { startBar: bar, endBar: loop && loop.endBar >= bar ? loop.endBar : last }
}

/** Loops up to a bar: from the start already set, or else from the first bar. */
export function withEnd(loop: BarRange | null, bar: number): BarRange {
  return { startBar: loop && loop.startBar <= bar ? loop.startBar : 0, endBar: bar }
}

export const stepSpeed = (speed: number, direction: 1 | -1): number => Math.min(150, Math.max(25, speed + 5 * direction))
