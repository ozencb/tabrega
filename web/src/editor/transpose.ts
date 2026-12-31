import type { model } from '@coderline/alphatab'
import { isStretch, LAST_FRET, refit, type FitBeat, type FitNote, type Place } from './refit.ts'
import {
  applyChanges, endOf, findMeta, openSong, propsOf, replaceArguments, setInfo, setTrackMeta, slice, startOf, tagOf,
  type Change, type EditResult, type MetaNode, type NoteNode, type PropsNode, type SongDoc,
} from './song-edit.ts'
import { pitch } from './tunings.ts'

export interface TransposeOptions {
  /** In semitones. */
  shift: number
  title: string
  /** New strings by track. The notes keep their pitch, apart from the shift. */
  tracks: Record<number, { tuning?: string[] | undefined; capo?: number | undefined }>
}

/** `changed` names what is no longer as it was, to tell the user. */
export type Transposed = { text: string; changed: string[] } | { problem: string }

const HARMONIC_NATURAL = 1
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
/** From seven flats to seven sharps. */
const MAJOR = ['cb', 'gb', 'db', 'ab', 'eb', 'bb', 'f', 'c', 'g', 'd', 'a', 'e', 'b', 'f#', 'c#']
const MINOR = ['ab', 'eb', 'bb', 'f', 'c', 'g', 'd', 'a', 'e', 'b', 'f#', 'c#', 'g#', 'd#', 'a#']

const mod12 = (value: number) => ((value % 12) + 12) % 12
const nameOf = (note: number, flats: boolean) => (flats ? FLATS : SHARPS)[mod12(note)]!

/** The key signature with the fewest marks. Counts sharps, or flats when negative. */
function shiftKey(key: number, shift: number): number {
  if (mod12(shift) === 0) return key
  const sharps = mod12(key + 7 * shift)
  return sharps > 6 || (sharps === 6 && key < 0) ? sharps - 12 : sharps
}

function shiftChordName(name: string, shift: number, flats: boolean): string {
  return name.replace(/(^|\/)([A-G])([#b]?)(?=[^a-z]|m|sus|dim|aug|add|$)/g, (_, before: string, letter: string, accidental: string) => {
    const note = SHARPS.indexOf(letter) + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0)
    return before + nameOf(note + shift, flats)
  })
}

type Props = PropsNode | undefined
type Prop = PropsNode['properties'][number]
/** Gives the new text of a property, null to drop it, or undefined to leave it. */
type Rewrite = (name: string, prop: Prop) => string | null | undefined

function rewriteProps(doc: SongDoc, props: Props, rewrite: Rewrite): Change[] {
  if (!props) return []
  const old = propsOf(props)
  const written = old.map(prop => rewrite(prop.property.text.toLowerCase(), prop))
  if (written.every(value => value === undefined)) return []
  if (written.every(value => value === null)) {
    let from = startOf(props)
    while (/[ \t]/.test(doc.text[from - 1] ?? '')) from--
    return [{ from, to: endOf(props), insert: '' }]
  }
  const kept = old.flatMap((prop, i) => (written[i] === null ? [] : (written[i] ?? slice(doc, prop))))
  return [{ from: startOf(props), to: endOf(props), insert: `{${kept.join(' ')}}` }]
}

/** Changes the first number of a property such as `barre 5` or `tr 7 16`, and leaves the rest. */
function withNumber(doc: SongDoc, prop: Prop, change: (value: number) => number | null): string | null | undefined {
  const first = prop.arguments?.arguments[0]
  if (!first || !('value' in first) || typeof first.value !== 'number') return undefined
  const value = change(first.value)
  if (value === null || value < 0) return null
  const from = startOf(prop)
  return applyChanges(slice(doc, prop), [{ from: startOf(first) - from, to: endOf(first) - from, insert: String(value) }])
}

const replace = (node: { start?: { offset: number }; end?: { offset: number } }, insert: string): Change => ({ from: startOf(node), to: endOf(node), insert })

/** Gives notes that must share a string the same number. */
function chainsOf(beats: model.Beat[]): (note: model.Note) => number {
  const parents = new Map<model.Note, model.Note>()
  const rootOf = (note: model.Note): model.Note => {
    let root = note
    for (let parent = parents.get(root); parent; parent = parents.get(root)) root = parent
    return root
  }
  const numbers = new Map<model.Note, number>()
  for (const note of beats.flatMap(beat => beat.notes)) {
    for (const other of [note.isTieDestination ? note.tieOrigin : null, note.hammerPullDestination, note.slideTarget]) {
      if (!other || other.string !== note.string) continue
      const [a, b] = [rootOf(note), rootOf(other)]
      if (a !== b) parents.set(a, b)
    }
  }
  return note => {
    const root = rootOf(note)
    if (!numbers.has(root)) numbers.set(root, numbers.size)
    return numbers.get(root)!
  }
}

interface WrittenNote extends FitNote {
  node: NoteNode
  model: model.Note
  /** A natural harmonic that has no place on the new strings, and becomes a fretted note. */
  losesHarmonic: boolean
}

interface WrittenBeat extends FitBeat {
  notes: WrittenNote[]
  effects: Props
  bar: number
}

interface Strings {
  /** MIDI notes with the capo, the highest first. */
  before: number[]
  after: number[]
  shift: number
}

function readNote(note: model.Note, node: NoteNode, chain: number, { before, after, shift }: Strings): WrittenNote {
  const string = before.length - note.string + 1
  const open = before[string - 1]!
  const written = { node, model: note, string, fret: note.fret, chain, losesHarmonic: false }
  if (note.isDead) return { ...written, pitch: null }
  if (note.harmonicType !== (HARMONIC_NATURAL as model.HarmonicType)) return { ...written, pitch: open + note.fret + shift }
  const same = after.flatMap((other, i) => (other === open + shift ? i + 1 : []))
  if (same.length) return { ...written, pitch: open + note.fret + shift, only: same }
  let sound = open + note.harmonicPitch + shift
  while (sound > Math.max(...after) + LAST_FRET) sound -= 12
  return { ...written, pitch: sound, losesHarmonic: true }
}

/** The beats of each voice of a staff. Copies such as `1.1.8*4` are one beat, as they are one piece of text. */
function readVoices(doc: SongDoc, staff: model.Staff, strings: Strings): WrittenBeat[][] {
  const voices = new Map<string, WrittenBeat[]>()
  const chains = new Map<string, (note: model.Note) => number>()
  for (const [key, bar] of doc.bars) {
    const [track, staffIndex, voice, index] = key.split('/').map(Number) as [number, number, number, number]
    if (track !== staff.track.index || staffIndex !== staff.index) continue
    const id = String(voice)
    if (!chains.has(id)) chains.set(id, chainsOf(staff.bars.flatMap(other => other.voices[voice]?.beats ?? [])))
    const beats = voices.get(id) ?? voices.set(id, []).get(id)!
    bar.beats.forEach(({ node, copy, copies }, i) => {
      if (copy > 0) return
      const first = bar.model.beats[i]!
      const last = bar.model.beats[i + copies - 1]!
      const notes = (node.notes?.notes ?? []).flatMap(written => {
        const note = first.notes.find(other => strings.before.length - other.string + 1 === written.noteString?.value)
        return note ? [readNote(note, written, chains.get(id)!(note), strings)] : []
      })
      beats.push({ notes, effects: node.beatEffects, bar: index, start: first.absoluteDisplayStart, end: last.absoluteDisplayStart + last.displayDuration })
    })
  }
  return [...voices.values()]
}

function writeBeat(doc: SongDoc, beat: WrittenBeat, places: Place[], shift: number): Change[] {
  const moves = beat.notes.map((note, i) => (places[i]!.fret === null ? 0 : places[i]!.fret! - note.fret))
  const sameStrings = beat.notes.every((note, i) => places[i]!.string === note.string)
  const sameShape = sameStrings && moves.every(move => move === moves[0])
  const open = beat.notes.some((note, i) => note.pitch !== null && (note.fret === 0 || places[i]!.fret === 0))
  const keepsFingers = sameShape && (moves[0] === 0 || !open)

  const changes = beat.notes.flatMap((note, i): Change[] => {
    const { string, fret } = places[i]!
    const value = slice(doc, note.node.noteValue)
    return [
      ...(fret !== null && /^\d+$/.test(value) && Number(value) !== fret ? [replace(note.node.noteValue, String(fret))] : []),
      ...(string === note.string ? [] : [replace(note.node.noteString!, String(string))]),
      ...rewriteProps(doc, note.node.noteEffects, (name, prop) => {
        if (name === 'nh' && note.losesHarmonic) return null
        // It was chosen for the old pitch.
        if (name === 'acc' && shift !== 0) return null
        if (name === 'lf' && !keepsFingers) return null
        if (name === 'rf' && string !== note.string) return null
        if (name === 'tr') return withNumber(doc, prop, value => (note.pitch === null || fret === null ? value : value - note.fret + fret))
        return undefined
      }),
    ]
  })
  const effects = rewriteProps(doc, beat.effects, (name, prop) =>
    name === 'barre' && beat.notes.length ? (sameShape ? withNumber(doc, prop, value => (value + moves[0]! > 0 ? value + moves[0]! : null)) : null) : undefined,
  )
  return [...changes, ...effects]
}

function writeNamedNotes(doc: SongDoc, staff: model.Staff, shift: number): Change[] {
  return [...doc.bars].flatMap(([key, bar]) => {
    const [track, staffIndex] = key.split('/').map(Number)
    if (track !== staff.track.index || staffIndex !== staff.index) return []
    const flats = shiftKey(bar.model.bar.keySignature, shift) < 0
    return bar.beats.flatMap(({ node, copy }) =>
      copy > 0
        ? []
        : (node.notes?.notes ?? []).flatMap(note => {
            const [, letter, accidentals, octave] = /^([a-g])(#{0,2}|x|b{0,2})(\d+)$/i.exec(slice(doc, note.noteValue)) ?? []
            if (!letter) return []
            const raised = accidentals === 'x' ? 2 : accidentals!.startsWith('b') ? -accidentals!.length : accidentals!.length
            const value = Number(octave) * 12 + SHARPS.indexOf(letter.toUpperCase()) + raised + shift
            return [
              replace(note.noteValue, `${nameOf(value, flats).toLowerCase()}${Math.floor(value / 12)}`),
              ...rewriteProps(doc, note.noteEffects, name => (name === 'acc' ? null : undefined)),
            ]
          }),
    )
  })
}

/** Key signatures and chord names. Chord diagrams are taken out, as their frets are no longer right. */
function writeHarmony(doc: SongDoc, isChanged: (track: number) => boolean, shift: number): { changes: Change[]; lostDiagrams: boolean } {
  const changes: Change[] = []
  let lostDiagrams = false
  const seen = new Set<unknown>()
  for (const [key, { node, model: voice }] of doc.bars) {
    if (seen.has(node)) continue
    seen.add(node)
    const { keySignature, keySignatureType } = voice.bar
    const to = shiftKey(keySignature, shift)
    for (const meta of node.metaData) {
      if (tagOf(meta) === 'ks' && to !== keySignature) {
        const name = keySignatureType === 1 ? `${MINOR[to + 7]}minor` : slice(doc, meta).toLowerCase().includes('major') ? `${MAJOR[to + 7]}major` : MAJOR[to + 7]!
        changes.push(replaceArguments(meta, name.includes('#') ? `"${name}"` : name))
      }
      if (tagOf(meta) === 'chord' && isChanged(Number(key.split('/')[0]))) {
        changes.push(removeMeta(doc, meta))
        lostDiagrams = true
      }
    }
    if (shift === 0) continue
    const flats = to < 0
    for (const beat of node.beats) {
      changes.push(
        ...rewriteProps(doc, beat.beatEffects, (name, prop) => {
          const first = prop.arguments?.arguments[0]
          if (name !== 'ch' || !first || !('text' in first)) return undefined
          return `${slice(doc, prop.property)} ${JSON.stringify(shiftChordName(String(first.text), shift, flats))}`
        }),
      )
    }
  }
  return { changes, lostDiagrams }
}

function removeMeta(doc: SongDoc, meta: MetaNode): Change {
  let to = endOf(meta)
  while (/[ \t]/.test(doc.text[to] ?? '')) to++
  const from = startOf(meta)
  const startsLine = !doc.text.slice(doc.text.lastIndexOf('\n', from - 1) + 1, from).trim()
  if (startsLine && doc.text.startsWith('\r\n', to)) to += 2
  else if (startsLine && doc.text[to] === '\n') to++
  return { from, to, insert: '' }
}

const changesOf = (edit: EditResult): Change[] => ('problem' in edit ? [] : edit.changes)

const allBeats = (score: model.Score) =>
  score.tracks.flatMap(track => track.staves.flatMap(staff => staff.bars.flatMap(bar => bar.voices.flatMap(voice => voice.beats))))

/** Compares what is heard before and after, so a mistake here can never be saved as a wrong note. */
function isSameMusic(before: model.Score, after: model.Score, shift: number): boolean {
  const [old, next] = [allBeats(before), allBeats(after)]
  const facts = (note: model.Note, moved: number) => {
    const fixed = note.isPercussion || note.isDead
    // A harmonic that became a fretted note can be some octaves lower.
    const sound = fixed ? (note.isDead ? 'x' : note.realValue) : mod12(note.realValue + moved)
    return [sound, note.isTieDestination && note.tieOrigin !== null, note.hammerPullDestination !== null, note.slideTarget !== null].join()
  }
  return (
    old.length === next.length &&
    old.every((beat, i) => {
      const other = next[i]!
      if (beat.playbackDuration !== other.playbackDuration || beat.playbackStart !== other.playbackStart) return false
      const plain = (notes: model.Note[]) => notes.filter(note => !note.isDead && !note.isPercussion && note.harmonicType !== (HARMONIC_NATURAL as model.HarmonicType))
      const heights = (notes: model.Note[], moved: number) => notes.map(note => note.realValue + moved).sort((a, b) => a - b).join()
      const hasNatural = plain(beat.notes).length !== beat.notes.filter(note => !note.isDead && !note.isPercussion).length
      if (!hasNatural && heights(plain(beat.notes), shift) !== heights(plain(other.notes), 0)) return false
      return beat.notes.map(note => facts(note, shift)).sort().join('|') === other.notes.map(note => facts(note, 0)).sort().join('|')
    })
  )
}

const REASONS = {
  low: 'has a note that is too low for its strings. Try a higher key or a lower tuning.',
  high: 'has a note that is too high for its strings. Try a lower key.',
  chord: 'has a chord or linked notes that do not fit on its strings. Try another key, tuning or capo.',
}

export function transpose(doc: SongDoc, { shift, title, tracks }: TransposeOptions): Transposed {
  const changes: Change[] = [...changesOf(setInfo(doc, 'title', title))]
  const changedTracks = new Set<number>()
  let lostHarmonics = false
  let stretches = 0

  for (const track of doc.score.tracks) {
    const { tuning, capo } = tracks[track.index] ?? {}
    if (track.staves.every(staff => staff.isPercussion)) continue
    if (shift === 0 && !tuning && capo === undefined) continue
    changedTracks.add(track.index)
    if (tuning) changes.push(...changesOf(setTrackMeta(doc, track.index, 'tuning', `(${tuning.join(' ')})`)))
    if (capo !== undefined && (capo > 0 || findMeta(doc, track.index, 'capo'))) changes.push(...changesOf(setTrackMeta(doc, track.index, 'capo', String(capo))))

    for (const staff of track.staves) {
      if (staff.isPercussion) continue
      if (!staff.isStringed) {
        if (shift !== 0) changes.push(...writeNamedNotes(doc, staff, shift))
        continue
      }
      const strings: Strings = {
        before: staff.tuning.map(open => open + staff.capo),
        after: (tuning?.map(pitch) ?? staff.tuning).map(open => open + (capo ?? staff.capo)),
        shift,
      }
      const voices = readVoices(doc, staff, strings)
      for (const [voice, fitted] of refit(voices, strings.after).entries()) {
        const beats = voices[voice]!
        if ('reason' in fitted) return { problem: `Bar ${beats[fitted.beat]!.bar + 1} of ${track.name || 'the song'} ${REASONS[fitted.reason]}` }
        beats.forEach((beat, i) => {
          const places = fitted.places[i]!
          changes.push(...writeBeat(doc, beat, places, shift))
          if (beat.notes.some(note => note.losesHarmonic)) lostHarmonics = true
          if (isStretch(places, beat.notes)) stretches++
        })
      }
    }
  }

  const refuse = { problem: 'This song uses notation that cannot be transposed yet. Nothing was saved.' }
  const moved = openSong(applyChanges(doc.text, changes))
  if ('reason' in moved) return refuse
  // A second step, as a chord name and a barre can be in the same braces.
  const harmony = writeHarmony(moved, track => changedTracks.has(track), shift)
  const next = openSong(applyChanges(moved.text, harmony.changes))
  if ('reason' in next || !isSameMusic(doc.score, next.score, shift)) return refuse
  return {
    text: next.text,
    changed: [
      ...(harmony.lostDiagrams ? ['chord diagrams were removed'] : []),
      ...(lostHarmonics ? ['natural harmonics became fretted notes'] : []),
      ...(stretches ? [`${stretches} ${stretches === 1 ? 'chord is' : 'chords are'} a wide stretch`] : []),
    ],
  }
}
