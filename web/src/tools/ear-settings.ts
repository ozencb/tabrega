import { TUNINGS } from '../editor/tunings.ts'
import { LEVELS, type EarSettings, type Exercise } from './ear.ts'
import { readWeights } from './quiz-settings.ts'
import type { Weights } from './quiz.ts'

export const DEFAULT_EAR: EarSettings = { exercise: 'intervals', levels: { intervals: 1, chords: 1, phrases: 1 }, direction: 'up', tuning: 'Standard' }

export interface SavedEar {
  settings: EarSettings
  weights: Weights
}

const EXERCISES: Exercise[] = ['intervals', 'chords', 'phrases']

function readSettings(saved: EarSettings | undefined): EarSettings {
  if (!saved?.levels) return DEFAULT_EAR
  const { exercise, levels, direction, tuning } = saved
  const fits =
    EXERCISES.includes(exercise) &&
    ['up', 'down', 'together', 'mix'].includes(direction) &&
    TUNINGS.some(([name]) => name === tuning) &&
    EXERCISES.every(name => Number.isInteger(levels[name]) && levels[name] >= 1 && levels[name] <= LEVELS[name].length)
  return fits ? { exercise, levels: { intervals: levels.intervals, chords: levels.chords, phrases: levels.phrases }, direction, tuning } : DEFAULT_EAR
}

export function readEar(stored: string | null): SavedEar {
  try {
    const { settings, weights } = JSON.parse(stored ?? '{}') as Partial<SavedEar>
    return { settings: readSettings(settings), weights: readWeights(weights) }
  } catch {
    // Unreadable settings are the same as none.
    return { settings: DEFAULT_EAR, weights: {} }
  }
}
