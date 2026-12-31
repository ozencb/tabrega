export type ScaleId =
  | 'major-pentatonic' | 'minor-pentatonic' | 'blues' | 'major' | 'minor' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'harmonic-minor' | 'phrygian-dominant'

export interface Scale {
  id: ScaleId
  name: string
  /** Semitones above the key. */
  steps: number[]
}

export type Quality = '' | 'm' | '5' | '6' | 'm6' | '7' | 'maj7' | 'm7' | 'm7b5' | 'dim7' | 'sus4' | '9' | 'm9'

export interface Chord {
  /** 0 is C. */
  root: number
  quality: Quality
  /** As shown, such as B♭maj7. */
  name: string
}

/** `letters` says how many letters each step is above the key, and `parent` how far the major key with the same notes is. */
interface ScaleSpelling extends Scale {
  letters: number[]
  parent: number
}

const SEVEN = [0, 1, 2, 3, 4, 5, 6]

const SPELLINGS: ScaleSpelling[] = [
  { id: 'major-pentatonic', name: 'major pentatonic', steps: [0, 2, 4, 7, 9], letters: [0, 1, 2, 4, 5], parent: 0 },
  { id: 'minor-pentatonic', name: 'minor pentatonic', steps: [0, 3, 5, 7, 10], letters: [0, 2, 3, 4, 6], parent: 3 },
  { id: 'blues', name: 'blues', steps: [0, 3, 5, 6, 7, 10], letters: [0, 2, 3, 4, 4, 6], parent: 3 },
  { id: 'major', name: 'major', steps: [0, 2, 4, 5, 7, 9, 11], letters: SEVEN, parent: 0 },
  { id: 'minor', name: 'minor', steps: [0, 2, 3, 5, 7, 8, 10], letters: SEVEN, parent: 3 },
  { id: 'dorian', name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10], letters: SEVEN, parent: 10 },
  { id: 'phrygian', name: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10], letters: SEVEN, parent: 8 },
  { id: 'lydian', name: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11], letters: SEVEN, parent: 7 },
  { id: 'mixolydian', name: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10], letters: SEVEN, parent: 5 },
  { id: 'harmonic-minor', name: 'harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11], letters: SEVEN, parent: 3 },
  { id: 'phrygian-dominant', name: 'Phrygian dominant', steps: [0, 1, 4, 5, 7, 8, 10], letters: SEVEN, parent: 8 },
]

export const SCALES: Scale[] = SPELLINGS

export const QUALITIES: Record<Quality, { steps: number[]; letters: number[]; also: string[] }> = {
  '': { steps: [0, 4, 7], letters: [0, 2, 4], also: ['maj', 'M'] },
  m: { steps: [0, 3, 7], letters: [0, 2, 4], also: ['min', 'mi', '-'] },
  '5': { steps: [0, 7], letters: [0, 4], also: [] },
  '6': { steps: [0, 4, 7, 9], letters: [0, 2, 4, 5], also: ['maj6', 'M6'] },
  m6: { steps: [0, 3, 7, 9], letters: [0, 2, 4, 5], also: ['min6', 'mi6', '-6'] },
  '7': { steps: [0, 4, 7, 10], letters: [0, 2, 4, 6], also: [] },
  maj7: { steps: [0, 4, 7, 11], letters: [0, 2, 4, 6], also: ['ma7', 'M7', 'Δ7', 'Δ'] },
  m7: { steps: [0, 3, 7, 10], letters: [0, 2, 4, 6], also: ['min7', 'mi7', '-7'] },
  m7b5: { steps: [0, 3, 6, 10], letters: [0, 2, 4, 6], also: ['min7b5', 'mi7b5', '-7b5', 'ø', 'ø7'] },
  dim7: { steps: [0, 3, 6, 9], letters: [0, 2, 4, 6], also: ['°7', 'o7'] },
  sus4: { steps: [0, 5, 7], letters: [0, 3, 4], also: ['sus'] },
  '9': { steps: [0, 4, 7, 10, 2], letters: [0, 2, 4, 6, 1], also: [] },
  m9: { steps: [0, 3, 7, 10, 2], letters: [0, 2, 4, 6, 1], also: ['min9', 'mi9', '-9'] },
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
const NATURAL = [0, 2, 4, 5, 7, 9, 11]
const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B']
/** F, B♭, E♭, A♭ and D♭ major. */
const FLAT_KEYS = [5, 10, 3, 8, 1]
const ROLES = ['R', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♭6', '6', '♭7', '7']

const wrap = (note: number): number => ((note % 12) + 12) % 12
const spellingOf = (scale: ScaleId): ScaleSpelling => SPELLINGS.find(({ id }) => id === scale)!

export function parseChord(text: string): Chord | null {
  const [, letter, accidental = '', rest = ''] = /^([A-Ga-g])([b♭#♯]?)(\S*)$/.exec(text.trim()) ?? []
  if (!letter) return null
  const wanted = rest.replaceAll('♭', 'b')
  const quality = (Object.keys(QUALITIES) as Quality[]).find(key => key === wanted || QUALITIES[key].also.includes(wanted))
  if (quality === undefined) return null
  const sign = accidental && ('b♭'.includes(accidental) ? '♭' : '♯')
  const name = letter.toUpperCase()
  const root = wrap(NATURAL[LETTERS.indexOf(name)]! + (sign === '♭' ? -1 : sign === '♯' ? 1 : 0))
  return { root, quality, name: `${name}${sign}${quality.replace('b5', '♭5')}` }
}

export const chordNotes = ({ root, quality }: Chord): number[] => QUALITIES[quality].steps.map(step => wrap(root + step))

export const scaleNotes = (key: number, scale: ScaleId): number[] => spellingOf(scale).steps.map(step => wrap(key + step))

/** The major key with the same notes. */
export const parentKey = (key: number, scale: ScaleId): number => wrap(key + spellingOf(scale).parent)

function plainName(note: number, key: number, scale: ScaleId): string {
  return (FLAT_KEYS.includes(parentKey(key, scale)) ? FLATS : SHARPS)[note]!
}

export const keyName = (key: number, scale: ScaleId): string => plainName(key, key, scale)

/** Names a note by its letter above a root, or gives up if that takes a double sharp or flat. */
export function nameAbove(rootName: string, root: number, note: number, { steps, letters }: { steps: number[]; letters: number[] }): string | null {
  const index = steps.indexOf(wrap(note - root))
  if (index < 0) return null
  const letter = (LETTERS.indexOf(rootName[0]!) + letters[index]!) % 7
  const off = wrap(note - NATURAL[letter]!)
  return off === 0 ? LETTERS[letter]! : off === 1 ? `${LETTERS[letter]}♯` : off === 11 ? `${LETTERS[letter]}♭` : null
}

export function noteName(note: number, key: number, scale: ScaleId, chord: Chord | null): string {
  return (
    (chord && nameAbove(chord.name, chord.root, note, QUALITIES[chord.quality])) ??
    nameAbove(keyName(key, scale), key, note, spellingOf(scale)) ??
    plainName(note, key, scale)
  )
}

/** Moves a chord into another key, and names it for that key. */
export function moveChord(chord: Chord, semitones: number, key: number, scale: ScaleId): Chord {
  const root = wrap(chord.root + semitones)
  return parseChord(noteName(root, key, scale, null) + chord.quality)!
}

export const role = (note: number, root: number): string => ROLES[wrap(note - root)]!
