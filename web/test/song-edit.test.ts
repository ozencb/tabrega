import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import * as edit from '../src/editor/song-edit.ts'
import { openSong, run, type Cell, type EditResult, type SongDoc } from '../src/editor/song-edit.ts'

const cell = (bar: number, beat: number, string = 1, track = 0): Cell => ({ track, staff: 0, bar, voice: 0, beat, string })
const open = (text: string): SongDoc => {
  const doc = openSong(text)
  if (!('score' in doc)) throw new Error(doc.reason)
  return doc
}
const apply = (text: string, action: (doc: SongDoc) => EditResult): string => {
  const doc = open(text)
  const result = run(doc, action(doc))
  if ('problem' in result) throw new Error(result.problem)
  return result.text
}

describe('notes', () => {
  test.each([
    ['replaces a fret', '0.1.4 // hi\n 3.2.8 |', cell(0, 0), 12, '12.1.4 // hi\n 3.2.8 |'],
    ['turns a rest into a note', 'r.4 {d} r.2 |', cell(0, 0, 3), 5, '5.3.4 {d} r.2 |'],
    ['makes a chord', '0.1{h}.4 r.2 |', cell(0, 0, 2), 1, '(0.1{h} 1.2).4 r.2 |'],
    ['adds to a chord', '(0.1 1.2).4 |', cell(0, 0, 3), 2, '(0.1 1.2 2.3).4 |'],
    ['fills an empty bar', '1.1.1 | | 2.1.1 |', cell(1, 0, 2), 7, '1.1.1 | 7.2.4 | 2.1.1 |'],
    ['takes one beat out of a repeated group', '1.1.8*4 r.2 |', cell(0, 1), 9, '1.1.8 9.1.8 1.1.8*2 r.2 |'],
  ])('%s', (_, text, at, fret, expected) => {
    expect(apply(text, doc => edit.setFret(doc, at, fret))).toBe(expected)
  })

  test.each([
    ['(0.1 1.2 2.3).4 |', cell(0, 0, 2), '(0.1 2.3).4 |'],
    ['(0.1 1.2).4 |', cell(0, 0, 1), '(1.2).4 |'],
    ['0.1{h}.4 {d} |', cell(0, 0, 1), 'r.4 {d} |'],
  ])('clears a note in %s', (text, at, expected) => {
    expect(apply(text, doc => edit.clearNote(doc, at))).toBe(expected)
  })
})

describe('rhythm', () => {
  test('a new length does not leak into beats that relied on the old one', () => {
    expect(apply('1.1.8 2.1 3.1 |', doc => edit.setDuration(doc, cell(0, 0), 4))).toBe('1.1.4 2.1.8 3.1 |')
    expect(apply(':8 1.1 2.1 3.1 |', doc => edit.setDuration(doc, cell(0, 1), 16))).toBe(':8 1.1 2.1.16 3.1.8 |')
    expect(apply('1.1.8 |\n\\track "B"\n2.1 |', doc => edit.setDuration(doc, cell(0, 0), 2))).toBe('1.1.2 |\n\\track "B"\n2.1.8 |')
  })

  test('dots and triplets go on and off', () => {
    const dotted = apply('1.1 2.1.4 |', doc => edit.toggleDot(doc, cell(0, 0)))
    expect(dotted).toBe('1.1.4 {d} 2.1.4 |')
    expect(apply(dotted, doc => edit.toggleDot(doc, cell(0, 0)))).toBe('1.1.4 2.1.4 |')
    const both = apply(dotted, doc => edit.toggleTriplet(doc, cell(0, 0)))
    expect(both).toBe('1.1.4 {d tu 3} 2.1.4 |')
    expect(apply(both, doc => edit.toggleDot(doc, cell(0, 0)))).toBe('1.1.4 {tu 3} 2.1.4 |')
  })

  test('a beat can become a rest', () => {
    expect(apply('(1.1 2.2).4 {d} |', doc => edit.setRest(doc, cell(0, 0)))).toBe('r.4 {d} |')
  })

  test.each(['hammer', 'slide', 'vibrato', 'palmMute'] as const)('%s goes on and off', effect => {
    const text = '5.1.4 7.1{b (0 4)}.4 r.2 |'
    const on = apply(text, doc => edit.toggleEffect(doc, cell(0, 0), effect))
    expect(on).not.toBe(text)
    expect(edit.effectsAt(open(on), cell(0, 0))).toEqual([effect])
    expect(apply(on, doc => edit.toggleEffect(doc, cell(0, 0), effect))).toBe(text)
  })

  test('ties need a note before them on the same string', () => {
    const on = apply('5.1.4 5.1.4 r.2 |', doc => edit.toggleEffect(doc, cell(0, 1), 'tie'))
    expect(edit.effectsAt(open(on), cell(0, 1))).toEqual(['tie'])
    const doc = open('5.1.4 7.2.4 r.2 |')
    expect(run(doc, edit.toggleEffect(doc, cell(0, 1, 2), 'tie'))).toHaveProperty('problem')
    expect(apply('5.1.4 -.1.4 r.2 |', d => edit.toggleEffect(d, cell(0, 1), 'tie'))).toBe('5.1.4 5.1.4 r.2 |')
  })
})

describe('beats and bars', () => {
  test('beats are added and deleted', () => {
    expect(apply('1.1.8 2.1 |', doc => edit.insertBeat(doc, cell(0, 0)))).toBe('1.1.8 r.8 2.1 |')
    expect(apply('1.1.8 2.1 3.1 |', doc => edit.deleteBeat(doc, cell(0, 0)))).toBe('2.1.8 3.1 |')
    expect(apply('1.1.4 |', doc => edit.deleteBeat(doc, cell(0, 0)))).toBe('r.4 |')
  })

  const two = '\\ts (3 4)\n\\track "A"\n1.1.2 {d} | 2.1.4 3.1 4.1 |\n\\track "B"\n5.1.2 {d} | 6.1.2 {d}\n'

  test('a bar is added to every track, filled with a rest that fits', () => {
    const text = apply(two, doc => edit.insertBar(doc, 0))
    expect(text).toBe('\\ts (3 4)\n\\track "A"\n1.1.2 {d} | r.2 {d} | 2.1.4 3.1 4.1 |\n\\track "B"\n5.1.2 {d} | r.2 {d} | 6.1.2 {d}\n')
    expect(open(apply(two, doc => edit.insertBar(doc, 1))).score.masterBars).toHaveLength(3)
  })

  test('a bar is deleted from every track, but its time signature stays', () => {
    const text = apply(two, doc => edit.deleteBar(doc, 0))
    const { score } = open(text)
    expect(score.masterBars).toHaveLength(1)
    expect(score.masterBars[0]!.timeSignatureNumerator).toBe(3)
    expect(score.tracks.map(track => track.name)).toEqual(['A', 'B'])
    expect(open(apply(two, doc => edit.deleteBar(doc, 1))).score.masterBars).toHaveLength(1)
    expect(apply('1.1.1 |', doc => edit.deleteBar(doc, 0))).toBe('r.1 |')
  })

  test('a copied bar sounds the same where it is pasted', () => {
    const text = apply(two, doc => edit.pasteBar(doc, 0, edit.copyBar(doc, 1)))
    expect(text).toContain('| 2.1.4 3.1.4 4.1.4 | 2.1.4 3.1 4.1 |')
    expect(text).toContain('5.1.2 {d} | 6.1.2 {d} | 6.1.2 {d}')
  })

  test('bars of the wrong length are found', () => {
    expect(edit.barProblems(open('1.1.1 | 1.1.4 | 1.1.1 1.1.4 | |'), 0)).toEqual([
      { bar: 1, beats: -3 },
      { bar: 2, beats: 1 },
    ])
    expect(edit.barProblems(open('\\ts (6 8)\n\\ac 1.1.8 | 1.1.4 {d} 1.1.4 {d} | 1.1.4 {d} 1.1.4 |'), 0)).toEqual([{ bar: 2, beats: -1 }])
  })

  test('does not count the time a grace note takes from the note before it', () => {
    expect(edit.barProblems(open('1.1.4 1.1.4 3.1.8 {gr} 5.1.2 | 3.1.8 {gr} 5.1.1 |'), 0)).toEqual([])
  })
})

describe('song settings', () => {
  const text = '\\title "Old" // keep\n\\tempo 100\n\\track "G"\n\\instrument 25\n\\tuning (E4 B3 G3 D3 A2 E2)\n1.1.4 r.2 r.4 | 6.6.1 |\n'

  test('title, artist, tempo and time signature', () => {
    let next = apply(text, doc => edit.setInfo(doc, 'title', 'Say "hi"'))
    next = apply(next, doc => edit.setInfo(doc, 'artist', 'Ünal'))
    next = apply(next, doc => edit.setTempo(doc, 90))
    next = apply(next, doc => edit.setTimeSignature(doc, 3, 4))
    const { score } = open(next)
    expect([score.title, score.artist, score.tempo, score.masterBars[1]!.timeSignatureNumerator]).toEqual(['Say "hi"', 'Ünal', 90, 3])
    expect(next).toContain('// keep')
    expect(open(apply('1.1.1 |', doc => edit.setInfo(doc, 'title', 'New'))).score.title).toBe('New')
  })

  test('tracks are renamed, re-tuned, added and removed', () => {
    let next = apply(text, doc => edit.renameTrack(doc, 0, 'Lead'))
    next = apply(next, doc => edit.setTuning(doc, 0, ['D4', 'A3', 'G3', 'D3', 'A2', 'D2']))
    next = apply(next, doc => edit.setInstrument(doc, 0, 30))
    next = apply(next, doc => edit.addTrack(doc, 'bass'))
    next = apply(next, doc => edit.addTrack(doc, 'drums'))
    let { score } = open(next)
    expect(score.tracks.map(track => [track.name, track.playbackInfo.program, track.staves[0]!.bars.length])).toEqual([['Lead', 30, 2], ['Bass', 33, 2], ['Drums', 0, 2]])
    next = apply(next, doc => edit.removeTrack(doc, 1))
    score = open(next).score
    expect(score.tracks.map(track => track.name)).toEqual(['Lead', 'Drums'])
    const doc = open(text)
    expect(run(doc, edit.setTuning(doc, 0, ['G2', 'D2', 'A1', 'E1']))).toMatchObject({ problem: expect.stringContaining('strings') })
    expect(open(apply('1.1.1 |', d => edit.renameTrack(d, 0, 'X'))).score.tracks[0]!.name).toBe('X')
  })

  test('drum sounds are switched on and off', () => {
    const drums = apply('\\track "D"\n\\instrument percussion\nr.4 r.2 r.4 |', doc => edit.toggleDrum(doc, cell(0, 0), 'KickHit'))
    const both = apply(drums, doc => edit.toggleDrum(doc, cell(0, 0), 'HiHatClosed'))
    expect(edit.drumsAt(open(both), cell(0, 0))).toEqual(['KickHit', 'HiHatClosed'])
    expect(edit.drumsAt(open(apply(both, doc => edit.toggleDrum(doc, cell(0, 0), 'KickHit'))), cell(0, 0))).toEqual(['HiHatClosed'])
  })
})

test('text that cannot be mapped is not opened for clicking', () => {
  expect(openSong('0.9.4 |')).toHaveProperty('reason')
  expect(open('\\voice\n1.1.4 2.1.4 r.2 | 3.1.1 |\n\\voice\n5.6.1 | 6.6.1 |').score.masterBars).toHaveLength(2)
})

test('comments after quoted text survive', () => {
  expect(apply('\\title "a" // b "c" d\n1.1.4 |', doc => edit.setInfo(doc, 'title', 'New'))).toBe('\\title "New" // b "c" d\n1.1.4 |')
})

test('an edit that would break the text is refused', () => {
  const doc = open('1.1.4 r.2 r.4 |')
  expect(run(doc, { changes: [{ from: 0, to: 1, insert: 'oops' }], bars: b => b })).toHaveProperty('problem')
  expect(run(doc, { changes: [{ from: 0, to: 1, insert: '5' }], bars: b => b })).toHaveProperty('problem')
})

const root = new URL('../../collections/', import.meta.url)
const files = ['songs', 'exercises'].flatMap(set => readdirSync(new URL(set, root)).filter(f => f.endsWith('.atex')).map(f => `${set}/${f}`))

test.each(files)('random edits never damage %s', file => {
  let seed = [...file].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7) >>> 0
  const random = (n: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n
  let doc = open(readFileSync(new URL(file, root), 'utf8'))
  let applied = 0
  for (let i = 0; i < 60; i++) {
    const track = random(doc.score.tracks.length)
    const staff = doc.score.tracks[track]!.staves[0]!
    const bar = random(staff.bars.length)
    const at: Cell = { track, staff: 0, bar, voice: 0, beat: random(staff.bars[bar]!.voices[0]!.beats.length), string: 1 + random(Math.max(1, staff.tuning.length)) }
    const actions: (() => EditResult)[] = [
      () => (staff.isPercussion ? edit.toggleDrum(doc, at, 'SnareHit') : edit.setFret(doc, at, random(13))),
      () => edit.clearNote(doc, at),
      () => edit.setDuration(doc, at, [1, 2, 4, 8, 16][random(5)]!),
      () => edit.toggleDot(doc, at),
      () => edit.toggleTriplet(doc, at),
      () => edit.setRest(doc, at),
      () => edit.toggleEffect(doc, at, (['hammer', 'slide', 'vibrato', 'palmMute', 'tie'] as const)[random(5)]!),
      () => edit.insertBeat(doc, at),
      () => edit.deleteBeat(doc, at),
      () => edit.insertBar(doc, bar),
      () => edit.deleteBar(doc, bar),
      () => edit.pasteBar(doc, bar, edit.copyBar(doc, bar)),
    ]
    const result = run(doc, actions[random(actions.length)]!())
    if ('problem' in result) continue
    applied++
    doc = result.doc
  }
  // Refusals are fine (a tie without a note before it), but most actions must work.
  expect(applied).toBeGreaterThan(35)
  if (file !== 'songs/ode-to-joy.atex') return
  expect(doc.text).toContain('// ')
})
