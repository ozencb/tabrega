import { importer, type model } from '@coderline/alphatab'
import { parseTex } from '../player/parse-song.ts'

/**
 * Edits a song by changing only the characters that need to change, so comments,
 * layout and small git diffs survive. Every action returns text changes, and
 * `run` refuses them if they would break the text or alter any other beat.
 */

type SongNode = ReturnType<InstanceType<typeof importer.alphaTex.AlphaTexParser>['read']>
type BarNode = SongNode['bars'][number]
type BeatNode = BarNode['beats'][number]
export type MetaNode = BarNode['metaData'][number]
export type PropsNode = NonNullable<BeatNode['beatEffects']>
export type NoteNode = NonNullable<BeatNode['notes']>['notes'][number]

export interface Cell {
  track: number
  staff: number
  bar: number
  voice: number
  beat: number
  /** Counted from 1, the highest string. */
  string: number
}

export interface Change {
  from: number
  to: number
  insert: string
}

export interface Edit {
  changes: Change[]
  select?: Cell
  /** Where each bar and track ends up. `null` means it is gone or replaced. */
  bars?: (bar: number) => number | null
  tracks?: (track: number) => number | null
  /** The one place whose beats change, and where its other beats end up. */
  at?: Cell
  beats?: (beat: number) => number | null
  /** Time signatures, repeats and tempo changes must stay as they are. */
  sameStructure?: boolean
}

export type EditResult = Edit | { problem: string }

/** `1.1.8*4` is one piece of text, but four beats. */
interface BeatRef {
  node: BeatNode
  copy: number
  copies: number
}

interface BarRef {
  node: BarNode
  beats: BeatRef[]
  model: model.Voice
}

export interface SongDoc {
  text: string
  score: model.Score
  nodes: BarNode[]
  bars: Map<string, BarRef>
  trackMeta: (MetaNode | undefined)[]
}

const PLEASE_USE_TEXT = 'That cannot be done here. Use the text view for this part of the song.'
const refuse = (problem = PLEASE_USE_TEXT): { problem: string } => ({ problem })

const keyOf = (at: Pick<Cell, 'track' | 'staff' | 'voice' | 'bar'>) => `${at.track}/${at.staff}/${at.voice}/${at.bar}`
export const startOf = (node: { start?: { offset: number } | undefined }) => node.start!.offset
export const endOf = (node: { end?: { offset: number } | undefined }) => node.end!.offset
export const tagOf = (meta: MetaNode) => meta.tag.tag.text.toLowerCase()
const insertAt = (at: number, insert: string): Change => ({ from: at, to: at, insert })

export function applyChanges(text: string, changes: Change[]): string {
  return [...changes].sort((a, b) => b.from - a.from || b.to - a.to).reduce((next, { from, to, insert }) => next.slice(0, from) + insert + next.slice(to), text)
}

/**
 * alphaTab reports the wrong end for quoted text, leaving out the closing quote or
 * taking in a comment after it. This works every end out again from its parts.
 */
function fixEnds(node: unknown, text: string): number {
  if (Array.isArray(node)) return Math.max(-1, ...node.map(item => fixEnds(item, text)))
  if (typeof node !== 'object' || node === null) return -1
  const { nodeType, start, end } = node as { nodeType: number; start?: { offset: number }; end?: { offset: number } }
  if (!start || !end) return -1
  let last = -1
  if (nodeType === importer.alphaTex.AlphaTexNodeType.String) {
    const quote = text[start.offset]
    last = start.offset + 1
    while (last < text.length && text[last] !== quote) last += text[last] === '\\' ? 2 : 1
    last++
  }
  for (const [key, part] of Object.entries(node)) {
    if (key !== 'start' && key !== 'end' && !key.endsWith('omments')) last = Math.max(last, fixEnds(part, text))
  }
  if (last < 0) return end.offset
  Object.assign(node, { end: { ...end, offset: last } })
  return last
}

export function openSong(text: string): SongDoc | { reason: string } {
  const parsed = parseTex(text)
  if ('errors' in parsed) return { reason: 'The text has a mistake. Fix it to edit by clicking.' }
  const { score } = parsed
  const { bars: nodes } = new importer.alphaTex.AlphaTexParser(text).read()
  fixEnds(nodes, text)
  const bars = new Map<string, BarRef>()
  const trackMeta: (MetaNode | undefined)[] = []
  const at = { track: 0, staff: 0, voice: 0, bar: 0 }
  let trackHasBars = false
  let staffHasBars = false

  for (const node of nodes) {
    for (const meta of node.metaData) {
      const tag = tagOf(meta)
      if (tag === 'track') {
        if (trackHasBars) at.track++
        Object.assign(at, { staff: 0, voice: 0, bar: 0 })
        trackHasBars = staffHasBars = false
        trackMeta[at.track] = meta
      } else if (tag === 'staff') {
        if (staffHasBars) at.staff++
        Object.assign(at, { voice: 0, bar: 0 })
        staffHasBars = false
      } else if (tag === 'voice') {
        if (at.bar > 0) at.voice++
        at.bar = 0
      }
    }
    const beats = node.beats.flatMap(beat => {
      const copies = beat.beatMultiplierValue?.value ?? 1
      return Array.from({ length: copies }, (_, copy) => ({ node: beat, copy, copies }))
    })
    const bar = score.tracks[at.track]?.staves[at.staff]?.bars[at.bar]
    // alphaTab leaves out a second voice in a bar where it has nothing, but its bar line is still in the text.
    const voice = bar?.voices[at.voice] ?? (bar && beats.length === 0 ? ({ bar, beats: [] } as unknown as model.Voice) : undefined)
    // alphaTab ignores an empty bar at the very end.
    if (!voice && beats.length === 0) continue
    if (!voice || (beats.length > 0 && voice.beats.length !== beats.length)) {
      return { reason: 'This song uses notation that can only be edited as text.' }
    }
    bars.set(keyOf(at), { node, beats, model: voice })
    trackHasBars = staffHasBars = true
    at.bar++
  }
  return { text, score, nodes, bars, trackMeta }
}

export const slice = (doc: SongDoc, node: { start?: { offset: number }; end?: { offset: number } }) => doc.text.slice(startOf(node), endOf(node))

/** What a beat says and how long it lasts, to notice when an edit reaches further than it should. */
function fingerprint(doc: SongDoc, bar: BarRef, index: number): string {
  const { node } = bar.beats[index]!
  const beat = bar.model.beats[index]!
  const notes = node.notes?.notes.map(note => slice(doc, note)).sort().join(' ') ?? 'r'
  return `${notes}|${beat.duration}|${beat.dots}|${beat.tupletNumerator}/${beat.tupletDenominator}`
}

const structure = (score: model.Score) =>
  JSON.stringify(
    score.masterBars.map(bar => [
      bar.timeSignatureNumerator, bar.timeSignatureDenominator, bar.isAnacrusis, bar.isRepeatStart, bar.repeatCount, bar.alternateEndings,
      bar.section?.text, bar.tempoAutomations.map(tempo => [tempo.value, tempo.ratioPosition]),
    ]),
  )

function changesOthers(before: SongDoc, after: SongDoc, edit: Edit): boolean {
  const { bars = bar => bar, tracks = track => track, beats = beat => beat, at } = edit
  for (const [key, old] of before.bars) {
    const [track, staff, voice, bar] = key.split('/').map(Number) as [number, number, number, number]
    const newTrack = tracks(track)
    const newBar = bars(bar)
    if (newTrack === null || newBar === null) continue
    const next = after.bars.get(keyOf({ track: newTrack, staff, voice, bar: newBar }))
    if (!next) return true
    const isEdited = at !== undefined && key === keyOf(at)
    for (let beat = 0; beat < old.beats.length; beat++) {
      const newBeat = isEdited ? beats(beat) : beat
      if (newBeat === null) continue
      if (!next.beats[newBeat] || fingerprint(before, old, beat) !== fingerprint(after, next, newBeat)) return true
    }
    if (!isEdited && next.beats.length !== old.beats.length) return true
  }
  return edit.sameStructure === true && structure(before.score) !== structure(after.score)
}

export function run(doc: SongDoc, edit: EditResult): { doc: SongDoc; text: string; changes: Change[]; select: Cell | undefined } | { problem: string } {
  if ('problem' in edit) return edit
  const text = applyChanges(doc.text, edit.changes)
  const next = openSong(text)
  if ('reason' in next || changesOthers(doc, next, edit)) return refuse()
  return { doc: next, text, changes: edit.changes, select: edit.select }
}

// Finding things

const barAt = (doc: SongDoc, at: Cell) => doc.bars.get(keyOf(at))
const modelAt = (doc: SongDoc, at: Cell) => barAt(doc, at)?.model.beats[at.beat]
const listOf = (node: BeatNode) => node.notes ?? node.rest!
const contentStart = (node: BeatNode) => startOf(listOf(node))
/** Effects of a beat must follow its length. */
const lengthEnd = (node: BeatNode) => endOf(node.beatMultiplierValue ?? node.durationValue ?? listOf(node))

function nextNode(doc: SongDoc, node: BeatNode): BeatNode | undefined {
  const all = doc.nodes.flatMap(bar => bar.beats)
  return all[all.indexOf(node) + 1]
}

/** A beat without a length uses the one before it, so that has to be written out when the one before changes. */
function keepLength(doc: SongDoc, node: BeatNode | undefined): Change[] {
  if (!node || node.durationValue || node.durationChange?.value) return []
  for (const bar of doc.bars.values()) {
    const index = bar.beats.findIndex(beat => beat.node === node)
    if (index >= 0) return [insertAt(endOf(listOf(node)), `.${bar.model.beats[index]!.duration}`)]
  }
  return []
}

// Changing one beat

type LocalEdit = (node: BeatNode, beat: model.Beat) => Change[] | { problem: string }

function editBeat(doc: SongDoc, at: Cell, local: LocalEdit, options: { changesLength?: boolean } = {}): EditResult {
  const bar = barAt(doc, at)
  const beat = modelAt(doc, at)
  const ref = bar?.beats[at.beat]
  if (!ref || !beat) return refuse()
  const changes = local(ref.node, beat)
  if ('problem' in changes) return changes
  const beats = (index: number) => (index === at.beat ? null : index)
  if (ref.copies === 1) {
    return { changes: [...changes, ...(options.changesLength ? keepLength(doc, nextNode(doc, ref.node)) : [])], at, beats, select: at }
  }
  const from = contentStart(ref.node)
  const inside = changes.map(change => ({ ...change, from: change.from - from, to: change.to - from }))
  return { changes: [splitCopies(doc, ref, beat.duration, single => [applyChanges(single, inside)])], at, beats, select: at }
}

/** Rewrites `1.1.8*4` so that one of its beats can differ from the others. */
function splitCopies(doc: SongDoc, { node, copy, copies }: BeatRef, duration: number, replace: (single: string) => string[]): Change {
  const from = contentStart(node)
  const all = doc.text.slice(from, endOf(node))
  const starFrom = startOf(node.beatMultiplier!) - from
  const starTo = endOf(node.beatMultiplierValue!) - from
  const single = all.slice(0, starFrom) + all.slice(starTo)
  const length = node.durationValue ? '' : `.${duration}`
  const times = (count: number) => (count === 0 ? [] : [all.slice(0, starFrom) + length + (count > 1 ? `*${count}` : '') + all.slice(starTo)])
  return { from, to: endOf(node), insert: [...times(copy), ...replace(single), ...times(copies - copy - 1)].join(' ') }
}

const stringOf = (note: NoteNode) => note.noteString?.value
const noteAt = (node: BeatNode, string: number) => node.notes?.notes.find(note => stringOf(note) === string)

function addNote(node: BeatNode, note: string): Change[] {
  const list = node.notes
  if (!list || list.notes.length === 0) return [{ from: contentStart(node), to: endOf(listOf(node)), insert: note }]
  if (list.closeParenthesis) return [insertAt(startOf(list.closeParenthesis), ` ${note}`)]
  return [insertAt(startOf(list), '('), insertAt(endOf(list), ` ${note})`)]
}

function dropNote(node: BeatNode, note: NoteNode): Change[] {
  const { notes } = node.notes!
  if (notes.length === 1) return [{ from: contentStart(node), to: endOf(node.notes!), insert: 'r' }]
  const index = notes.indexOf(note)
  const next = notes[index + 1]
  return [next ? { from: startOf(note), to: startOf(next), insert: '' } : { from: endOf(notes[index - 1]!), to: endOf(note), insert: '' }]
}

/** An empty bar has nothing to edit yet, so its first beat is written. */
function startBar(doc: SongDoc, at: Cell, content: string): EditResult | null {
  const bar = barAt(doc, at)
  if (!bar || bar.beats.length > 0) return null
  const pipe = bar.node.pipe
  const position = pipe ? startOf(pipe) : endOf(bar.node)
  const following = doc.nodes.slice(doc.nodes.indexOf(bar.node) + 1).find(node => node.beats.length > 0)?.beats[0]
  return {
    changes: [insertAt(position, pipe ? `${content}.4 ` : ` ${content}.4`), ...keepLength(doc, following)],
    at,
    beats: () => null,
    select: { ...at, beat: 0 },
  }
}

export function setFret(doc: SongDoc, at: Cell, fret: number): EditResult {
  const note = `${fret}.${at.string}`
  return (
    startBar(doc, at, note) ??
    editBeat(doc, at, node => {
      const old = noteAt(node, at.string)
      return old ? [{ from: startOf(old.noteValue), to: endOf(old.noteValue), insert: String(fret) }] : addNote(node, note)
    })
  )
}

export function clearNote(doc: SongDoc, at: Cell): EditResult {
  return editBeat(doc, at, node => {
    const note = noteAt(node, at.string)
    return note ? dropNote(node, note) : refuse('There is no note here.')
  })
}

export function setRest(doc: SongDoc, at: Cell): EditResult {
  return startBar(doc, at, 'r') ?? editBeat(doc, at, node => [{ from: contentStart(node), to: endOf(listOf(node)), insert: 'r' }])
}

export function setDuration(doc: SongDoc, at: Cell, duration: number): EditResult {
  const edit = editBeat(
    doc,
    at,
    node =>
      node.durationValue
        ? [{ from: startOf(node.durationValue), to: endOf(node.durationValue), insert: String(duration) }]
        : [insertAt(endOf(listOf(node)), `.${duration}`)],
    { changesLength: true },
  )
  return edit
}

export const propsOf = (props: PropsNode | undefined) => props?.properties ?? []

function dropProp(doc: SongDoc, props: PropsNode, name: string): Change[] {
  const { properties } = props
  const index = properties.findIndex(prop => prop.property.text.toLowerCase() === name)
  const prop = properties[index]!
  if (properties.length === 1) {
    let from = startOf(props)
    while (/[ \t]/.test(doc.text[from - 1] ?? '')) from--
    return [{ from, to: endOf(props), insert: '' }]
  }
  const next = properties[index + 1]
  return [next ? { from: startOf(prop), to: startOf(next), insert: '' } : { from: endOf(properties[index - 1]!), to: endOf(prop), insert: '' }]
}

function toggleBeatProp(doc: SongDoc, at: Cell, name: string, written: string, isOn: (beat: model.Beat) => boolean): EditResult {
  return editBeat(doc, at, (node, beat) => {
    const props = node.beatEffects
    if (propsOf(props).some(prop => prop.property.text.toLowerCase() === name)) return dropProp(doc, props!, name)
    if (isOn(beat)) return refuse()
    if (props?.closeBrace) return [insertAt(startOf(props.closeBrace), `${propsOf(props).length ? ' ' : ''}${written}`)]
    return [insertAt(lengthEnd(node), `${node.durationValue ? '' : `.${beat.duration}`} {${written}}`)]
  })
}

export const toggleDot = (doc: SongDoc, at: Cell): EditResult => toggleBeatProp(doc, at, 'd', 'd', beat => beat.dots > 0)
export const toggleTriplet = (doc: SongDoc, at: Cell): EditResult => toggleBeatProp(doc, at, 'tu', 'tu 3', beat => beat.tupletNumerator > 1)

export type Effect = 'hammer' | 'slide' | 'vibrato' | 'palmMute' | 'tie'
const EFFECT_NAMES: Record<Effect, string> = { hammer: 'h', slide: 'sl', vibrato: 'v', palmMute: 'pm', tie: 't' }

const isDash = (doc: SongDoc, note: NoteNode) => slice(doc, note.noteValue) === '-'

export function effectsAt(doc: SongDoc, at: Cell): Effect[] {
  const node = barAt(doc, at)?.beats[at.beat]?.node
  const note = node && noteAt(node, at.string)
  if (!note) return []
  const names = propsOf(note.noteEffects).map(prop => prop.property.text.toLowerCase())
  return (Object.keys(EFFECT_NAMES) as Effect[]).filter(effect => names.includes(EFFECT_NAMES[effect]) || (effect === 'tie' && isDash(doc, note)))
}

export function toggleEffect(doc: SongDoc, at: Cell, effect: Effect): EditResult {
  const name = EFFECT_NAMES[effect]
  return editBeat(doc, at, (node, beat) => {
    const note = noteAt(node, at.string)
    if (!note) return refuse('Choose a note first.')
    const count = beat.voice.bar.staff.tuning.length
    if (effect === 'tie' && isDash(doc, note)) {
      const fret = beat.notes.find(other => other.string === count - at.string + 1)?.fret ?? 0
      return [{ from: startOf(note.noteValue), to: endOf(note.noteValue), insert: String(fret) }]
    }
    const props = note.noteEffects
    if (propsOf(props).some(prop => prop.property.text.toLowerCase() === name)) return dropProp(doc, props!, name)
    if (effect === 'tie' && !beat.previousBeat?.notes.some(other => other.string === count - at.string + 1)) {
      return refuse('A tie needs a note on the same string just before it.')
    }
    if (props?.closeBrace) return [insertAt(startOf(props.closeBrace), ` ${name}`)]
    return [insertAt(endOf(note.noteString!), `{${name}}`)]
  })
}

// Drums

export const DRUM_SOUNDS: [string, string][] = [
  ['KickHit', 'Kick'],
  ['SnareHit', 'Snare'],
  ['SnareSideStick', 'Side stick'],
  ['HiHatClosed', 'Closed hi-hat'],
  ['HiHatOpen', 'Open hi-hat'],
  ['PedalHiHatHit', 'Pedal hi-hat'],
  ['HighTomHit', 'High tom'],
  ['MidTomHit', 'Mid tom'],
  ['HighFloorTomHit', 'Floor tom'],
  ['RideMiddle', 'Ride'],
  ['CrashHighHit', 'Crash'],
]

export function drumsAt(doc: SongDoc, at: Cell): string[] {
  return barAt(doc, at)?.beats[at.beat]?.node.notes?.notes.map(note => slice(doc, note.noteValue)) ?? []
}

export function toggleDrum(doc: SongDoc, at: Cell, sound: string): EditResult {
  const edit =
    startBar(doc, at, sound) ??
    editBeat(doc, at, node => {
      const note = node.notes?.notes.find(item => slice(doc, item.noteValue) === sound)
      return note ? dropNote(node, note) : addNote(node, sound)
    })
  if ('problem' in edit) return edit
  const metas = firstBar(doc, at.track)?.metaData ?? []
  if (metas.some(meta => tagOf(meta) === 'articulation')) return edit
  const instrument = metas.findLast(meta => tagOf(meta) === 'instrument')
  return instrument ? { ...edit, changes: [...edit.changes, insertAt(endOf(instrument), '\n\\articulation defaults')] } : edit
}

// Beats and bars

export function insertBeat(doc: SongDoc, at: Cell): EditResult {
  const started = startBar(doc, at, 'r')
  if (started) return started
  const ref = barAt(doc, at)?.beats[at.beat]
  const beat = modelAt(doc, at)
  if (!ref || !beat) return refuse()
  const rest = `r.${beat.duration}`
  const change = ref.copies === 1 ? insertAt(endOf(ref.node), ` ${rest}`) : splitCopies(doc, ref, beat.duration, single => [single, rest])
  return { changes: [change], at, beats: index => (index > at.beat ? index + 1 : index), select: { ...at, beat: at.beat + 1 } }
}

export function deleteBeat(doc: SongDoc, at: Cell): EditResult {
  const bar = barAt(doc, at)
  const ref = bar?.beats[at.beat]
  const beat = modelAt(doc, at)
  if (!bar || !ref || !beat) return refuse('This bar is empty.')
  if (bar.beats.length === 1) return beat.isRest ? refuse('This is the only beat in the bar. Delete the bar instead.') : setRest(doc, at)
  const beats = (index: number) => (index === at.beat ? null : index > at.beat ? index - 1 : index)
  const select = { ...at, beat: Math.min(at.beat, bar.beats.length - 2) }
  if (ref.copies > 1) return { changes: [splitCopies(doc, ref, beat.duration, () => [])], at, beats, select }

  const following = bar.node.beats[bar.node.beats.indexOf(ref.node) + 1]
  const keepsNewLength = ref.node.durationChange && !ref.node.durationValue && following
  const remove = following
    ? { from: keepsNewLength ? contentStart(ref.node) : startOf(ref.node), to: startOf(following), insert: '' }
    : { from: endOf(bar.node.beats.at(-2)!), to: endOf(ref.node), insert: '' }
  return { changes: [remove, ...(keepsNewLength ? [] : keepLength(doc, nextNode(doc, ref.node)))], at, beats, select }
}

function restsFor(bar: model.MasterBar): string {
  const { timeSignatureNumerator: beats, timeSignatureDenominator: unit } = bar
  const known: Record<string, string> = { '4/4': 'r.1', '2/2': 'r.1', '3/4': 'r.2 {d}', '6/8': 'r.2 {d}', '2/4': 'r.2', '3/8': 'r.4 {d}', '12/8': 'r.1 {d}' }
  return known[`${beats}/${unit}`] ?? Array(beats).fill(`r.${unit}`).join(' ')
}

/** Long lines are hard to read, so every fifth bar starts a new one. */
function gapBefore(text: string, position: number): string {
  const line = text.slice(text.lastIndexOf('\n', position - 1) + 1, position)
  return (line.match(/\|/g)?.length ?? 0) >= 4 ? '\n' : ' '
}

const voicesAt = (doc: SongDoc, bar: number) => [...doc.bars].filter(([key]) => Number(key.split('/')[3]) === bar)
const firstBeatAfter = (doc: SongDoc, node: BarNode) => doc.nodes.slice(doc.nodes.indexOf(node) + 1).find(bar => bar.beats.length > 0)?.beats[0]

/** The bar's content by track, staff and voice, with every length written out so it can go anywhere. */
export type CopiedBar = Record<string, string>

export function copyBar(doc: SongDoc, bar: number): CopiedBar {
  return Object.fromEntries(
    voicesAt(doc, bar).map(([key, { beats, model: voice }]) => {
      const content = beats.map(({ node }, index) => {
        const beat = voice.beats[index]!
        const effects = node.beatEffects ? ` ${slice(doc, node.beatEffects)}` : ''
        const hasTuplet = propsOf(node.beatEffects).some(prop => prop.property.text.toLowerCase() === 'tu')
        const tuplet = beat.tupletNumerator > 1 && !hasTuplet ? ` {tu ${beat.tupletNumerator}}` : ''
        return `${slice(doc, listOf(node))}.${beat.duration}${effects}${tuplet}`
      })
      return [key.slice(0, key.lastIndexOf('/')), content.join(' ')]
    }),
  )
}

function addBar(doc: SongDoc, bar: number, contentOf: (voice: string) => string): EditResult {
  const changes = voicesAt(doc, bar).flatMap(([key, { node }]) => {
    const content = contentOf(key.slice(0, key.lastIndexOf('/')))
    const position = endOf(node.pipe ?? node)
    const gap = gapBefore(doc.text, position)
    return [insertAt(position, node.pipe ? `${gap}${content} |` : ` |${gap}${content}`), ...keepLength(doc, firstBeatAfter(doc, node))]
  })
  return { changes, bars: index => (index > bar ? index + 1 : index) }
}

export function insertBar(doc: SongDoc, bar: number, first?: string): EditResult {
  return addBar(doc, bar, () => first ?? restsFor(doc.score.masterBars[bar]!))
}

export function pasteBar(doc: SongDoc, bar: number, copied: CopiedBar): EditResult {
  return addBar(doc, bar, voice => copied[voice] || restsFor(doc.score.masterBars[bar]!))
}

export function deleteBar(doc: SongDoc, bar: number): EditResult {
  const last = doc.score.masterBars.length - 1
  const bars = (index: number) => (index === bar ? null : index > bar ? index - 1 : index)
  const changes = voicesAt(doc, bar).flatMap(([, { node }]): Change[] => {
    const [first] = node.beats
    if (last === 0) {
      return first ? [{ from: startOf(first), to: endOf(node.beats.at(-1)!), insert: restsFor(doc.score.masterBars[0]!) }] : []
    }
    let from = first ? startOf(first) : node.pipe ? startOf(node.pipe) : endOf(node)
    // Settings such as a time signature move on to the next bar, unless there is none.
    if (bar === last && node.metaData[0]) from = startOf(node.metaData[0])
    let to = endOf(node.pipe ?? node)
    while (/[ \t]/.test(doc.text[to] ?? '')) to++
    const line = doc.text.slice(doc.text.lastIndexOf('\n', from - 1) + 1, from)
    if (!line.trim() && doc.text[to] === '\n') to++
    return [{ from, to, insert: '' }, ...keepLength(doc, firstBeatAfter(doc, node))]
  })
  return { changes, bars }
}

export interface BarProblem {
  bar: number
  /** How many beats too many, or missing when negative. */
  beats: number
}

export function barProblems(doc: SongDoc, track: number): BarProblem[] {
  const found = new Map<number, BarProblem>()
  for (const [key, { beats, model: voice }] of doc.bars) {
    const [barTrack, , , bar] = key.split('/').map(Number) as [number, number, number, number]
    const { masterBar } = voice.bar
    const [only] = voice.beats
    if (barTrack !== track || beats.length === 0 || masterBar.isAnacrusis || found.has(bar)) continue
    if (voice.beats.length === 1 && only!.isRest && only!.duration === 1) continue
    const played = voice.beats.reduce((sum, beat) => sum + (beat.graceType === 0 ? beat.displayDuration : 0), 0)
    const difference = (played - masterBar.calculateDuration()) / (3840 / masterBar.timeSignatureDenominator)
    if (Math.abs(difference) > 0.02) found.set(bar, { bar, beats: Math.round(difference * 100) / 100 })
  }
  return [...found.values()].sort((a, b) => a.bar - b.bar)
}

// Song settings

const SONG_TAGS = new Set(['title', 'subtitle', 'artist', 'album', 'words', 'music', 'wordsandmusic', 'copyright', 'copyright2', 'instructions', 'notices', 'tab'])
const quote = (value: string) => JSON.stringify(value.replace(/\s+/g, ' ').trim())
const firstBar = (doc: SongDoc, track: number) => doc.bars.get(keyOf({ track, staff: 0, voice: 0, bar: 0 }))?.node
export const findMeta = (doc: SongDoc, track: number, tag: string) => firstBar(doc, track)?.metaData.find(meta => tagOf(meta) === tag)

function contentOfBar(node: BarNode): number {
  const [beat] = node.beats
  return beat ? startOf(beat) : node.pipe ? startOf(node.pipe) : endOf(node)
}

/** Where the lines about the whole song end. */
function headerEnd(doc: SongDoc): number {
  const node = doc.nodes[0]!
  const other = node.metaData.find(meta => !SONG_TAGS.has(tagOf(meta)))
  return other ? startOf(other) : contentOfBar(node)
}

export function replaceArguments(meta: MetaNode, value: string): Change {
  return meta.arguments ? { from: startOf(meta.arguments), to: endOf(meta.arguments), insert: value } : insertAt(endOf(meta.tag), ` ${value}`)
}

export function setInfo(doc: SongDoc, tag: 'title' | 'artist', value: string): EditResult {
  const meta = findMeta(doc, 0, tag)
  if (meta) return { changes: [replaceArguments(meta, quote(value))] }
  const before = tag === 'artist' ? (findMeta(doc, 0, 'subtitle') ?? findMeta(doc, 0, 'title')) : undefined
  if (before) return { changes: [insertAt(endOf(before), `\n\\${tag} ${quote(value)}`)] }
  const first = doc.nodes[0]!.metaData[0]
  return { changes: [insertAt(first ? startOf(first) : headerEnd(doc), `\\${tag} ${quote(value)}\n`)] }
}

export function setTempo(doc: SongDoc, tempo: number): EditResult {
  const meta = findMeta(doc, 0, 'tempo')
  return { changes: [meta ? replaceArguments(meta, String(tempo)) : insertAt(headerEnd(doc), `\\tempo ${tempo}\n`)] }
}

export function setTimeSignature(doc: SongDoc, beats: number, unit: number): EditResult {
  const value = `(${beats} ${unit})`
  const written = doc.score.tracks.flatMap((_, track) => findMeta(doc, track, 'ts') ?? [])
  if (written.length) return { changes: written.map(meta => replaceArguments(meta, value)) }
  return { changes: [insertAt(contentOfBar(doc.nodes[0]!), `\\ts ${value}\n`)] }
}

export function renameTrack(doc: SongDoc, track: number, name: string): EditResult {
  const meta = doc.trackMeta[track]
  if (!meta) return { changes: [insertAt(headerEnd(doc), `\\track ${quote(name)}\n`)] }
  const first = meta.arguments?.arguments[0]
  if (!first) return { changes: [insertAt(endOf(meta.tag), ` ${quote(name)}`)] }
  return { changes: [{ from: startOf(first), to: endOf(first), insert: quote(name) }] }
}

export function setTrackMeta(doc: SongDoc, track: number, tag: string, value: string): EditResult {
  const meta = findMeta(doc, track, tag)
  if (meta) return { changes: [replaceArguments(meta, value)] }
  const start = doc.trackMeta[track]
  return { changes: [start ? insertAt(endOf(start), `\n\\${tag} ${value}`) : insertAt(headerEnd(doc), `\\${tag} ${value}\n`)] }
}

export const setInstrument = (doc: SongDoc, track: number, program: number): EditResult => setTrackMeta(doc, track, 'instrument', String(program))

export function setTuning(doc: SongDoc, track: number, tuning: string[]): EditResult {
  for (const [key, bar] of doc.bars) {
    const tooLow = key.startsWith(`${track}/`) && bar.beats.some(({ node }) => node.notes?.notes.some(note => (stringOf(note) ?? 0) > tuning.length))
    if (tooLow) return refuse(`Some notes use strings that a tuning with ${tuning.length} strings does not have.`)
  }
  return setTrackMeta(doc, track, 'tuning', `(${tuning.join(' ')})`)
}

export type TrackKind = 'guitar' | 'bass' | 'drums'

const NEW_TRACKS: Record<TrackKind, { name: string; setup: string }> = {
  guitar: { name: 'Guitar', setup: '\\instrument 25\n\\tuning (E4 B3 G3 D3 A2 E2)' },
  bass: { name: 'Bass', setup: '\\instrument 33\n\\clef F4\n\\tuning (G2 D2 A1 E1)' },
  drums: { name: 'Drums', setup: '\\instrument percussion\n\\articulation defaults' },
}

export function addTrack(doc: SongDoc, kind: TrackKind): EditResult {
  const { name, setup } = NEW_TRACKS[kind]
  const names = doc.score.tracks.map(track => track.name)
  let unique = name
  for (let n = 2; names.includes(unique); n++) unique = `${name} ${n}`
  const rests = doc.score.masterBars.map(restsFor)
  const lines: string[] = []
  for (let i = 0; i < rests.length; i += 4) lines.push(`${rests.slice(i, i + 4).join(' | ')} |`)
  const lastBar = doc.nodes.at(-1)!
  const changes = [
    ...(lastBar.pipe ? [] : [insertAt(endOf(lastBar), ' |')]),
    insertAt(doc.text.length, `${doc.text.endsWith('\n') ? '' : '\n'}\n\\track ${quote(unique)}\n${setup}\n${lines.join('\n')}\n`),
  ]
  return { changes: mergeSamePlace(changes), sameStructure: true }
}

/** Two insertions at the end of the text must keep their order. */
const mergeSamePlace = (changes: Change[]): Change[] =>
  changes.length === 2 && changes[0]!.from === changes[1]!.from ? [{ ...changes[0]!, insert: changes[0]!.insert + changes[1]!.insert }] : changes

export function removeTrack(doc: SongDoc, track: number): EditResult {
  const meta = doc.trackMeta[track]
  if (!meta || doc.score.tracks.length === 1) return refuse('A song needs at least one track.')
  const next = doc.trackMeta[track + 1]
  const following = firstBar(doc, track + 1)?.beats[0]
  return {
    changes: [{ from: startOf(meta), to: next ? startOf(next) : doc.text.length, insert: '' }, ...keepLength(doc, following)],
    tracks: index => (index === track ? null : index > track ? index - 1 : index),
    sameStructure: true,
  }
}
