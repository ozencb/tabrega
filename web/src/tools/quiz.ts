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

export function pickWeighted<T>(items: T[], weightOf: (item: T) => number, random: () => number): T {
  let left = random() * items.reduce((sum, item) => sum + weightOf(item), 0)
  return items.find(item => (left -= weightOf(item)) < 0) ?? items.at(-1)!
}

/** Picks by weight, and never the same note twice in a row if there is another. */
export function pickQuestion(questions: Question[], weightOf: (question: Question) => number, last: Question | null, random: () => number): Question {
  const others = questions.filter(({ note }) => note !== last?.note)
  const picked = pickWeighted(others.length ? others : questions, weightOf, random)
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

export const ROUND = 20

export interface Round<Q = Question> {
  question: Q
  /** Counted from 1. */
  number: number
  state: 'asking' | 'right' | 'shown' | 'done'
  missed: boolean
  /** When the clock last started, or null while it stands still. */
  since: number | null
  /** Time on this question before that. */
  spent: number
  results: { question: Q; missed: boolean; ms: number }[]
}

const ask = <Q>(question: Q, number: number, results: Round<Q>['results'], now: number): Round<Q> => ({
  question, number, state: 'asking', missed: false, since: now, spent: 0, results,
})

export const startRound = <Q>(question: Q, now: number): Round<Q> => ask(question, 1, [], now)

const spentBy = ({ since, spent }: Round<unknown>, now: number): number => spent + (since === null ? 0 : now - since)

function settle<Q>(round: Round<Q>, state: 'right' | 'shown', missed: boolean, now: number): Round<Q> {
  const spent = spentBy(round, now)
  return { ...round, state, missed, since: null, spent, results: [...round.results, { question: round.question, missed, ms: spent }] }
}

export function answer<Q>(round: Round<Q>, right: boolean, now: number): Round<Q> {
  if (round.state !== 'asking') return round
  return right ? settle(round, 'right', round.missed, now) : { ...round, missed: true }
}

export const showAnswer = <Q>(round: Round<Q>, now: number): Round<Q> => (round.state === 'asking' ? settle(round, 'shown', true, now) : round)

export function advance<Q>(round: Round<Q>, next: Q, now: number): Round<Q> {
  if (round.state === 'asking' || round.state === 'done') return round
  return round.number === ROUND ? { ...round, state: 'done' } : ask(next, round.number + 1, round.results, now)
}

export const pause = <Q>(round: Round<Q>, now: number): Round<Q> => (round.since === null ? round : { ...round, since: null, spent: spentBy(round, now) })

export const resume = <Q>(round: Round<Q>, now: number): Round<Q> => (round.state === 'asking' && round.since === null ? { ...round, since: now } : round)

export function summary({ results }: Round): { right: number; averageMs: number; missed: Question[] } {
  const missed = results.filter(result => result.missed).map(({ question }) => question)
  return {
    right: results.length - missed.length,
    averageMs: results.reduce((sum, { ms }) => sum + ms, 0) / results.length,
    missed: missed.filter((question, at) => missed.findIndex(({ string, frets }) => string === question.string && frets[0] === question.frets[0]) === at),
  }
}
