import { ROOTS } from './chords.ts'

export interface QuizSettings {
  mode: 'find' | 'name'
  tuning: string
  /** The name of one of the ranges. */
  range: string
  /** Counted from 1, the highest. */
  strings: number[]
  accidentals: boolean
}

export const RANGES: { name: string; from: number; to: number }[] = [
  { name: '0–5', from: 0, to: 5 },
  { name: '0–12', from: 0, to: 12 },
  { name: '5–12', from: 5, to: 12 },
  { name: '0–15', from: 0, to: 15 },
]

export const rangeOf = (settings: QuizSettings) => RANGES.find(({ name }) => name === settings.range)!

export interface Question {
  /** Counted from 1, the highest. */
  string: number
  /** Where the note is on the string, the lowest fret first. */
  frets: number[]
  /** 0 is C. */
  note: number
  /** One spelling of the note, such as D♭. */
  name: string
}

/** Everything that can be asked. `tuning` is MIDI notes, the highest string first. */
export function questionsFor(tuning: number[], settings: QuizSettings): Question[] {
  const { from, to } = rangeOf(settings)
  const questions: Question[] = []
  for (const string of settings.strings) {
    for (let fret = from; fret <= to; fret++) {
      const note = (tuning[string - 1]! + fret) % 12
      if (!settings.accidentals && ROOTS[note]!.length > 1) continue
      const same = settings.mode === 'find' && questions.find(other => other.string === string && other.note === note)
      if (same) same.frets.push(fret)
      else questions.push({ string, frets: [fret], note, name: ROOTS[note]![0]! })
    }
  }
  return questions
}

/** Picks by weight, and never the same note twice in a row if there is another. */
export function pickQuestion(questions: Question[], weightOf: (question: Question) => number, last: Question | null, random: () => number): Question {
  const others = questions.filter(({ note }) => note !== last?.note)
  const choice = others.length ? others : questions
  let left = random() * choice.reduce((sum, question) => sum + weightOf(question), 0)
  const picked = choice.find(question => (left -= weightOf(question)) < 0) ?? choice.at(-1)!
  const names = ROOTS[picked.note]!
  return { ...picked, name: names[Math.floor(random() * names.length)]! }
}

export type Weights = Record<string, number>

export const FIRST_WEIGHT = 4
export const MOST_WEIGHT = 8
const QUICK_MS = 5000

/** Tunings that share an open string share what is known about it. */
export const weightKey = (mode: QuizSettings['mode'], open: number, fret: number): string => `${mode} ${open} ${fret}`

export function nextWeight(weight: number, missed: boolean, ms: number): number {
  if (missed) return Math.min(MOST_WEIGHT, weight * 2)
  return ms <= QUICK_MS ? Math.max(1, weight / 2) : weight
}
