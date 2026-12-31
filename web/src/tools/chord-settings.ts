import { TUNINGS } from '../editor/tunings.ts'
import { CHORD_TYPES, type ChordType } from './chords.ts'

export interface ChordSettings {
  mode: 'shapes' | 'name'
  tuning: string
  /** 0 is C. */
  root: number
  type: ChordType
}

export const DEFAULT_CHORDS: ChordSettings = { mode: 'shapes', tuning: 'Standard', root: 0, type: '' }

export function readChords(stored: string | null): ChordSettings {
  try {
    const { mode, tuning, root, type } = JSON.parse(stored ?? '{}') as ChordSettings
    const fits =
      (mode === 'shapes' || mode === 'name') &&
      TUNINGS.some(([name]) => name === tuning) &&
      Number.isInteger(root) && root >= 0 && root < 12 &&
      CHORD_TYPES.some(({ id }) => id === type)
    if (fits) return { mode, tuning, root, type }
  } catch {
    // Unreadable settings are the same as none.
  }
  return DEFAULT_CHORDS
}
