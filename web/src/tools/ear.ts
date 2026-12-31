import { pitch, TUNINGS } from '../editor/tunings.ts'
import { typeOf, type ChordType } from './chords.ts'
import { FIRST_WEIGHT, pickWeighted, type Weights } from './quiz.ts'
import { findShapes, shapeNotes } from './shapes.ts'

export type Exercise = 'intervals' | 'chords' | 'phrases'
export type Direction = 'up' | 'down' | 'together' | 'mix'

const DIRECTIONS = ['up', 'down', 'together'] as const

export const INTERVALS = [
  'Minor 2nd', 'Major 2nd', 'Minor 3rd', 'Major 3rd', 'Perfect 4th', 'Tritone', 'Perfect 5th', 'Minor 6th', 'Major 6th', 'Minor 7th', 'Major 7th', 'Octave',
].map((name, index) => ({ steps: index + 1, name }))

const TRIADS: ChordType[] = ['', 'm']
const SEVENTHS: ChordType[] = [...TRIADS, '7', 'maj7', 'm7']
const OTHERS: ChordType[] = [...SEVENTHS, 'sus2', 'sus4', 'dim', 'aug']
const MAJOR = [0, 2, 4, 5, 7, 9, 11]

/** What each level has. In semitones for intervals and phrases. */
export const LEVELS: { intervals: number[][]; chords: ChordType[][]; phrases: { notes: number; from: number[] }[] } = {
  intervals: [[2, 4, 5, 7, 12], [1, 2, 3, 4, 5, 7, 9, 12], INTERVALS.map(({ steps }) => steps)],
  chords: [TRIADS, SEVENTHS, OTHERS, [...OTHERS, 'dim7', 'm7b5']],
  phrases: [
    { notes: 3, from: MAJOR.slice(0, 5) },
    { notes: 4, from: MAJOR },
    { notes: 5, from: MAJOR },
    { notes: 5, from: Array.from({ length: 12 }, (_, step) => step) },
  ],
}

export interface EarSettings {
  exercise: Exercise
  /** Counted from 1. */
  levels: Record<Exercise, number>
  direction: Direction
  tuning: string
}

export type EarQuestion =
  | { kind: 'intervals'; answer: string; low: number; steps: number; direction: 'up' | 'down' | 'together' }
  | { kind: 'chords'; answer: string; root: number; type: ChordType }
  | { kind: 'phrases'; notes: number[] }

const LOWEST = 40
const HIGHEST = 64
const STANDARD = TUNINGS[0]![1].map(pitch)
/** Phrases stay below this fret, where every tuning has every note. */
export const PHRASE_FRETS = 12

/** The notes of the first shape that has all of them, with the root lowest. */
export function chordNotes(root: number, type: ChordType): number[] {
  const { steps } = typeOf(type)
  return findShapes(STANDARD, root, type)
    .map(shape => shapeNotes(STANDARD, shape))
    .find(notes => Math.min(...notes) % 12 === root && steps.every(step => notes.some(note => note % 12 === (root + step) % 12)))!
}

const stepsOf = (settings: EarSettings) => LEVELS.intervals[settings.levels.intervals - 1]!
const typesOf = (settings: EarSettings) => LEVELS.chords[settings.levels.chords - 1]!
const intervalName = (steps: number) => INTERVALS[steps - 1]!.name

/** The names to choose from. Phrases have none. */
export function answersOf(settings: EarSettings): string[] {
  if (settings.exercise === 'intervals') return stepsOf(settings).map(intervalName)
  return settings.exercise === 'chords' ? typesOf(settings).map(type => typeOf(type).name) : []
}

export const weightName = (question: EarQuestion): string | null => (question.kind === 'phrases' ? null : `${question.kind} ${question.answer}`)

export function makeQuestion(settings: EarSettings, weights: Weights, random: () => number): EarQuestion {
  const below = (count: number) => Math.floor(random() * count)
  const pick = <T>(items: T[], nameOf: (item: T) => string) => pickWeighted(items, item => weights[`${settings.exercise} ${nameOf(item)}`] ?? FIRST_WEIGHT, random)

  if (settings.exercise === 'intervals') {
    const steps = pick(stepsOf(settings), intervalName)
    const direction = settings.direction === 'mix' ? DIRECTIONS[below(3)]! : settings.direction
    return { kind: 'intervals', answer: intervalName(steps), low: LOWEST + below(HIGHEST - LOWEST + 1), steps, direction }
  }
  if (settings.exercise === 'chords') {
    const type = pick(typesOf(settings), type => typeOf(type).name)
    return { kind: 'chords', answer: typeOf(type).name, root: below(12), type }
  }
  const strings = TUNINGS.find(([name]) => name === settings.tuning)![1].map(pitch)
  const { notes: count, from } = LEVELS.phrases[settings.levels.phrases - 1]!
  const lowest = Math.min(...strings)
  const root = lowest + below(Math.max(...strings) + PHRASE_FRETS - Math.max(...from) - lowest + 1)
  const left = [...from]
  // No note comes twice, as the microphone may not hear one again that still rings.
  return { kind: 'phrases', notes: Array.from({ length: count }, () => root + left.splice(below(left.length), 1)[0]!) }
}

const MOST_MIX_UPS = 5
/** In the middle of a sentence. Chord types keep their capitals, as M and m differ. */
export const inWords = (answer: string): string => (INTERVALS.some(({ name }) => name === answer) ? answer.toLowerCase() : answer)

export interface MixUp {
  asked: string
  taken: string
}

/** What was taken for what, the most frequent first. */
export function mixUps(wrong: MixUp[]): string[] {
  const counts = new Map<string, number>()
  for (const { asked, taken } of wrong) {
    const line = `${asked}, taken for ${inWords(taken)}`
    counts.set(line, (counts.get(line) ?? 0) + 1)
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MOST_MIX_UPS)
    .map(([line, count]) => `${line}: ${count === 1 ? 'once' : `${count} times`}`)
}

/** Compares played notes with a phrase, one by one. The first one sets the octave. */
export class PhraseCheck {
  private readonly notes: number[]
  private shift = 0
  /** How many notes were right so far. */
  count = 0

  constructor(notes: number[]) {
    this.notes = notes
  }

  /** After a wrong note, the phrase starts over. After the last one, nothing changes any more. */
  add(note: number): 'more' | 'done' | 'wrong' {
    if (this.count === this.notes.length) return 'done'
    if (this.count === 0) this.shift = note - this.notes[0]!
    if (this.shift % 12 !== 0 || note !== this.notes[this.count]! + this.shift) {
      this.count = 0
      return 'wrong'
    }
    this.count++
    return this.count === this.notes.length ? 'done' : 'more'
  }
}
