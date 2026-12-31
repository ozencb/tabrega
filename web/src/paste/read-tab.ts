export type Mark = 'hammer' | 'slide' | 'slideInBelow' | 'slideInAbove' | 'slideOutUp' | 'slideOutDown' | 'vibrato' | 'tap' | 'ghost'

export interface TabNote {
  /** 1 is the highest. */
  string: number
  /** Null for a dead note. */
  fret: number | null
  marks: Mark[]
  bend?: { semitones: number; release: boolean }
}

export interface TabBar {
  /** In characters. */
  width: number
  events: { column: number; notes: TabNote[] }[]
}

export interface TextTab {
  /** Highest first, with octaves. */
  tuning: string[]
  bars: TabBar[]
  /** What was not understood, in the order found. */
  ignored: string[]
}

const MIN_STRINGS = 4
const MAX_STRINGS = 8
const MAX_FRET = 24
const FULL_BEND = 2
const FRACTIONS: Record<string, number> = { '1/4': 0.5, '1/2': 1, '3/4': 1.5, full: FULL_BEND }
/** Repeat counts, endings and words, which would otherwise look like notes. */
const NOT_NOTES = /^(?:\(?x\d+\)?(?![^-\s])|\(?\d+x\)?(?![^-\s])|\d\.|(?!x+(?![a-z]))[a-z]{3,})/i

const GUITAR = ['E4', 'B3', 'G3', 'D3', 'A2', 'E2']
const STANDARDS: Record<number, string[][]> = {
  4: [['G2', 'D2', 'A1', 'E1'], ['A4', 'E4', 'C4', 'G4']],
  5: [['G2', 'D2', 'A1', 'E1', 'B0'], ['D4', 'B3', 'G3', 'D3', 'G4']],
  6: [GUITAR],
  7: [[...GUITAR, 'B1']],
  8: [[...GUITAR, 'B1', 'F#1']],
}
const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** The octave nearest to `standard`, unless the name has one. */
function place(name: string, standard: string): { name: string; distance: number } {
  const parse = (text: string) => {
    const [, letter = 'C', accidental = '', octave = ''] = /^([A-G])([#b]?)(\d?)$/.exec(text) ?? []
    return { letter, accidental, octave, tone: SEMITONES[letter]! + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0) }
  }
  const own = parse(name)
  const target = parse(standard)
  const goal = target.tone + 12 * Number(target.octave)
  const octave = own.octave ? Number(own.octave) : Math.max(0, Math.round((goal - own.tone) / 12))
  return { name: `${own.letter}${own.accidental}${octave}`, distance: Math.abs(own.tone + 12 * octave - goal) }
}

/** Labels are highest first, and null where a line has none. */
function tune(labels: (string | null)[]): { tuning: string[]; distance: number } {
  const options = STANDARDS[labels.length]!.map(standard => {
    const strings = standard.map((note, index) => place(labels[index] ?? note, note))
    return { tuning: strings.map(string => string.name), distance: strings.reduce((sum, string) => sum + string.distance, 0) }
  })
  return options.reduce((best, option) => (option.distance < best.distance ? option : best))
}

const capital = (name: string) => name[0]!.toUpperCase() + name.slice(1)

/** Reads names such as "E A D G B E", lowest first. Octaves are optional. */
export function parseTuning(text: string, strings: number): string[] | null {
  const typed = text.trim()
  const names = /\s/.test(typed) ? typed.split(/\s+/) : (typed.match(/[A-G][#b]?\d?/g) ?? [])
  if (names.length !== strings || names.join('') !== typed.replace(/\s/g, '')) return null
  if (!names.every(name => /^[A-Ga-g][#b]?\d?$/.test(name))) return null
  return tune(names.map(capital).reverse()).tuning
}

interface Line {
  number: number
  text: string
  label: string | null
  /** Has a bar line at the start, or a label. Counting lines above a tab have neither. */
  framed: boolean
  content: string
  /** Words after the end of the tab, such as "x4". */
  after: string
}

/** Splits what follows the last bar line into an unfinished bar and words. */
function splitTail(tail: string): [bar: string, after: string] {
  const [, bar, rest = ''] = /^(\s*[^\s-]*-\S*)(.*)$/.exec(tail) ?? []
  if (bar === undefined) return ['', tail.trim()]
  return /^[-\s\dhpbrxt~/\\()]*$/i.test(rest) && rest.includes('-') ? [tail, ''] : [bar, rest.trim()]
}

function readLine(text: string, number: number): Line | null {
  const [, label, body = ''] = /^\s*(?:([A-Ga-g][#b]?\d?)\s*)?([|:\-\d].*)$/.exec(text) ?? []
  const whole = label ? body.replace(/^-(?=\|)/, '') : body
  if (!whole.includes('-')) return null
  const hasBarLine = whole.startsWith('|')
  const inner = whole.replace(/^\|/, '')
  const end = inner.lastIndexOf('|') + 1
  const [open, after] = splitTail(inner.slice(end))
  const content = inner.slice(0, end) + open
  // Strumming, counting and lyrics can hold dashes too. A bar line at the start leaves no doubt.
  if (!hasBarLine && (!/--|-\|/.test(content) || /[a-wyz]{3}/i.test(content) || /[AC-GI-LNOQSU-WYZ]/.test(content))) return null
  return { number, text, label: label ? capital(label) : null, framed: hasBarLine || label !== undefined, content, after }
}

function splitRun(run: Line[]): Line[][] {
  if (run.length <= MAX_STRINGS) return [run]
  const size = [6, 4].find(size => run.length % size === 0)
  return size ? Array.from({ length: run.length / size }, (_, index) => run.slice(index * size, (index + 1) * size)) : [run]
}

interface Found {
  line: number
  text: string
}

interface Placed {
  column: number
  /** Characters the fret takes. */
  size: number
  note: TabNote
}

function readBar(bar: string, string: number, unknown: (character: string) => void): Placed[] {
  const found: Placed[] = []
  let ghost = false
  let next: Mark[] = []
  /** Where the last note and everything written on it ends. */
  let end = -1
  for (let at = 0; at < bar.length; ) {
    const character = bar[at]!.toLowerCase()
    const rest = bar.slice(at)
    const words = at === 0 || /[-\s]/.test(bar[at - 1]!) ? NOT_NOTES.exec(rest)?.[0] : undefined
    if (words) {
      unknown(words)
      at += words.length
      continue
    }
    const last = found.at(-1)?.note
    const attached = end === at ? last : undefined
    const pair = /^[1-9]\d/.exec(rest)?.[0]
    const fret = pair && Number(pair) <= MAX_FRET ? pair : /^[\dx]/i.exec(rest)?.[0]
    if (fret) {
      const marks: Mark[] = ghost ? [...next, 'ghost'] : next
      found.push({ column: at, size: fret.length, note: { string, fret: /x/i.test(fret) ? null : Number(fret), marks } })
      next = []
      at += fret.length
      end = at
      continue
    }
    const startsNote = /^.\(?t?[\dx]/i.test(rest)
    let size = 1
    if (character === '(' && rest.includes(')')) ghost = true
    else if (character === ')' && ghost) {
      ghost = false
      if (attached) end = at + 1
    } else if ((character === 'h' || character === 'p') && attached) attached.marks.push('hammer')
    else if (character === '/' || character === '\\') {
      const up = character === '/'
      if (attached) attached.marks.push(startsNote ? 'slide' : up ? 'slideOutUp' : 'slideOutDown')
      else if (startsNote) next = [up ? 'slideInBelow' : 'slideInAbove']
      else unknown(character)
    } else if (character === 't' && startsNote) next = [...next, 'tap']
    else if (character === '~' && last) {
      if (!last.marks.includes('vibrato')) last.marks.push('vibrato')
      if (attached) end = at + 1
    } else if (character === 'b' && attached && attached.fret !== null && !attached.bend) {
      const [named, amount] = /^b\(?(full|[13]\/[24])\)?/i.exec(rest) ?? []
      const [target = '', plain, bracketed] = /^b(?:(\d\d?)|\((\d\d?)\))/i.exec(rest) ?? []
      const semitones = (amount && FRACTIONS[amount.toLowerCase()]) || Number(plain ?? bracketed ?? 0) - attached.fret
      if (semitones > 0) size = (named ?? target).length
      const release = /^r(?:\d\d?|\(\d\d?\))?/i.exec(rest.slice(size))?.[0] ?? ''
      size += release.length
      attached.bend = { semitones: semitones > 0 ? semitones : FULL_BEND, release: release !== '' }
      end = at + size
    } else if (character !== '-' && character !== ' ') unknown(character)
    at += size
  }
  return found
}

/** A one-digit fret may sit under either digit of a longer one. */
function joinChords(notes: Placed[]): TabBar['events'] {
  const events: (TabBar['events'][number] & { end: number })[] = []
  for (const { column, size, note } of notes.sort((a, b) => a.column - b.column || a.note.string - b.note.string)) {
    const event = events.at(-1)
    if (event && column < event.end && !event.notes.some(({ string }) => string === note.string)) {
      event.notes.push(note)
      if (column === event.column) event.end = Math.max(event.end, column + size)
    } else events.push({ column, end: column + size, notes: [note] })
  }
  return events.map(({ column, notes }) => ({ column, notes: notes.sort((a, b) => a.string - b.string) }))
}

const span = (numbers: number[]) => {
  const lines = numbers.toSorted((a, b) => a - b)
  const [first, last] = [lines[0]!, lines.at(-1)!]
  if (first === last) return `line ${first}`
  return last - first === lines.length - 1 ? `lines ${first}-${last}` : `lines ${lines.join(', ')}`
}

function readSystem(lines: Line[], ignored: Found[]): TabBar[] {
  const extra: Found[] = []
  const pieces = lines.map(line => {
    if (line.after) extra.push({ line: line.number, text: line.after })
    return line.content.split('|').filter(part => part.trim())
  })
  const count = pieces[0]!.length
  if (!pieces.every(parts => parts.length === count)) {
    const name = span(lines.map(line => line.number))
    ignored.push({ line: lines[0]!.number, text: `${name[0]!.toUpperCase()}${name.slice(1)}: bar lines do not match` })
    return []
  }
  const unknown = new Map<string, Set<number>>()
  const bars = Array.from({ length: count }, (_, index) => {
    const notes = lines.flatMap((line, row) =>
      readBar(pieces[row]![index]!, row + 1, character => unknown.set(character, (unknown.get(character) ?? new Set()).add(line.number))),
    )
    return { width: Math.max(...pieces.map(parts => parts[index]!.length)), events: joinChords(notes) }
  })
  for (const [character, where] of unknown) {
    ignored.push({ line: Math.min(...where), text: `"${character}" in ${span([...where])}` })
  }
  ignored.push(...extra)
  return bars
}

/** Reads the tab in some text. Null when there is none. */
export function readTab(text: string): TextTab | null {
  const ignored: Found[] = []
  const runs: Line[][] = [[]]
  const rows = text.replace(/\r\n?/g, '\n').replace(/[\u00a0\t]/g, ' ').replace(/[‐‑‒–—―−─━]/g, '-').replace(/[│┃｜]/g, '|').split('\n')
  rows.forEach((row, index) => {
    const line = readLine(row, index + 1)
    if (line) return runs.at(-1)!.push(line)
    if (row.trim()) ignored.push({ line: index + 1, text: row.trim() })
    runs.push([])
  })

  let systems = runs.flatMap(run => {
    const framed = run.filter(line => line.framed)
    const strings = framed.length >= MIN_STRINGS ? framed : run
    const systems = splitRun(strings).filter(lines => lines.length >= MIN_STRINGS && lines.length <= MAX_STRINGS)
    const used = new Set(systems.flat())
    for (const line of run) if (!used.has(line)) ignored.push({ line: line.number, text: line.text.trim() })
    return systems
  })
  const times = new Map<number, number>()
  for (const { length } of systems) times.set(length, (times.get(length) ?? 0) + 1)
  const usual = [...times].reduce((best, count) => (count[1] > best[1] ? count : best), [0, 0])[0]
  systems = systems.filter(lines => {
    if (lines.length === usual) return true
    ignored.push({ line: lines[0]!.number, text: `Lines ${lines[0]!.number}-${lines.at(-1)!.number}: ${lines.length} strings instead of ${usual}` })
    return false
  })
  const first = systems[0]
  if (!first) return null

  const labels = first.map(line => line.label)
  const asWritten = tune(labels)
  const turned = tune(labels.toReversed())
  const lowOnTop = turned.distance < asWritten.distance
  const bars = systems.flatMap(lines => readSystem(lowOnTop ? lines.toReversed() : lines, ignored))
  if (!bars.length) return null
  return {
    tuning: (lowOnTop ? turned : asWritten).tuning,
    bars,
    ignored: ignored.sort((a, b) => a.line - b.line).map(item => item.text),
  }
}
