import { exporter, importer, Settings, type model } from '@coderline/alphatab'
import { checkImport, MAX_UNPACKED_BYTES, TooLargeError } from './unpack.ts'

export type Conversion = { text: string; lost: string[] } | { failed: 'unreadable' | 'too-large' | 'changed' }

type Points = model.BendPoint[] | null

const points = (list: Points) => list?.map(point => [point.offset, point.value])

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
]

const BEAT_MARKS: [label: string, value: (beat: model.Beat) => unknown][] = [
  ['tremolo picking', beat => beat.isTremolo && beat.tremoloSpeed],
  ['whammy bar', beat => [beat.whammyBarType, points(beat.whammyBarPoints)]],
  ['strums', beat => [beat.brushType, beat.pickStroke]],
  ['chord names', beat => beat.chord?.name],
  ['lyrics', beat => beat.lyrics],
  ['text', beat => beat.text],
]

const sortedNotes = (beat: model.Beat) => [...beat.notes].sort((a, b) => a.realValue - b.realValue || a.string - b.string)

const staves = (score: model.Score) => score.tracks.map(track => track.staves)

const voices = (staff: model.Staff) => staff.bars.map(bar => bar.voices.filter(voice => !voice.isEmpty))

function structure(score: model.Score): unknown {
  return [
    score.masterBars.map(bar => [
      bar.timeSignatureNumerator, bar.timeSignatureDenominator, bar.isRepeatStart, bar.repeatCount, bar.alternateEndings, bar.isAnacrusis,
      bar.tempoAutomations.map(tempo => [tempo.value, tempo.ratioPosition]),
    ]),
    staves(score).map(track =>
      track.map(staff => [
        staff.capo,
        staff.isPercussion,
        staff.showTablature && staff.tuning,
        voices(staff).map(bar =>
          bar.map(voice =>
            voice.beats.map(beat => [
              beat.isRest, beat.playbackStart, beat.playbackDuration, beat.graceType,
              sortedNotes(beat).map(note => [note.realValue, note.isTieDestination, staff.showTablature && note.string]),
            ]),
          ),
        ),
      ]),
    ),
  ]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Null when notes, rhythm or structure differ, otherwise the names of lost playing marks. */
export function compare(before: model.Score, after: model.Score): string[] | null {
  if (!same(structure(before), structure(after))) return null
  const [a, b] = [before, after].map(score => staves(score).flat().flatMap(staff => voices(staff).flat().flatMap(voice => voice.beats)))
  const [aNotes, bNotes] = [a!.flatMap(sortedNotes), b!.flatMap(sortedNotes)]
  return [
    ...NOTE_MARKS.filter(([, value]) => !same(aNotes.map(value), bNotes.map(value))),
    ...BEAT_MARKS.filter(([, value]) => !same(a!.map(value), b!.map(value))),
  ].map(([label]) => label)
}

function read(bytes: Uint8Array): model.Score | null {
  const settings = new Settings()
  settings.importer.maxDecodingBufferSize = MAX_UNPACKED_BYTES
  try {
    const score = importer.ScoreLoader.loadScoreFromBytes(bytes, settings)
    return score.masterBars.length && score.tracks.length ? score : null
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

  // alphaTab's MusicXML reader returns non-breaking spaces.
  for (const field of ['title', 'artist', 'album', 'copyright'] as const) score[field] = score[field].replaceAll('\u00A0', ' ')
  try {
    useStandardDrums(score)
    const text = new TextDecoder().decode(new exporter.AlphaTexExporter().export(score, new Settings()))
    const reader = new importer.AlphaTexImporter()
    reader.initFromString(text, new Settings())
    const lost = compare(original, reader.readScore())
    return lost ? { text, lost } : { failed: 'changed' }
  } catch {
    return { failed: 'changed' }
  }
}
