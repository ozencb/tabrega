import { chordNotes, scaleNotes, type Chord, type ScaleId } from './theory.ts'

export const FRETS = 15
/** How many frets one position shows. */
export const POSITION_FRETS = 5
export const LAST_POSITION = FRETS - POSITION_FRETS + 1

/** MIDI notes, the highest string first. */
export const TUNINGS = {
  guitar: { name: 'Guitar', strings: [64, 59, 55, 50, 45, 40] },
  'guitar-drop-d': { name: 'Guitar, drop D', strings: [64, 59, 55, 50, 45, 38] },
  'guitar-half-down': { name: 'Guitar, half step down', strings: [63, 58, 54, 49, 44, 39] },
  bass: { name: 'Bass', strings: [43, 38, 33, 28] },
  'bass-drop-d': { name: 'Bass, drop D', strings: [43, 38, 33, 26] },
} satisfies Record<string, { name: string; strings: number[] }>

export type TuningId = keyof typeof TUNINGS

export interface Layers {
  scale: boolean
  chord: boolean
  next: boolean
}

export interface Mark {
  /** Counted from 1, the highest string. */
  string: number
  fret: number
  /** 0 is C. */
  note: number
  kind: 'root' | 'chord' | 'scale' | 'next' | 'heard' | 'bar'
  /** New in the next chord, and one fret from a note of this one. */
  coming: boolean
}

interface NeckInput {
  tuning: TuningId
  key: number
  scale: ScaleId
  chord: Chord
  next: Chord | null
  layers: Layers
}

export function neckMarks({ tuning, key, scale, chord, next, layers }: NeckInput): Mark[] {
  const inChord = chordNotes(chord)
  const inScale = scaleNotes(key, scale)
  const inNext = next && layers.next ? chordNotes(next) : []
  const root = layers.chord ? chord.root : layers.scale ? key : null

  return TUNINGS[tuning].strings.flatMap((open, index) => {
    const noteAt = (fret: number) => (open + fret) % 12
    const holdsChordNote = (fret: number) => fret >= 0 && fret <= FRETS && inChord.includes(noteAt(fret))
    return Array.from({ length: FRETS + 1 }, (_, fret): Mark | null => {
      const note = noteAt(fret)
      const coming = inNext.includes(note) && !inChord.includes(note) && (holdsChordNote(fret - 1) || holdsChordNote(fret + 1))
      const kind =
        note === root ? 'root' : layers.chord && inChord.includes(note) ? 'chord' : layers.scale && inScale.includes(note) ? 'scale' : coming ? 'next' : null
      return kind && { string: index + 1, fret, note, kind, coming }
    }).filter(mark => mark !== null)
  })
}
