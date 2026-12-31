import type { Mark, TabNote, TextTab } from './read-tab.ts'
import { guessRhythm, type Length, type Signature } from './rhythm.ts'

export interface TabDetails {
  title: string
  artist: string
  tempo: number
  signature: Signature
  /** Highest first, with octaves. */
  tuning: string[]
}

const MARKS: Record<Exclude<Mark, 'tap'>, string> = {
  hammer: 'h',
  slide: 'sl',
  slideInBelow: 'sib',
  slideInAbove: 'sia',
  slideOutUp: 'sou',
  slideOutDown: 'sod',
  vibrato: 'v',
  ghost: 'g',
}
/** These lead on from a note, so they belong to the last of tied notes. */
const LEADING: Mark[] = ['hammer', 'slide', 'slideOutUp', 'slideOutDown']

const braces = (words: string[]) => (words.length ? `{${words.join(' ')}}` : '')

function writeNote({ string, fret, marks, bend }: TabNote, isFirst: boolean, isLast: boolean): string {
  const words = marks.flatMap(mark => (mark !== 'tap' && (LEADING.includes(mark) ? isLast : isFirst) ? MARKS[mark] : []))
  // alphaTex counts bends in quarter tones.
  if (bend && isFirst) words.push(`b (0 ${bend.semitones * 2}${bend.release ? ' 0' : ''})`)
  return `${isFirst ? (fret ?? 'x') : '-'}.${string}${braces(words)}`
}

function writeBeat(notes: TabNote[], length: Length, isFirst: boolean, isLast: boolean): string {
  const written = notes.map(note => writeNote(note, isFirst, isLast))
  const words = [
    ...(length.dotted ? ['d'] : []),
    ...(length.triplet ? ['tu 3'] : []),
    ...(isFirst && notes.some(note => note.marks.includes('tap')) ? ['tt'] : []),
  ]
  const what = written.length > 1 ? `(${written.join(' ')})` : (written[0] ?? 'r')
  return `${what}.${length.duration}${braces(words)}`
}

export function tabToTex(tab: TextTab, { title, artist, tempo, signature, tuning }: TabDetails): string {
  const bars = tab.bars.flatMap(({ events, width }) =>
    guessRhythm(events.map(event => event.column), width, signature).map(steps =>
      steps
        .flatMap(({ event, lengths }) =>
          lengths.map((length, index) => writeBeat(event === null ? [] : events[event]!.notes, length, index === 0, index === lengths.length - 1)),
        )
        .join(' '),
    ),
  )
  return `// Rhythm guessed from spacing. Check it by ear.
\\title ${JSON.stringify(title)}
\\artist ${JSON.stringify(artist)}
\\tempo ${tempo}
\\track "Guitar"
\\tuning (${tuning.join(' ')})
\\ts (${signature.beats} ${signature.unit})

${bars.map(bar => `${bar} |`).join('\n')}
`
}
