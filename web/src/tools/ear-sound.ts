import { pitch, TUNINGS } from '../editor/tunings.ts'
import { CHORD_TYPES } from './chords.ts'
import { chordNotes, INTERVALS, type EarQuestion } from './ear.ts'
import { instrument, pitchName } from './strum.ts'

const STANDARD = TUNINGS[0]![1].map(pitch)

/** Notes sounding together, or none for a rest, and how many quarters they last. */
type Beat = [notes: number[], quarters: 1 | 2]

/** One bar with these beats. Every note has a string of its own, so any two can sound together. */
function tex(beats: Beat[], tuning: number[]): string {
  const strings = [...new Set(beats.flatMap(([notes]) => notes))].sort((a, b) => b - a)
  const written = beats.map(([notes, quarters]) => {
    if (!notes.length) return `r.${4 / quarters}`
    const places = notes.map(note => `0.${strings.indexOf(note) + 1}`).join(' ')
    return `(${places}).${4 / quarters}${notes.length > 2 ? '{bd 60}' : ''}`
  })
  const length = beats.reduce((sum, [, quarters]) => sum + quarters, 0)
  return `\\tempo 90\n\\instrument ${instrument(tuning)}\n\\tuning (${strings.map(pitchName).join(' ')})\n\\ts ${length} 4\n${written.join(' ')} |`
}

const REST: Beat = [[], 1]

function soundOf(question: EarQuestion): Beat[] {
  if (question.kind === 'phrases') return question.notes.map((note, index) => [[note], index === question.notes.length - 1 ? 2 : 1])
  if (question.kind === 'chords') return [[[...new Set(chordNotes(question.root, question.type))], 2]]
  const { low, steps, direction } = question
  if (direction === 'together') return [[[low, low + steps], 2]]
  const [first, second] = direction === 'up' ? [low, low + steps] : [low + steps, low]
  return [[[first], 1], [[second], 2]]
}

/** What a question sounds like. A phrase has the sound of the instrument it is for. */
export const questionTex = (question: EarQuestion, tuning: number[]): string => tex([...soundOf(question), REST], question.kind === 'phrases' ? tuning : STANDARD)

/** The same question with another answer. */
function withAnswer(question: EarQuestion, answer: string): EarQuestion {
  if (question.kind === 'intervals') {
    const { steps } = INTERVALS.find(({ name }) => name === answer)!
    // The first note stays, and going down that is the higher one.
    return { ...question, answer, steps, low: question.direction === 'down' ? question.low + question.steps - steps : question.low }
  }
  return question.kind === 'chords' ? { ...question, answer, type: CHORD_TYPES.find(({ name }) => name === answer)!.id } : question
}

/** A wrong answer, and then the question again. */
export const compareTex = (question: EarQuestion, wrong: string): string => tex([...soundOf(withAnswer(question, wrong)), REST, ...soundOf(question), REST], STANDARD)
