import { exporter, importer, model, Settings } from '@coderline/alphatab'
import { checkImport, MAX_UNPACKED_BYTES, TooLargeError } from './unpack.ts'

export type Conversion = { text: string; lost: string[] } | { failed: 'unreadable' | 'too-large' | 'changed' }

type Points = model.BendPoint[] | null

const points = (list: Points) => list?.map(point => [point.offset, point.value]).sort((a, b) => a[0]! - b[0]!)

const NOTE_MARKS: [label: string, value: (note: model.Note) => unknown][] = [
  ['palm mutes', note => note.isPalmMute],
  ['let ring', note => note.isLetRing],
  ['dead notes', note => note.isDead],
  ['ghost notes', note => note.isGhost],
  ['hammer-ons and pull-offs', note => note.isHammerPullOrigin],
  ['slides', note => [note.slideInType, note.slideOutType]],
  ['bends', note => [note.bendType, points(note.bendPoints)]],
  ['vibrato', note => [note.vibrato, note.beat.vibrato]],
  ['harmonics', note => [note.harmonicType, note.harmonicValue]],
  ['staccato', note => note.isStaccato],
  ['accents', note => note.accentuated],
  ['tapping', note => [note.isLeftHandTapped, note.beat.tap, note.beat.slap, note.beat.pop]],
  ['trills', note => note.isTrill && [note.trillValue, note.trillSpeed]],
  ['dynamics', note => note.dynamics],
  ['fingering', note => [note.leftHandFinger, note.rightHandFinger]],
  ['octave signs', note => [note.beat.ottava, note.beat.voice.bar.clefOttava]],
  ['drum sounds', note => note.isPercussion && note.realValue],
]

const BEAT_MARKS: [label: string, value: (beat: model.Beat) => unknown][] = [
  ['tremolo picking', beat => beat.isTremolo && beat.tremoloSpeed],
  ['whammy bar', beat => [beat.whammyBarType, points(beat.whammyBarPoints)]],
  ['strums', beat => [beat.brushType, beat.pickStroke]],
  ['chord names', beat => beat.chord?.name],
  ['lyrics', beat => beat.lyrics],
  ['text', beat => beat.text],
]

const SCORE_MARKS: [label: string, value: (score: model.Score) => unknown][] = [
  ['instruments', score => score.tracks.map(track => !track.isPercussion && track.playbackInfo.program)],
  ['section names', score => score.masterBars.map(bar => bar.section && [bar.section.marker, bar.section.text])],
  ['fermatas', score => score.masterBars.map(bar => [...(bar.fermata ?? [])].map(([position, fermata]) => [Math.round(position), fermata.type]))],
]

const sortedNotes = (beat: model.Beat) => [...beat.notes].sort((a, b) => a.realValue - b.realValue || a.string - b.string)

const staves = (score: model.Score) => score.tracks.map(track => track.staves)

const isSounding = (beat: model.Beat) => beat.notes.length > 0 || beat.deadSlapped

/** Rests are left out: a gap can be written in several ways, and the notes around it show whether it kept its length. */
const voices = (staff: model.Staff) => staff.bars.map(bar => bar.voices.map(voice => voice.beats.filter(isSounding)).filter(beats => beats.length))

/** Guitar Pro 3 to 5 files name the first tempo twice, so only real changes count. */
function tempos(score: model.Score): unknown {
  let current = 120
  return score.masterBars.map(bar => {
    const last = new Map(bar.tempoAutomations.map(tempo => [tempo.ratioPosition.toFixed(3), tempo.value]))
    return [...last].filter(([, value]) => {
      const isChange = value !== current
      current = value
      return isChange
    })
  })
}

function structure(score: model.Score): unknown {
  return [
    tempos(score),
    score.masterBars.map(bar => [
      bar.timeSignatureNumerator, bar.timeSignatureDenominator, bar.isRepeatStart, bar.repeatCount, bar.alternateEndings, bar.isAnacrusis,
      bar.tripletFeel, [...(bar.directions ?? [])].sort((a, b) => a - b),
    ]),
    staves(score).map(track =>
      track.map(staff => [
        staff.capo,
        staff.isPercussion,
        staff.showTablature && staff.tuning,
        voices(staff).map(bar =>
          bar.map(beats =>
            beats.map(beat => [beat.graceType, sortedNotes(beat).map(note => [!note.isPercussion && note.realValue, note.isTieDestination, staff.showTablature && note.string])]),
          ),
        ),
      ]),
    ),
  ]
}

// A quarter is 960 ticks. Tuplets such as 7:4 have no whole number of them, and the error adds up along a bar.
const START_TOLERANCE = 10
const LENGTH_TOLERANCE = 2

const sameTiming = (a: model.Beat, b: model.Beat) =>
  Math.abs(a.playbackStart - b.playbackStart) <= START_TOLERANCE && Math.abs(a.playbackDuration - b.playbackDuration) <= LENGTH_TOLERANCE

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const PLAIN_BEAT = new model.Beat()

/** Null when notes, rhythm or structure differ, otherwise the names of lost playing marks. */
export function compare(before: model.Score, after: model.Score): string[] | null {
  if (!same(structure(before), structure(after))) return null
  const sounding = (score: model.Score) => staves(score).flat().flatMap(staff => voices(staff).flat(2))
  const [a, b] = [sounding(before), sounding(after)]
  if (!a.every((beat, i) => sameTiming(beat, b[i]!))) return null

  const noteMarks = (beats: model.Beat[], value: (note: model.Note) => unknown) => beats.flatMap(sortedNotes).map(value)
  const beatMarks = (score: model.Score, value: (beat: model.Beat) => unknown) =>
    staves(score)
      .flat()
      .flatMap(staff => staff.bars.flatMap(bar => bar.voices.flatMap(voice => voice.beats)))
      .filter(beat => isSounding(beat) || !same(value(beat), value(PLAIN_BEAT)))
      .map(value)
  return [
    ...SCORE_MARKS.filter(([, value]) => !same(value(before), value(after))),
    ...NOTE_MARKS.filter(([, value]) => !same(noteMarks(a, value), noteMarks(b, value))),
    ...BEAT_MARKS.filter(([, value]) => !same(beatMarks(before, value), beatMarks(after, value))),
  ].map(([label]) => label)
}

/** Guitar Pro 3 to 5 files can leave a drum note, mostly a tied one, without a drum. alphaTab cannot write those. */
function nameDrums(score: model.Score): void {
  for (const staff of staves(score).flat().filter(staff => staff.isPercussion)) {
    const last = new Map<number, number>()
    for (const note of staff.bars.flatMap(bar => bar.voices.flatMap(voice => voice.beats.flatMap(beat => beat.notes)))) {
      // A note without a drum is read as drum 0.
      if (!Number.isNaN(note.percussionArticulation) && note.realValue !== 0) last.set(note.string, note.percussionArticulation)
      else if (last.has(note.string)) note.percussionArticulation = last.get(note.string)!
    }
  }
}

function read(bytes: Uint8Array): model.Score | null {
  const settings = new Settings()
  settings.importer.maxDecodingBufferSize = MAX_UNPACKED_BYTES
  try {
    const score = importer.ScoreLoader.loadScoreFromBytes(bytes, settings)
    if (!score.masterBars.length || !score.tracks.length) return null
    nameDrums(score)
    return score
  } catch {
    return null
  }
}

/**
 * alphaTab writes a drum it cannot name as a snare. MusicXML files, and some Guitar Pro
 * files, bring their own drum kit, so use alphaTab's kit for drums that sound the same.
 */
function useStandardDrums(score: model.Score): void {
  for (const track of score.tracks) {
    const notes = track.staves
      .filter(staff => staff.isPercussion)
      .flatMap(staff => staff.bars.flatMap(bar => bar.voices.flatMap(voice => voice.beats.flatMap(beat => beat.notes))))
      .map(note => ({ note, id: track.percussionArticulations[note.percussionArticulation]?.id ?? note.percussionArticulation, sound: note.realValue }))
    if (!notes.length) continue
    track.percussionArticulations = []
    for (const { note, id, sound } of notes) {
      note.percussionArticulation = id
      if (note.realValue !== sound) note.percussionArticulation = sound
    }
  }
}

const REST_LENGTHS = [1, 2, 4, 8, 16, 32, 64, 128, 256]
const SHORTEST = 15
const TUPLETS = [[3, 2], [5, 4], [6, 4], [7, 4]] as const

function rest(duration: number, [numerator, denominator]: readonly [number, number] = [-1, -1]): model.Beat {
  const beat = new model.Beat()
  beat.isEmpty = false
  beat.duration = duration as model.Duration
  beat.tupletNumerator = numerator
  beat.tupletDenominator = denominator
  return beat
}

/** Rests that fill this many ticks. When plain ones cannot, some tuplet rests come first. */
function restsFor(ticks: number): model.Beat[] {
  const isPlain = (value: number) => value > -0.5 && Math.abs(value - Math.round(value / SHORTEST) * SHORTEST) < 0.5
  const rests: model.Beat[] = []
  let left = ticks
  if (!isPlain(left)) {
    search: for (const tuplet of TUPLETS) {
      for (const duration of REST_LENGTHS) {
        const length = ((3840 / duration) * tuplet[1]) / tuplet[0]
        for (let count = 1; count < tuplet[0]; count++) {
          if (!isPlain(ticks - count * length)) continue
          for (let i = 0; i < count; i++) rests.push(rest(duration, tuplet))
          left -= count * length
          break search
        }
      }
    }
  }
  left = Math.round(left)
  for (const duration of REST_LENGTHS) {
    for (; left >= 3840 / duration; left -= 3840 / duration) rests.push(rest(duration))
  }
  return rests
}

/** alphaTab's MusicXML reader fills gaps with a rest of any length, but writes it to alphaTex as a very short one. */
function isGap(beat: model.Beat): boolean {
  const length = beat.overrideDisplayDuration
  if (length === undefined || isSounding(beat)) return false
  beat.overrideDisplayDuration = undefined
  beat.updateDurations()
  const written = beat.displayDuration
  beat.overrideDisplayDuration = length
  beat.updateDurations()
  return Math.abs(written - length) > 0.5
}

function writeOutGap(gap: model.Beat): model.Beat[] {
  const rests = restsFor(gap.overrideDisplayDuration!)
  for (const beat of rests) beat.dynamics = gap.dynamics
  if (rests[0]) Object.assign(rests[0], { text: gap.text, lyrics: gap.lyrics, fermata: gap.fermata })
  return rests
}

function writeOutGaps(score: model.Score): void {
  for (const voice of staves(score).flat().flatMap(staff => staff.bars.flatMap(bar => bar.voices))) {
    if (!voice.beats.some(isGap)) continue
    const beats = voice.beats.flatMap(beat => (isGap(beat) ? writeOutGap(beat) : beat))
    voice.beats = []
    for (const beat of beats) voice.addBeat(beat)
  }
}

/** Works around things that alphaTab writes in a way it then reads differently. */
function prepare(score: model.Score): void {
  // Its MusicXML reader returns non-breaking spaces.
  const clean = (value: string) => value.replaceAll('\u00A0', ' ')
  for (const field of ['title', 'artist', 'album', 'copyright'] as const) score[field] = clean(score[field])
  for (const track of score.tracks) {
    track.name = clean(track.name)
    track.shortName = clean(track.shortName)
  }
  // "Common time" is always read as 4/4.
  for (const bar of score.masterBars) {
    if (bar.timeSignatureNumerator !== 4 || bar.timeSignatureDenominator !== 4) bar.timeSignatureCommon = false
  }
  // A last bar with nothing in it is dropped, and confuses the voice written after it. A rest does neither.
  for (const staff of staves(score).flat()) {
    const last = staff.bars.at(-1)
    const empty = last?.voices.filter((voice, i) => voice.isEmpty && (last.isEmpty || i < last.voices.length - 1)) ?? []
    for (const voice of empty) {
      voice.beats = []
      voice.addBeat(rest(1))
    }
    if (empty.length) last!.finish(new Settings())
  }
  // It writes the dynamics of beats, but MusicXML files can set them on notes only.
  for (const beat of staves(score).flat().flatMap(staff => voices(staff).flat(2))) beat.dynamics = beat.notes[0]?.dynamics ?? beat.dynamics
  useStandardDrums(score)
  writeOutGaps(score)
}

export function convert(ext: string, bytes: Uint8Array): Conversion {
  let checked
  try {
    checked = checkImport(ext, bytes)
  } catch (error) {
    if (error instanceof TooLargeError) return { failed: 'too-large' }
    throw error
  }
  const original = checked && read(checked)
  const score = checked && read(checked)
  if (!original || !score) return { failed: 'unreadable' }

  try {
    prepare(score)
    const text = new TextDecoder().decode(new exporter.AlphaTexExporter().export(score, new Settings()))
    const reader = new importer.AlphaTexImporter()
    reader.initFromString(text, new Settings())
    const lost = compare(original, reader.readScore())
    return lost ? { text, lost } : { failed: 'changed' }
  } catch {
    return { failed: 'changed' }
  }
}
