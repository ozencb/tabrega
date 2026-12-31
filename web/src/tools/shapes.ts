import { canDropFifth, typeOf, type ChordType } from './chords.ts'

/** A fret for each string, the highest string first. 0 is open, null muted. */
export type Shape = (number | null)[]

const LAST_FRET = 15
/** How many frets a hand covers. */
const REACH = 4
const FINGERS = 4
const MOST_SHAPES = 12

export const shapeText = (shape: Shape): string =>
  shape
    .toReversed()
    .map(fret => (fret === null ? 'x' : fret > 9 ? `(${fret})` : fret))
    .join('')

/** The MIDI notes that sound, the highest string first. */
export const shapeNotes = (strings: number[], shape: Shape): number[] => shape.flatMap((fret, string) => (fret === null ? [] : strings[string]! + fret))

/** One finger can hold down every string at the lowest pressed fret, unless an open string is between them. */
export function fingersFor(shape: Shape): number {
  const pressed = shape.flatMap(fret => fret || [])
  const lowest = Math.min(...pressed)
  const barred = shape.slice(shape.indexOf(lowest), shape.lastIndexOf(lowest) + 1).includes(0) ? 0 : pressed.filter(fret => fret === lowest).length - 1
  return pressed.length - Math.max(0, barred)
}

/** Every way to give each string one of its choices. */
const combine = (choices: Shape[]): Shape[] => choices.reduce<Shape[]>((shapes, frets) => shapes.flatMap(shape => frets.map(fret => [...shape, fret])), [[]])

/** On a ukulele the last string is not the lowest, so the bass note says little. */
export const hasBass = (strings: number[]): boolean => strings.every((open, string) => string === 0 || open <= strings[string - 1]!)

interface Chord {
  root: number
  /** 0 is C. */
  notes: number[]
  /** The fifth, where it can be left out. */
  spare: number | null
}

/** How awkward or thin a shape is, or null if it cannot be played or is not the chord. */
function cost(strings: number[], shape: Shape, { root, notes, spare }: Chord): number | null {
  const sounding = shapeNotes(strings, shape)
  const missing = notes.filter(note => !sounding.some(other => other % 12 === note))
  if (missing.some(note => note !== spare)) return null
  const fingers = fingersFor(shape)
  if (fingers > FINGERS) return null

  const pressed = shape.flatMap(fret => fret || [])
  const low = pressed.length ? Math.min(...pressed) : 0
  const high = Math.max(0, ...pressed)
  const played = shape.flatMap((fret, string) => (fret === null ? [] : string))
  const gaps = played.at(-1)! - played[0]! + 1 - played.length
  const hasOpen = shape.includes(0)
  const between = shape.slice(shape.findIndex(Boolean), shape.findLastIndex(Boolean) + 1).filter(fret => fret === 0).length
  const isStretched = (low >= 2 && high >= 4) || (fingers === FINGERS && high >= 3)
  const inOrder = hasBass(strings)
  // Low strings are easy to leave out of a strum, high ones are not.
  const mutedHigh = played[0]!
  const mutedLow = shape.length - 1 - played.at(-1)!
  const muted = notes.length > 2 ? mutedHigh * 3.5 + mutedLow * (inOrder ? 1.5 : 3.5) : (mutedHigh + mutedLow) * 0.5
  // The finger on the bass note would have to keep clear of the next string.
  const opensAfterBass = Boolean(shape[played.at(-1)!]) && shape[played.at(-1)! - 1] === 0
  const barsWithOpen = hasOpen && fingers === FINGERS && pressed.length > FINGERS
  return (
    (inOrder && Math.min(...sounding) % 12 !== root ? 100 : 0) +
    gaps * 20 +
    muted +
    (hasOpen ? high * 0.5 + Math.max(0, high - 4) * 2 : low * 1.5) +
    fingers * 0.8 +
    (high - low) * 0.7 +
    (inOrder ? (sounding.length - new Set(sounding).size) * 2 : 0) +
    (missing.length ? 1.5 : 0) +
    (isStretched ? between * 1.5 : 0) +
    (inOrder && opensAfterBass ? 4 : 0) +
    (barsWithOpen ? 4 : 0) +
    (fingers >= FINGERS - 1 && high - low === REACH - 1 ? 4 : 0)
  )
}

/** Finds ways to play a chord, the most usual first. */
export function findShapes(strings: number[], root: number, id: ChordType): Shape[] {
  const type = typeOf(id)
  const notes = type.steps.map(step => (root + step) % 12)
  const chord = { root, notes, spare: canDropFifth(type) ? (root + 7) % 12 : null }
  const found: { shape: Shape; cost: number }[] = []
  for (let first = 1; first <= LAST_FRET; first++) {
    const frets = [0, ...Array.from({ length: Math.min(REACH, LAST_FRET - first + 1) }, (_, index) => first + index)]
    const choices = strings.map((open): Shape => [null, ...frets.filter(fret => notes.includes((open + fret) % 12))])
    for (const shape of combine(choices)) {
      // Those without this fret are found from another one, and those with only open strings the first time.
      if (!shape.includes(first) && (first > 1 || shape.some(Boolean))) continue
      const price = cost(strings, shape, chord)
      if (price !== null) found.push({ shape, cost: price })
    }
  }
  const shapes: Shape[] = []
  for (const { shape } of found.sort((a, b) => a.cost - b.cost)) {
    if (shapes.length === MOST_SHAPES) break
    // One that only leaves out strings of a better one is no other way to play it.
    if (!shapes.some(better => shape.every((fret, string) => fret === null || fret === better[string]))) shapes.push(shape)
  }
  return shapes
}
