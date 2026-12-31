import { TUNINGS } from '../editor/tunings.ts'
import { MOST_WEIGHT, RANGES, type QuizSettings, type Weights } from './quiz.ts'

export const DEFAULT_QUIZ: QuizSettings = { mode: 'find', tuning: 'Standard', range: '0–12', strings: [1, 2, 3, 4, 5, 6], accidentals: false }

export interface SavedQuiz {
  settings: QuizSettings
  weights: Weights
}

function readSettings(saved: QuizSettings | undefined): QuizSettings {
  if (!saved) return DEFAULT_QUIZ
  const { mode, tuning, range, strings, accidentals } = saved
  const count = TUNINGS.find(([name]) => name === tuning)?.[1].length ?? 0
  const fits =
    (mode === 'find' || mode === 'name') &&
    RANGES.some(({ name }) => name === range) &&
    typeof accidentals === 'boolean' &&
    Array.isArray(strings) && strings.length > 0 && new Set(strings).size === strings.length &&
    strings.every(string => Number.isInteger(string) && string >= 1 && string <= count)
  return fits ? { mode, tuning, range, strings, accidentals } : DEFAULT_QUIZ
}

/** Leaves out the damaged ones. */
export const readWeights = (saved: Weights | undefined): Weights =>
  Object.fromEntries(Object.entries(saved ?? {}).filter(([, weight]) => typeof weight === 'number' && weight >= 1 && weight <= MOST_WEIGHT))

export function readQuiz(stored: string | null): SavedQuiz {
  try {
    const { settings, weights } = JSON.parse(stored ?? '{}') as Partial<SavedQuiz>
    return { settings: readSettings(settings), weights: readWeights(weights) }
  } catch {
    // Unreadable settings are the same as none.
    return { settings: DEFAULT_QUIZ, weights: {} }
  }
}
