import { expect, test } from 'vitest'
import { pitch, TUNINGS } from '../src/editor/tunings.ts'
import { parseTex } from '../src/player/parse-song.ts'
import { DEFAULT_EAR } from '../src/tools/ear-settings.ts'
import { compareTex, questionTex } from '../src/tools/ear-sound.ts'
import { chordNotes, INTERVALS, LEVELS, makeQuestion, type EarQuestion } from '../src/tools/ear.ts'
import { typeOf } from '../src/tools/chords.ts'
import { seeded } from './seeded.ts'

/** What alphaTab plays: the notes of each beat, lowest first, and [] for a rest. Also the instrument. */
function read(tex: string): { beats: number[][]; program: number } {
  const parsed = parseTex(tex)
  if ('errors' in parsed) throw new Error(`${tex}\n${JSON.stringify(parsed.errors)}`)
  const { score } = parsed
  expect(score.masterBars).toHaveLength(1)
  const { beats } = score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!
  expect(beats.reduce((sum, beat) => sum + beat.playbackDuration, 0)).toBe(score.masterBars[0]!.calculateDuration())
  expect(beats.at(-1)!.isRest).toBe(true)
  return { beats: beats.map(beat => beat.notes.map(note => note.realValue).sort((a, b) => a - b)), program: score.tracks[0]!.playbackInfo.program }
}
const STANDARD = TUNINGS[0]![1].map(pitch)
const sorted = (notes: number[]) => [...new Set(notes)].sort((a, b) => a - b)

const interval = (low: number, steps: number, direction: 'up' | 'down' | 'together'): EarQuestion => ({ kind: 'intervals', answer: INTERVALS[steps - 1]!.name, low, steps, direction })
const chord = (root: number, type: Parameters<typeof typeOf>[0]): EarQuestion => ({ kind: 'chords', answer: typeOf(type).name, root, type })

test('every interval sounds as asked', () => {
  for (let low = 40; low <= 64; low++) {
    for (const { steps } of INTERVALS) {
      const high = low + steps
      expect(read(questionTex(interval(low, steps, 'up'), STANDARD)).beats).toEqual([[low], [high], []])
      expect(read(questionTex(interval(low, steps, 'down'), STANDARD)).beats).toEqual([[high], [low], []])
      expect(read(questionTex(interval(low, steps, 'together'), STANDARD)).beats).toEqual([[low, high], []])
    }
  }
})

test('every chord sounds as asked', () => {
  for (const type of LEVELS.chords.at(-1)!) {
    for (let root = 0; root < 12; root++) expect(read(questionTex(chord(root, type), STANDARD)).beats).toEqual([sorted(chordNotes(root, type)), []])
  }
})

test.each(TUNINGS)('phrases sound as asked: %s', (tuning, names) => {
  const random = seeded(3)
  const strings = names.map(pitch)
  for (const index of LEVELS.phrases.keys()) {
    for (let count = 0; count < 50; count++) {
      const question = makeQuestion({ ...DEFAULT_EAR, exercise: 'phrases', levels: { ...DEFAULT_EAR.levels, phrases: index + 1 }, tuning }, {}, random)
      if (question.kind !== 'phrases') throw new Error()
      const { beats, program } = read(questionTex(question, strings))
      expect(beats).toEqual([...question.notes.map(note => [note]), []])
      expect(program).toBe(tuning.startsWith('Bass') ? 33 : tuning === 'Ukulele' ? 24 : 25)
    }
  }
})

test('a wrong answer sounds before the question, from the same note', () => {
  expect(read(compareTex(interval(50, 4, 'up'), 'Minor 3rd')).beats).toEqual([[50], [53], [], [50], [54], []])
  expect(read(compareTex(interval(50, 4, 'down'), 'Octave')).beats).toEqual([[54], [42], [], [54], [50], []])
  expect(read(compareTex(interval(50, 4, 'together'), 'Tritone')).beats).toEqual([[50, 56], [], [50, 54], []])
  expect(read(compareTex(chord(9, ''), 'minor (m)')).beats).toEqual([sorted(chordNotes(9, 'm')), [], sorted(chordNotes(9, '')), []])
})
