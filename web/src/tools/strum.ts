import type { Shape } from './shapes.ts'

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const pitchName = (note: number) => `${NAMES[note % 12]}${Math.floor(note / 12) - 1}`

/** The highest string of a bass is below this, and the lowest of a ukulele above. */
const MIDDLE_C = 60
const BASS_TOP = 50

export function instrument(strings: number[]): string {
  if (strings[0]! < BASS_TOP) return 'electricbassfinger'
  return Math.min(...strings) >= MIDDLE_C ? 'acousticguitarnylon' : 'acousticguitarsteel'
}

/** One bar in alphaTex that strums a shape once, from the lowest string to the highest. */
export function strumTex(strings: number[], shape: Shape): string {
  const notes = shape.flatMap((fret, string) => (fret === null ? [] : `${fret}.${string + 1}`))
  return `\\tempo 90\n\\instrument ${instrument(strings)}\n\\tuning (${strings.map(pitchName).join(' ')})\n(${notes.join(' ')}).1{bd 60} |`
}
