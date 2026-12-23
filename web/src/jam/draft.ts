import { STYLES } from './backing.ts'
import { MAX_TITLE, parseBar, TEMPO, type Jam, type StyleId } from './chart.ts'
import { moveChord, parseChord } from './theory.ts'

/** A jam while it is being written. Numbers and bars stay as typed, so mistakes can be put right. */
export interface Draft extends Omit<Jam, 'tempo' | 'bars'> {
  tempo: string
  bars: string[]
}

export interface Problems {
  title: string | null
  tempo: string | null
  bars: (string | null)[]
}

export const draftOf = (jam: Jam): Draft => ({ ...jam, tempo: String(jam.tempo), bars: jam.bars.map(bar => bar.join(' ')) })

export function readDraft(draft: Draft): { jam: Jam } | { problems: Problems } {
  const title = draft.title.trim()
  const tempo = Number(draft.tempo)
  const bars = draft.bars.map(parseBar)
  const problems: Problems = {
    title: title ? null : 'Give the jam a title.',
    tempo: Number.isInteger(tempo) && tempo >= TEMPO.min && tempo <= TEMPO.max ? null : `Choose a tempo from ${TEMPO.min} to ${TEMPO.max}.`,
    bars: bars.map((bar, index) => ('problem' in bar ? bar.problem : index === 0 && !bar.length ? 'The first bar needs a chord.' : null)),
  }
  if (problems.title || problems.tempo || problems.bars.some(Boolean)) return { problems }
  return { jam: { ...draft, title: title.slice(0, MAX_TITLE), tempo, bars: bars as string[][] } }
}

/** Moves every chord along with the key. Text that is not a chord stays. */
export function changeKey(draft: Draft, key: number): Draft {
  const move = (word: string) => {
    const chord = parseChord(word)
    return chord ? moveChord(chord, key - draft.key, key, draft.scale).name : word
  }
  return { ...draft, key, bars: draft.bars.map(bar => bar.split(/\s+/).map(move).join(' ')) }
}

/** The tempo follows the style until another one is chosen. */
export function changeStyle(draft: Draft, style: StyleId): Draft {
  const isUsual = draft.tempo === String(STYLES[draft.style]!.tempo)
  return { ...draft, style, tempo: isUsual ? String(STYLES[style]!.tempo) : draft.tempo }
}
