import type { model } from '@coderline/alphatab'
import { FRETS, type Mark } from '../jam/neck.ts'

/** What the neck shows: one staff, and the notes heard on it. */
export interface NeckView {
  /** MIDI notes of the open strings, the highest first. */
  strings: number[]
  capo: number
  /** The last fret the song needs. */
  frets: number
  /** The tonic of the key signature, to spell notes by. 0 is C. */
  key: number
  /** Frets count from the nut, not the capo. The note is -1 for a dead note. */
  marks: Mark[]
  /** The other places played in the bar. */
  rest: Mark[]
  /** Frets pressed anywhere in the bar, so a window on the neck can hold still through it. */
  barFrets: number[]
}

export function neckStaff(score: model.Score, shownTracks: number[]): model.Staff | undefined {
  return shownTracks.flatMap(index => score.tracks[index]?.staves ?? []).find(staff => staff.isStringed && !staff.isPercussion)
}

const notesOf = (bar: model.Bar) => bar.voices.flatMap(voice => voice.beats.flatMap(beat => beat.notes))

/** Where a note is on the neck, or null if it has no place there. */
function placeOf(staff: model.Staff, { string, fret }: model.Note): { string: number; fret: number } | null {
  const strings = staff.tuning.length
  // alphaTab counts strings from the lowest, the neck from the highest.
  return string >= 1 && string <= strings && fret >= 0 ? { string: strings - string + 1, fret: staff.capo + fret } : null
}

const lastFrets = new WeakMap<model.Staff, number>()
function lastFret(staff: model.Staff): number {
  let last = lastFrets.get(staff)
  if (last === undefined) {
    last = staff.bars.flatMap(notesOf).reduce((most, note) => Math.max(most, placeOf(staff, note)?.fret ?? 0), FRETS)
    lastFrets.set(staff, last)
  }
  return last
}

function marksOf(staff: model.Staff, notes: model.Note[], kind: Mark['kind']): Map<string, Mark> {
  const marks = new Map<string, Mark>()
  for (const note of notes) {
    const place = placeOf(staff, note)
    if (place) marks.set(`${place.string}-${place.fret}`, { ...place, note: note.isDead ? -1 : note.realValue % 12, kind, coming: false })
  }
  return marks
}

export function heardNeck(staff: model.Staff, beats: model.Beat[]): NeckView {
  const marks = marksOf(staff, beats.flatMap(beat => beat.notes), 'heard')
  const bar = beats[0]?.voice.bar
  const rest = marksOf(staff, bar ? notesOf(bar) : [], 'bar')
  for (const place of marks.keys()) rest.delete(place)
  return {
    strings: staff.tuning,
    capo: staff.capo,
    frets: lastFret(staff),
    key: ((((bar?.keySignature ?? 0) * 7) % 12) + 12) % 12,
    marks: [...marks.values()],
    rest: [...rest.values()],
    barFrets: bar ? [...new Set(notesOf(bar).flatMap(note => placeOf(staff, note)?.fret || []))].sort((a, b) => a - b) : [],
  }
}

interface WindowInput {
  barFrets: number[]
  beatFrets: number[]
  /** How many frets the window normally shows. */
  span: number
  frets: number
}

/** The part of the neck to show. It stays put while the notes fit, so it does not jump on every note. */
export function neckWindow(first: number, { barFrets, beatFrets, span, frets }: WindowInput): { first: number; span: number } {
  const width = (places: number[]) => (places.length ? Math.max(...places) - Math.min(...places) + 1 : 0)
  const wanted = width(barFrets) > span ? beatFrets : barFrets
  if (!wanted.length) return { first, span }
  const low = Math.min(...wanted)
  const high = Math.max(...wanted)
  if (width(wanted) > span) return { first: low, span: width(wanted) }
  if (low >= first && high < first + span) return { first, span }
  // One fret of room below, where there is some.
  return { first: Math.max(1, Math.min(Math.max(low - 1, high - span + 1), frets - span + 1)), span }
}
