import { nameAbove, QUALITIES, type Quality } from '../jam/theory.ts'

/** Jam has no backing for the ones after its own. */
export type ChordType = Quality | 'dim' | 'aug' | 'sus2' | 'add9' | '7sus4'

interface TypeOfChord {
  id: ChordType
  /** For a list to choose from. */
  name: string
  /** Semitones above the root. */
  steps: number[]
  /** How many letters each step is above the root. */
  letters: number[]
}

const own = (id: Quality, name: string): TypeOfChord => ({ id, name, steps: QUALITIES[id].steps, letters: QUALITIES[id].letters })

export const CHORD_TYPES: TypeOfChord[] = [
  own('', 'major'),
  own('m', 'minor (m)'),
  own('7', '7'),
  own('m7', 'm7'),
  own('maj7', 'maj7'),
  own('5', 'power chord (5)'),
  own('sus4', 'sus4'),
  { id: 'sus2', name: 'sus2', steps: [0, 2, 7], letters: [0, 1, 4] },
  { id: 'add9', name: 'add9', steps: [0, 4, 7, 2], letters: [0, 2, 4, 1] },
  own('6', '6'),
  own('m6', 'm6'),
  own('9', '9'),
  own('m9', 'm9'),
  { id: '7sus4', name: '7sus4', steps: [0, 5, 7, 10], letters: [0, 3, 4, 6] },
  { id: 'dim', name: 'diminished (dim)', steps: [0, 3, 6], letters: [0, 2, 4] },
  own('dim7', 'dim7'),
  own('m7b5', 'm7♭5'),
  { id: 'aug', name: 'augmented (aug)', steps: [0, 4, 8], letters: [0, 2, 4] },
]

export interface NamedChord {
  /** 0 is C. */
  root: number
  type: ChordType
  /** As shown, such as D/F♯. */
  name: string
}

/** The usual name first. */
export const ROOTS = [['C'], ['C♯', 'D♭'], ['D'], ['E♭', 'D♯'], ['E'], ['F'], ['F♯', 'G♭'], ['G'], ['A♭', 'G♯'], ['A'], ['B♭', 'A♯'], ['B']]
const FIFTH = 7

/** A note outside any chord. */
export const plainNote = (note: number): string => ROOTS[note]![0]!

export const typeOf = (id: ChordType): TypeOfChord => CHORD_TYPES.find(type => type.id === id)!

/** The fifth can be left out of a chord with enough other notes. */
export const canDropFifth = ({ steps }: { steps: number[] }): boolean => steps.length >= 4 && steps.includes(FIFTH)

/** The spelling of a root that needs the fewest sharps and flats. */
function rootName(root: number, type: TypeOfChord): string {
  const cost = (name: string) =>
    type.steps.reduce((sum, step) => {
      const note = nameAbove(name, root, (root + step) % 12, type)
      return sum + (note === null ? 10 : note.length - 1)
    }, 0)
  return ROOTS[root]!.toSorted((a, b) => cost(a) - cost(b))[0]!
}

/** How the root of a chord is written. */
export const rootOf = (root: number, id: ChordType): string => rootName(root, typeOf(id))

export function chordOf(root: number, id: ChordType): NamedChord {
  return { root, type: id, name: rootOf(root, id) + id.replace('b5', '♭5') }
}

/** Names any note as it is written in a chord. */
export function noteIn({ root, type: id }: NamedChord, note: number): string {
  const type = typeOf(id)
  return nameAbove(rootName(root, type), root, note, type) ?? plainNote(note)
}

/** The name with another bass note than the root, such as D/F♯. */
export const overBass = (chord: NamedChord, bass: number): string => (bass === chord.root ? chord.name : `${chord.name}/${noteIn(chord, bass)}`)

export const spelled = (chord: NamedChord): string[] => typeOf(chord.type).steps.map(step => noteIn(chord, (chord.root + step) % 12))

/** Finds names for MIDI notes sounding together, the likeliest first. Without `hasBass`, the lowest note says nothing. */
export function nameChord(sounding: number[], hasBass = true): { notes: string[]; names: NamedChord[] } {
  const heard = [...new Set(sounding.toSorted((a, b) => a - b).map(note => note % 12))]
  const bass = heard[0]
  const found = CHORD_TYPES.flatMap(type =>
    heard.flatMap(root => {
      const steps = heard.map(note => (note - root + 12) % 12)
      if (!steps.every(step => type.steps.includes(step))) return []
      const missing = type.steps.filter(step => !steps.includes(step))
      if (missing.length && !(canDropFifth(type) && missing.length === 1 && missing[0] === FIFTH)) return []
      const chord = chordOf(root, type.id)
      const name = hasBass ? overBass(chord, bass!) : chord.name
      return [{ chord: { ...chord, name }, rank: (missing.length ? 2 : 0) + (hasBass && root !== bass ? 1 : 0) }]
    }),
  )
  const names = found.toSorted((a, b) => a.rank - b.rank).map(({ chord }) => chord)
  return { notes: heard.map(note => (names[0] ? noteIn(names[0], note) : plainNote(note))), names }
}
