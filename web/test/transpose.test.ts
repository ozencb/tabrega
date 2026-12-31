import type { model } from '@coderline/alphatab'
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { openSong } from '../src/editor/song-edit.ts'
import { transpose, type TransposeOptions } from '../src/editor/transpose.ts'

const head = '\\title "T"\n\\tempo 120\n'

function open(text: string) {
  const doc = openSong(text)
  if ('reason' in doc) throw new Error(doc.reason)
  return doc
}

function done(text: string, options: Partial<TransposeOptions>) {
  const result = transpose(open(text), { shift: 0, title: 'T', tracks: {}, ...options })
  if ('problem' in result) throw new Error(result.problem)
  return result
}

const music = (text: string, options: Partial<TransposeOptions>) => done(head + text, options).text.slice(head.length)
const problem = (text: string, options: Partial<TransposeOptions>) => {
  const result = transpose(open(head + text), { shift: 0, title: 'T', tracks: {}, ...options })
  return 'problem' in result ? result.problem : null
}
const beats = (score: model.Score) => score.tracks.flatMap(t => t.staves.flatMap(s => s.bars.flatMap(b => b.voices.flatMap(v => v.beats))))
const pitches = (text: string) => beats(open(text).score).map(beat => beat.notes.map(note => note.realValue).sort((a, b) => a - b))

describe('changing the key', () => {
  test('moves frets on the same strings, and keeps comments, layout and marks', () => {
    expect(music('// intro\n3.5{h}.8 5.5.8  (5.4 5.3).4 {txt "hi"} r.2 | // end\n', { shift: 2 })).toBe('// intro\n5.5{h}.8 7.5.8  (7.4 7.3).4 {txt "hi"} r.2 | // end\n')
  })

  test('uses another string when there is no fret left', () => {
    expect(music('0.1.4 1.1.4 3.1.4 0.1.4 |', { shift: -1 })).toBe('4.2.4 0.1.4 2.1.4 4.2.4 |')
  })

  test('says when a note is too low, too high, or a chord does not fit', () => {
    expect(problem('0.6.1 |', { shift: -1 })).toMatch(/bar 1.*too low/i)
    expect(problem('24.1.1 |', { shift: 3 })).toMatch(/bar 1.*too high/i)
    expect(problem('r.1 | (0.1 0.2 0.3 0.4 0.5 1.6).1 |', { shift: -1 })).toMatch(/bar 2.*chord/i)
  })

  test('moves linked notes to a new string together', () => {
    const before = `${head}0.1.4 -.1.4 2.1{h}.4 0.1.4 | 0.1{sl}.4 r.4 3.1.2 |`
    const after = done(before, { shift: -1 }).text
    expect(pitches(after)).toEqual(pitches(before).map(beat => beat.map(pitch => pitch - 1)))
    const links = (text: string) => beats(open(text).score).flatMap(beat => beat.notes.map(note => [note.isTieDestination && !!note.tieOrigin, !!note.hammerPullDestination, !!note.slideTarget]))
    expect(links(after)).toEqual(links(before))
  })

  test('key signatures and chord names follow, and old chord shapes go', () => {
    const result = done(`${head}\\chord ("Am/G" 0 1 2 2 0 3)\n\\ks aminor\n0.5.1 {ch "Am/G"} | \\ks g 0.5.1 |`, { shift: 2 })
    expect(result.text).toBe(`${head}\\ks bminor\n2.5.1 {ch "Bm/A"} | \\ks a 2.5.1 |`)
    expect(result.changed).toEqual(['chord diagrams were removed'])
  })

  test('keys with sharps in their name can be read back', () => {
    const { score } = open(done(`${head}\\ks eminor\n0.5.1 |`, { shift: 2 }).text)
    expect(score.masterBars[0]!.keySignature).toBe(3)
  })

  test('trills, barres and fingers follow, and forced accidentals go', () => {
    expect(music('5.3{tr 7 16 acc #}.4 (5.1{lf 2} 5.2{lf 2}).4 {barre 5} 0.1{lf 2 v}.2 |', { shift: 2 })).toBe('7.3{tr 9 16}.4 (7.1{lf 2} 7.2{lf 2}).4 {barre 7} 2.1{v}.2 |')
  })

  test('natural harmonics become fretted notes of the same pitch', () => {
    const result = done(`${head}12.6{nh}.1 |`, { shift: 2 })
    expect(pitches(result.text)).toEqual([[54]])
    expect(result.text).not.toContain('nh')
    expect(result.changed).toEqual(['natural harmonics became fretted notes'])
  })

  test('repeated beats and dead notes', () => {
    expect(music('3.5.8*4 x.4.8*4 |', { shift: 2 })).toBe('5.5.8*4 x.4.8*4 |')
  })

  test('drums stay, and notes written by name move', () => {
    const text = '\\track "Piano"\n\\staff {score}\n\\tuning piano\n\\instrument piano\n(c4 e4).2 b4.2 |\n\\track "Drums"\n\\instrument percussion\n\\articulation defaults\nKickHit.1 |'
    expect(music(text, { shift: 1 })).toBe(text.replace('(c4 e4).2 b4.2', '(db4 f4).2 c5.2'))
  })
})

describe('changing the tuning', () => {
  test('keeps the pitch in drop D', () => {
    const result = done(`${head}\\tuning (E4 B3 G3 D3 A2 E2)\n3.6.2 0.5.2 |`, { tracks: { 0: { tuning: ['E4', 'B3', 'G3', 'D3', 'A2', 'D2'] } } })
    expect(result.text).toBe(`${head}\\tuning (E4 B3 G3 D3 A2 D2)\n5.6.2 0.5.2 |`)
  })

  test('the same shift in key and tuning keeps every fret and natural harmonic', () => {
    const tuning = ['D4', 'A3', 'F3', 'C3', 'G2', 'D2']
    const result = done(`${head}\\track "Guitar"\n0.6.2 12.5{nh}.2 |`, { shift: -2, tracks: { 0: { tuning } } })
    expect(result.text).toBe(`${head}\\track "Guitar"\n\\tuning (${tuning.join(' ')})\n0.6.2 12.5{nh}.2 |`)
    expect(result.changed).toEqual([])
  })

  test('a capo is set, changed and removed', () => {
    expect(done(`${head}3.5.1 |`, { tracks: { 0: { capo: 3 } } }).text).toBe('\\title "T"\n\\capo 3\n\\tempo 120\n0.5.1 |')
    expect(music('\\capo 3\n0.5.1 |', { tracks: { 0: { capo: 0 } } })).toBe('\\capo 0\n3.5.1 |')
  })
})

test('two voices do not need the same string at once', () => {
  const text = done(`${head}\\voice\n0.1.1 |\n\\voice\n0.2.1 |`, { shift: -1 }).text
  const strings = open(text).score.tracks[0]!.staves[0]!.bars[0]!.voices.map(voice => voice.beats[0]!.notes[0]!.string)
  expect(new Set(strings).size).toBe(2)
})

test('the title is changed', () => {
  expect(done(`${head}0.5.1 |`, { shift: 1, title: 'T (up 1)' }).text).toContain('\\title "T (up 1)"')
})

describe.each(['songs/capricho-arabe', 'songs/in-the-hall-of-the-mountain-king', 'exercises/technical-death-metal-etude'])('%s', name => {
  const text = readFileSync(new URL(`../../collections/${name}.atex`, import.meta.url), 'utf8')
  test.each([1, 2, 3, 5])('up %i, in good time', shift => {
    const start = performance.now()
    const result = transpose(open(text), { shift, title: 'T', tracks: {} })
    expect(performance.now() - start).toBeLessThan(5000)
    if ('problem' in result) expect(result.problem).toMatch(/too high|chord/)
  })
})
