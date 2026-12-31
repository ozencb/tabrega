import { importer, Settings, type model } from '@coderline/alphatab'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { compare, convert } from '../src/convert.ts'
import { gp, gpx, mxl } from './archives.ts'
import { fixture, text } from './helpers.ts'

const song = new TextDecoder().decode(fixture('ode-to-joy.atex'))
const xml = fixture('ode-to-joy.musicxml')

function read(tex: string): model.Score {
  const reader = new importer.AlphaTexImporter()
  reader.initFromString(tex, new Settings())
  return reader.readScore()
}

function converted(ext: string, bytes: Uint8Array): { text: string; lost: string[] } {
  const result = convert(ext, bytes)
  if ('failed' in result) throw new Error(result.failed)
  return result
}

test.each([
  ['.gp', gp(song)],
  ['.gpx', gpx(song)],
  ['.gpx', gpx(song, true)],
  ['.mxl', mxl(xml)],
  ['.musicxml', xml],
])('converts %s', (ext, bytes) => {
  const result = converted(ext, bytes)
  expect(result.lost).toEqual([])
  expect(read(result.text)).toMatchObject({ title: 'Ode to Joy', artist: 'Ludwig van Beethoven', copyright: 'Public domain' })
})

const collections = new URL('../../collections/', import.meta.url)
const collectionSongs = readdirSync(collections, { recursive: true, encoding: 'utf8' }).filter(path => path.endsWith('.atex'))

test.each(collectionSongs)('keeps every note of %s', path => {
  const tex = readFileSync(new URL(path, collections), 'utf8')
  const result = converted('.gp', gp(tex))
  expect(result.lost).toEqual([])
  expect(compare(read(tex), read(result.text))).toEqual([])
})

test.each([
  ['drums', '\\track "D" \\instrument percussion \\articulation defaults KickHit.4 SnareHit.4 r.2 |'],
  ['a capo and another tuning', '\\track "G" \\staff{tabs} \\tuning (D4 A3 F3 C3 G2 D2) \\capo 2 0.1.1 |'],
  ['triplets', '\\ts (6 8) 0.1.8{tu 3} 1.1.8{tu 3} 2.1.8{tu 3} 3.1.4 0.1.4 |'],
  ['grace notes', '3.1.8{gr} 5.1.2 r.2 |'],
  ['alternate endings', '\\ro 0.1.1 | \\ae 1 \\rc 2 1.1.1 | \\ae 2 2.1.1 |'],
])('keeps %s', (_what, tex) => {
  expect(converted('.gp', gp(tex)).lost).toEqual([])
})

test('keeps piano staves, voices and a pickup bar', () => {
  const note = (step: string, octave: number, voice: number, staff: number, type = 'quarter', duration = 4) =>
    `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type><staff>${staff}</staff></note>`
  const back = (duration: number) => `<backup><duration>${duration}</duration></backup>`
  const piano = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">
    <measure number="0" implicit="yes"><attributes><divisions>4</divisions><key><fifths>2</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
    ${note('C', 5, 1, 1)}${back(4)}${note('C', 3, 5, 2)}</measure>
    <measure number="1">${['C', 'D', 'E', 'F'].map(step => note(step, 5, 1, 1)).join('')}${back(16)}${note('A', 4, 2, 1, 'whole', 16)}${back(16)}${note('C', 2, 5, 2, 'whole', 16)}</measure></part></score-partwise>`
  const result = converted('.musicxml', text(piano))
  expect(result.lost).toEqual([])
  expect(read(result.text).tracks[0]!.staves).toHaveLength(2)
})

test('keeps every General MIDI drum of a MusicXML part', () => {
  const drums = Array.from({ length: 81 - 35 + 1 }, (_, i) => 35 + i)
  const each = (write: (drum: number) => string) => drums.map(write).join('')
  const part = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Drums</part-name>
    ${each(drum => `<score-instrument id="I${drum}"><instrument-name>Drum ${drum}</instrument-name></score-instrument>`)}
    ${each(drum => `<midi-instrument id="I${drum}"><midi-channel>10</midi-channel><midi-unpitched>${drum + 1}</midi-unpitched></midi-instrument>`)}
    </score-part></part-list><part id="P1">${each(drum => `<measure number="${drum}">
    <attributes><divisions>1</divisions><time><beats>1</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef></attributes>
    <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>1</duration><instrument id="I${drum}"/><voice>1</voice><type>quarter</type></note></measure>`)}</part></score-partwise>`
  const result = converted('.musicxml', text(part))
  expect(result.lost).toEqual([])
  const bars = read(result.text).tracks[0]!.staves[0]!.bars
  expect(bars.map(bar => bar.voices[0]!.beats[0]!.notes[0]!.realValue)).toEqual(drums)
})

describe('MusicXML timing', () => {
  const note = (duration: number, type: string, voice = 1, extra = '') =>
    `<note><pitch><step>C</step><octave>5</octave></pitch><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type>${extra}</note>`
  const tuplet = (actual: number, normal: number) => `<time-modification><actual-notes>${actual}</actual-notes><normal-notes>${normal}</normal-notes></time-modification>`
  const forward = (duration: number) => `<forward><duration>${duration}</duration></forward>`
  /** One 4/4 bar with 84 divisions to a quarter, which 3, 4 and 7 divide. */
  const bar = (content: string) =>
    text(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1">
      <measure number="1"><attributes><divisions>84</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${content}</measure></part></score-partwise>`)
  const quarters = (count: number) => note(84, 'quarter').repeat(count)
  const back = '<backup><duration>336</duration></backup>'
  const starts = (tex: string) =>
    read(tex).tracks[0]!.staves[0]!.bars[0]!.voices.map(voice => voice.beats.filter(beat => beat.notes.length).map(beat => Math.round(beat.playbackStart)))

  test.each([
    ['a quarter', 84, note(252, 'half', 2, '<dot/>'), 960],
    ['a dotted quarter', 126, note(42, 'eighth', 2), 1440],
    ['a triplet eighth', 28, note(28, 'eighth', 2, tuplet(3, 2)), 320],
    ['a quarter and a triplet eighth', 112, note(28, 'eighth', 2, tuplet(3, 2)), 1280],
  ])('a second voice can enter after %s', (_what, gap, entry, start) => {
    const result = converted('.musicxml', bar(quarters(4) + back + forward(gap) + entry))
    expect(result.lost).toEqual([])
    expect(starts(result.text)).toEqual([[0, 960, 1920, 2880], [start]])
  })

  test('a voice can skip ahead', () => {
    expect(starts(converted('.musicxml', bar(quarters(1) + forward(84) + quarters(2))).text)[0]).toEqual([0, 1920, 2880])
  })

  test.each([1, 4])('keeps bars with %d septuplets', count => {
    const septuplet = note(12, '16th', 1, tuplet(7, 4)).repeat(7)
    expect(converted('.musicxml', bar(septuplet.repeat(count) + quarters(4 - count))).lost).toEqual([])
  })
})

test('keeps quotes, backslashes and other alphabets in titles', () => {
  expect(read(converted('.gp', gp('\\title "A \\"b\\" C:\\\\x Şarkı 歌"\n0.1.4 |')).text).title).toBe('A "b" C:\\x Şarkı 歌')
})

test.each([
  ['fret', '0.1.4 |', '1.1.4 |'],
  ['string', '0.1.4 |', '5.2.4 |'],
  ['length', '0.1.4 |', '0.1.8 |'],
  ['start', '0.1.4 r.4 0.1.4 |', '0.1.4 0.1.4 r.4 |'],
  ['small shift', 'r.64 0.1.4 |', 'r.128 0.1.4 |'],
  ['number of bars', '0.1.1 |', '0.1.1 | r.1 |'],
  ['tempo', '\\tempo 90 0.1.1 |', '\\tempo 91 0.1.1 |'],
  ['time signature', '\\ts (4 4) 0.1.2 |', '\\ts (2 4) 0.1.2 |'],
  ['repeat', '\\ro 0.1.1 | \\rc 2 0.1.1 |', '0.1.1 | 0.1.1 |'],
])('a different %s is a change', (_what, a, b) => {
  expect(compare(read(a), read(b))).toBeNull()
})

test('names the playing marks that are missing', () => {
  expect(compare(read('3.1{pm}.4 3.1{v}.4 |'), read('3.1.4 3.1.4 |'))).toEqual(['palm mutes', 'vibrato'])
})

test('reports text lost from a rest', () => {
  expect(compare(read('r.4{txt "Solo"} 0.1.4 |'), read('r.4 0.1.4 |'))).toEqual(['text'])
})

test('says why a file fails', () => {
  expect(convert('.gp', text('x'))).toEqual({ failed: 'unreadable' })
  expect(convert('.musicxml', text('<html></html>'))).toEqual({ failed: 'unreadable' })
})

// These need files saved by a Guitar Pro compatible app: alphaTab cannot write the old formats.
for (const ext of ['.gp3', '.gp4', '.gp5']) {
  const file = new URL(`../../fixtures/ode-to-joy${ext}`, import.meta.url)
  test.skipIf(!existsSync(file))(`converts ${ext} from an app`, () => {
    const result = converted(ext, new Uint8Array(readFileSync(file)))
    expect(result.lost).toEqual([])
    expect(read(result.text)).toMatchObject({ title: 'Ode to Joy', artist: 'Ludwig van Beethoven' })
  })
}
