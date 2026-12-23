import { chordNotes, noteName, parentKey, role, scaleNotes, type Chord, type Quality, type ScaleId } from './theory.ts'

export interface KeyChord {
  /** 0 is C. */
  root: number
  name: string
  numeral: string
}

export interface Segment {
  ring: 'major' | 'minor'
  /** Fifths above C. */
  index: number
  label: string
  home: boolean
  used: boolean
  current: boolean
  next: boolean
}

export interface Cell {
  note: number
  role: string
  name: string
  chord: boolean
  scale: boolean
}

/** Scales short of seven notes take their chords from the full scale they come from. */
const FULL: Partial<Record<ScaleId, ScaleId>> = { 'major-pentatonic': 'major', 'minor-pentatonic': 'minor', blues: 'minor' }
const MAJOR = [0, 2, 4, 5, 7, 9, 11]
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']
const MAJOR_LABELS = ['C', 'G', 'D', 'A', 'E', 'B', 'F♯/G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F']
const MINOR_LABELS = ['Am', 'Em', 'Bm', 'F♯m', 'C♯m', 'G♯m', 'E♭m', 'B♭m', 'Fm', 'Cm', 'Gm', 'Dm']
const MINOR: Quality[] = ['m', 'm6', 'm7', 'm7b5', 'dim7', 'm9']

/** A fifth is seven semitones, and taking seven of them undoes itself. */
const fifths = (note: number): number => (note * 7) % 12

export function keyChords(key: number, scale: ScaleId): KeyChord[] {
  const full = FULL[scale] ?? scale
  const notes = scaleNotes(key, full)
  return notes.map((root, degree) => {
    const above = (steps: number) => (notes[(degree + steps) % 7]! - root + 12) % 12
    const third = above(2)
    const fifth = above(4)
    const sign = fifth === 6 ? '°' : fifth === 8 ? '+' : ''
    const off = (root - key + 12) % 12 - MAJOR[degree]!
    const numeral = third === 3 ? ROMAN[degree]!.toLowerCase() : ROMAN[degree]!
    return {
      root,
      name: noteName(root, key, full, null) + (sign || (third === 3 ? 'm' : '')),
      numeral: (off < 0 ? '♭' : off > 0 ? '♯' : '') + numeral + sign,
    }
  })
}

export function notesOutside(chord: Chord, key: number, scale: ScaleId): number[] {
  const inKey = scaleNotes(key, FULL[scale] ?? scale)
  return chordNotes(chord).filter(note => !inKey.includes(note))
}

export function circleSegments({ key, scale, chords, current, next }: { key: number; scale: ScaleId; chords: Chord[]; current: Chord; next: Chord | null }): Segment[] {
  const home = fifths(parentKey(key, scale))
  const inKey = scaleNotes(key, FULL[scale] ?? scale)
  const isMinor = ({ root, quality }: Chord) => {
    if (quality !== '5' && quality !== 'sus4') return MINOR.includes(quality)
    // With no third of its own, a chord takes the one the key gives its root.
    return inKey.includes((root + 3) % 12) && !inKey.includes((root + 4) % 12)
  }
  /** A minor chord sits inside its relative major, three semitones up. */
  const placeOf = (chord: Chord) => (isMinor(chord) ? `minor ${fifths((chord.root + 3) % 12)}` : `major ${fifths(chord.root)}`)
  const used = new Set(chords.map(placeOf))
  return (['major', 'minor'] as const).flatMap(ring =>
    (ring === 'major' ? MAJOR_LABELS : MINOR_LABELS).map((label, index) => {
      const place = `${ring} ${index}`
      return { ring, index, label, home: index === home, used: used.has(place), current: placeOf(current) === place, next: next !== null && placeOf(next) === place }
    }),
  )
}

export function intervalCells(chord: Chord, key: number, scale: ScaleId): Cell[] {
  const inChord = chordNotes(chord)
  const inScale = scaleNotes(key, scale)
  return Array.from({ length: 12 }, (_, step) => {
    const note = (chord.root + step) % 12
    return { note, role: role(note, chord.root), name: noteName(note, key, scale, chord), chord: inChord.includes(note), scale: inScale.includes(note) }
  })
}
