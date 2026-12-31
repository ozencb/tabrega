export interface Signature {
  beats: number
  unit: number
}

export interface Length {
  duration: number
  dotted: boolean
  triplet: boolean
}

export interface Step {
  /** An index into the columns, or null for a rest. */
  event: number | null
  /** More than one for a note that is tied. */
  lengths: Length[]
}

const QUARTER = 960
const WHOLE = 4 * QUARTER

/** Slots in a quarter note. */
const SIXTEENTHS = 4
const TRIPLETS = 3
const FINER = [8, 6, 16]
const isTriplet = (perQuarter: number) => perQuarter % 3 === 0

const MAX_PAD = 3
const STRETCHES = [0, 1, -1, 2, -2, 3]
const STRETCH_COST = 0.008
/** A few dashes before the first note are more often a margin than a rest. */
const LATE_START_COST = 0.02
/** How much better triplets must fit before they are used. */
const TRIPLET_LEAD = 0.01

const PLAIN: [ticks: number, length: Length][] = [1, 2, 4, 8, 16, 32, 64].flatMap(duration => {
  const ticks = WHOLE / duration
  const length = { duration, dotted: false, triplet: false }
  const dotted: [number, Length] = [ticks * 1.5, { ...length, dotted: true }]
  // A dotted whole note is rare, and a dotted 64th is finer than any grid.
  return duration === 1 || duration === 64 ? [[ticks, length] as [number, Length]] : [dotted, [ticks, length] as [number, Length]]
})
const TRIPLET: [ticks: number, length: Length][] = [4, 8, 16].map(duration => [
  ((WHOLE / duration) * 2) / 3,
  { duration, dotted: false, triplet: true },
])

interface Fit {
  slots: number[]
  error: number
}

const offBeat = (slot: number, perQuarter: number) => (slot % perQuarter === 0 ? 0 : (slot * 2) % perQuarter === 0 ? 0.01 : 0.03)

/**
 * Places notes on a grid. Tabs often have a few dashes before the first note, and
 * one too many or too few at the end, so several ways to lay out the bar are tried.
 */
function fit(columns: number[], width: number, quarters: number, perQuarter: number): Fit | null {
  const count = perQuarter * quarters
  let best: Fit | null = null
  for (let pad = 0; pad <= Math.min(columns[0]!, MAX_PAD); pad++) {
    for (const stretch of STRETCHES) {
      const length = width - pad + stretch
      if (length <= columns.at(-1)! - pad) continue
      const exact = columns.map(column => ((column - pad) * count) / length)
      const slots = exact.map(Math.round)
      if (slots.at(-1)! >= count || slots.some((slot, index) => slot === slots[index - 1])) continue
      const cost = slots.reduce((sum, slot, index) => sum + Math.abs(exact[index]! - slot) / perQuarter + offBeat(slot, perQuarter), 0)
      const late = slots[0]! > 0 && columns[0]! <= MAX_PAD ? LATE_START_COST : 0
      const error = cost / columns.length + Math.abs(stretch) * STRETCH_COST + late
      if (!best || error < best.error - 1e-9) best = { slots, error }
    }
  }
  return best
}

function place(columns: number[], width: number, { beats, unit }: Signature): { slots: number[]; perQuarter: number } | null {
  if (!columns.length) return { slots: [], perQuarter: SIXTEENTHS }
  const quarters = (beats * 4) / unit
  const on = (perQuarter: number) => (isTriplet(perQuarter) && unit !== 4 ? null : fit(columns, width, quarters, perQuarter))
  const straight = on(SIXTEENTHS)
  const triplets = on(TRIPLETS)
  if (triplets && (!straight || straight.error - triplets.error > TRIPLET_LEAD)) return { slots: triplets.slots, perQuarter: TRIPLETS }
  if (straight) return { slots: straight.slots, perQuarter: SIXTEENTHS }
  for (const perQuarter of FINER) {
    const fine = on(perQuarter)
    if (fine) return { slots: fine.slots, perQuarter }
  }
  return null
}

function fill(ticks: number, lengths: typeof PLAIN): Length[] {
  const filled: Length[] = []
  for (const [size, length] of lengths) {
    while (ticks >= size) {
      filled.push(length)
      ticks -= size
    }
  }
  return filled
}

function lengthsOf(start: number, end: number, triplet: boolean): Length[] {
  if (!triplet) return fill(end - start, PLAIN)
  // Triplets are read in groups of a quarter, so a note reaching into the next group is tied.
  const firstBeat = Math.min(end, Math.ceil(start / QUARTER) * QUARTER)
  const lastBeat = Math.max(firstBeat, Math.floor(end / QUARTER) * QUARTER)
  return [...fill(firstBeat - start, TRIPLET), ...fill(lastBeat - firstBeat, PLAIN), ...fill(end - lastBeat, TRIPLET)]
}

/** Guesses one bar, or more if it holds more notes than fit. Each adds up to the signature. */
export function guessRhythm(columns: number[], width: number, signature: Signature): Step[][] {
  const placed = place(columns, width, signature)
  if (!placed) {
    const half = Math.ceil(width / 2)
    const before = columns.filter(column => column < half)
    const after = columns.slice(before.length).map(column => column - half)
    const second = guessRhythm(after, width - half, signature)
    return [
      ...guessRhythm(before, half, signature),
      ...second.map(bar => bar.map(step => ({ ...step, event: step.event === null ? null : step.event + before.length }))),
    ]
  }
  const { slots, perQuarter } = placed
  const starts = slots.map(slot => (slot * QUARTER) / perQuarter)
  const ends = [...starts.slice(1), (signature.beats * WHOLE) / signature.unit]
  const steps: Step[] = starts.map((start, event) => ({ event, lengths: lengthsOf(start, ends[event]!, isTriplet(perQuarter)) }))
  const first = starts[0] ?? ends[0]!
  return [first > 0 ? [{ event: null, lengths: lengthsOf(0, first, isTriplet(perQuarter)) }, ...steps] : steps]
}
