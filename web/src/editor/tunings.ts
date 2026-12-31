export const TUNINGS: [string, string[]][] = [
  ['Standard', ['E4', 'B3', 'G3', 'D3', 'A2', 'E2']],
  ['Drop D', ['E4', 'B3', 'G3', 'D3', 'A2', 'D2']],
  ['Half step down', ['Eb4', 'Bb3', 'Gb3', 'Db3', 'Ab2', 'Eb2']],
  ['Whole step down', ['D4', 'A3', 'F3', 'C3', 'G2', 'D2']],
  ['Open G', ['D4', 'B3', 'G3', 'D3', 'G2', 'D2']],
  ['Open D', ['D4', 'A3', 'F#3', 'D3', 'A2', 'D2']],
  ['DADGAD', ['D4', 'A3', 'G3', 'D3', 'A2', 'D2']],
  ['7 strings', ['E4', 'B3', 'G3', 'D3', 'A2', 'E2', 'B1']],
  ['Bass', ['G2', 'D2', 'A1', 'E1']],
  ['Bass, drop D', ['G2', 'D2', 'A1', 'D1']],
  ['Bass, 5 strings', ['G2', 'D2', 'A1', 'E1', 'B0']],
  ['Ukulele', ['A4', 'E4', 'C4', 'G4']],
]

const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** The MIDI note of a string such as Eb4. */
export function pitch(name: string): number {
  const [, letter = 'C', accidental, octave] = /^([A-G])([#b]?)(\d)$/.exec(name) ?? []
  return 12 * (Number(octave) + 1) + SEMITONES[letter]! + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0)
}
