import { moveChord, parseChord, SCALES, type Chord, type ScaleId } from './theory.ts'

const STYLE_IDS = ['shuffle', 'rock', 'metal', 'swing'] as const
export type StyleId = (typeof STYLE_IDS)[number]

export interface Jam {
  title: string
  /** 0 is C. */
  key: number
  scale: ScaleId
  style: StyleId
  tempo: number
  /** One or two chords for each bar. An empty bar repeats the chord before it. */
  bars: string[][]
}

export const MAX_BARS = 64
export const MAX_TITLE = 200
export const TEMPO = { min: 40, max: 240 }
const BEATS = 4

const isWhole = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max

const isBar = (bar: unknown): bar is string[] =>
  Array.isArray(bar) && bar.length <= 2 && bar.every(chord => typeof chord === 'string' && parseChord(chord))

/** Charts also come from files that strangers wrote. */
export function checkJam(value: unknown): Jam | null {
  if (typeof value !== 'object' || value === null) return null
  const { title, key, scale, style, tempo, bars } = value as Record<string, unknown>
  if (typeof title !== 'string' || !title.trim() || title.length > MAX_TITLE) return null
  if (!isWhole(key, 0, 11) || !isWhole(tempo, TEMPO.min, TEMPO.max)) return null
  const knownScale = SCALES.find(({ id }) => id === scale)?.id
  const knownStyle = STYLE_IDS.find(id => id === style)
  if (!knownScale || !knownStyle) return null
  if (!Array.isArray(bars) || !isWhole(bars.length, 1, MAX_BARS) || !bars.every(isBar) || !bars[0]!.length) return null
  return { title, key, scale: knownScale, style: knownStyle, tempo, bars }
}

/** The chords of every bar, with nothing left empty. */
export function resolveBars(jam: Jam): Chord[][] {
  let last: Chord[] = []
  return jam.bars.map(bar => {
    const chords = bar.length ? bar.map(text => parseChord(text)!) : last
    last = chords.slice(-1)
    return chords
  })
}

export function chordAt(bars: Chord[][], bar: number, beat: number): Chord {
  const chords = bars[bar]!
  return chords[chords.length > 1 && beat >= BEATS / 2 ? 1 : 0]!
}

const isSame = (a: Chord, b: Chord): boolean => a.root === b.root && a.quality === b.quality

/** What the harmony changes to, and in how many beats. Null when it never changes. */
export function nextChord(bars: Chord[][], bar: number, beat: number): { chord: Chord; beats: number } | null {
  const now = chordAt(bars, bar, beat)
  const start = bar * BEATS + beat
  for (let beats = 1; beats <= bars.length * BEATS; beats++) {
    const at = (start + beats) % (bars.length * BEATS)
    const chord = chordAt(bars, Math.floor(at / BEATS), at % BEATS)
    if (!isSame(chord, now)) return { chord, beats }
  }
  return null
}

export function moveJam(jam: Jam, key: number): Jam {
  const semitones = key - jam.key
  return { ...jam, key, bars: jam.bars.map(bar => bar.map(text => moveChord(parseChord(text)!, semitones, key, jam.scale).name)) }
}

const KNOWN_CHORDS = 'Try A, Am, A5, A6, Am6, A7, Amaj7, Am7, Am7b5, Adim7, Asus4, A9 or Am9.'

/** Reads the chords typed for one bar. */
export function parseBar(text: string): string[] | { problem: string } {
  const words = text.split(/\s+/).filter(Boolean)
  if (words.length > 2) return { problem: 'A bar can hold two chords.' }
  const names: string[] = []
  for (const word of words) {
    const chord = parseChord(word)
    if (!chord) return { problem: `"${word}" is not a chord Tabrega knows. ${KNOWN_CHORDS}` }
    names.push(chord.name)
  }
  return names
}

/** Whether two jams sound the same. The scale is only shown, never played. */
export const isSameChart = (a: Jam, b: Jam): boolean =>
  JSON.stringify([a.title, a.key, a.style, a.tempo, a.bars]) === JSON.stringify([b.title, b.key, b.style, b.tempo, b.bars])
