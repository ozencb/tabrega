import type { model } from '@coderline/alphatab'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { barProblems, openSong, run, setFret } from '../src/editor/song-edit.ts'
import { readTab } from '../src/paste/read-tab.ts'
import { tabToTex, type TabDetails } from '../src/paste/tab-to-tex.ts'
import { parseTex } from '../src/player/parse-song.ts'

const convert = (text: string, details: Partial<TabDetails> = {}) => {
  const tab = readTab(text)!
  return tabToTex(tab, { title: 'Test', artist: '', tempo: 120, signature: { beats: 4, unit: 4 }, tuning: tab.tuning, ...details })
}
const guitar = (...lines: string[]) => {
  const empty = lines[0]!.replace(/[^|]/g, '-')
  return Array.from({ length: 6 }, (_, index) => `${'eBGDAE'[index]}|${lines[index] ?? empty}|`).join('\n')
}
function beatsOf(tex: string): model.Beat[] {
  const parsed = parseTex(tex)
  if ('errors' in parsed) throw new Error(`${JSON.stringify(parsed.errors)}\n${tex}`)
  return parsed.score.tracks[0]!.staves[0]!.bars.flatMap(bar => bar.voices[0]!.beats)
}
const first = (line: string) => beatsOf(convert(guitar(line))).find(beat => !beat.isRest)!

test('writes a tab', () => {
  expect(convert(guitar('-0---2-------5---', '-1---------------'), { title: 'Riff', artist: 'Me', tempo: 90 })).toBe(`// Rhythm guessed from spacing. Check it by ear.
\\title "Riff"
\\artist "Me"
\\tempo 90
\\track "Guitar"
\\tuning (E4 B3 G3 D3 A2 E2)
\\ts (4 4)

(0.1 1.2).4 2.1.2 5.1.4 |
`)
})

test('writes rests, dots, triplets and other signatures', () => {
  const barOf = (text: string, details?: Partial<TabDetails>) => convert(text, details).split('\n\n')[1]!.trim()
  expect(barOf(guitar('----0---2---3---'))).toBe('r.4 0.1.4 2.1.4 3.1.4 |')
  expect(barOf(guitar('-0-----2-3---5---'))).toBe('0.1.4{d} 2.1.8 3.1.4 5.1.4 |')
  expect(barOf(guitar('-0--0--0--0--0--0--0--0--0--0--0--0--')).split(' ').slice(0, 2)).toEqual(['0.1.8{tu', '3}'])
  const six = convert(guitar('-0-0-0-0-0-0-'), { signature: { beats: 6, unit: 8 } })
  expect(six).toContain('\\ts (6 8)')
  expect(beatsOf(six).map(beat => beat.playbackDuration)).toEqual(Array(6).fill(480))
})

test('writes each mark so that alphaTab reads it', () => {
  expect(first('-5h7-').notes[0]!.isHammerPullOrigin).toBe(true)
  expect(first('-7p5-').notes[0]!.isHammerPullOrigin).toBe(true)
  expect(first('-5/7-').notes[0]!.slideOutType).toBe(2)
  expect([first('-/7--').notes[0]!.slideInType, first('-\\7--').notes[0]!.slideInType]).toEqual([1, 2])
  const [down, up] = [first('-7\\--').notes[0]!.slideOutType, first('-7/--').notes[0]!.slideOutType]
  expect([up, down]).toEqual([3, 4])
  expect(first('-7~~-').notes[0]!.vibrato).toBe(1)
  expect(first('-(7)-').notes[0]!.isGhost).toBe(true)
  expect(first('-x---').notes[0]!.isDead).toBe(true)
  expect(first('-t12-').tap).toBe(true)
  expect(first('-7b9-').notes[0]!.bendPoints!.map(point => point.value)).toEqual([0, 4])
  expect(first('-7b8r7-').notes[0]!.bendPoints!.map(point => point.value)).toEqual([0, 2, 2, 0])
  const both = first('-(5h7)~-')
  expect([both.notes[0]!.isGhost, both.notes[0]!.isHammerPullOrigin]).toEqual([true, true])
})

test('ties a length that has no sign of its own', () => {
  const tex = convert(guitar('0h---2----------', '1---------------'))
  const beats = beatsOf(tex)
  expect(beats.map(beat => beat.playbackDuration)).toEqual([960, 240, 1920, 720])
  expect(beats[1]!.notes.map(note => note.isTieDestination)).toEqual([true, true])
  expect(beats[0]!.notes.some(note => note.isHammerPullOrigin)).toBe(false)
  expect(beats[1]!.notes.map(note => note.isHammerPullOrigin).filter(Boolean)).toHaveLength(1)
})

test('keeps quotes and backslashes in names', () => {
  const parsed = parseTex(convert(guitar('-0-'), { title: 'A "q" \\ ü', artist: 'B\\n "x"' }))
  expect('score' in parsed && [parsed.score.title, parsed.score.artist]).toEqual(['A "q" \\ ü', 'B\\n "x"'])
})

test('uses the tuning it is given', () => {
  expect(convert(guitar('-0-'), { tuning: ['D4', 'A3', 'F#3', 'D3', 'A2', 'D2'] })).toContain('\\tuning (D4 A3 F#3 D3 A2 D2)')
})

test('the editor can open and change it', () => {
  const tex = convert(
    [
      guitar('-0-----2-3---5---|0h---2-------x--', '-1---------------|1---------------', '-----------------|---------7b9r7--'),
      guitar('-0--0--0--0--0--0--0--0--0--0--0--0--|-0--2--3--0--2--3--', '-/7~---------------------------------|-t12----(5)---7\\---'),
    ].join('\n\n'),
  )
  const doc = openSong(tex)
  if ('reason' in doc) throw new Error(`${doc.reason}\n${tex}`)
  expect(barProblems(doc, 0)).toEqual([])
  for (let bar = 0; bar < 4; bar++) {
    const result = run(doc, setFret(doc, { track: 0, staff: 0, bar, voice: 0, beat: 0, string: 6 }, 3))
    expect(result, `bar ${bar + 1}`).toHaveProperty('text')
  }
})

test('reads Ode to Joy written as a text tab', () => {
  const tex = convert(`
e|-0---0---1---3---|-3---1---0-------|-------------0---|-0---------------|
B|-----------------|-------------3---|-1---1---3-------|-------3-3-------|
G|-----------------|-----------------|-----------------|-----------------|
D|-----------------|-----------------|-----------------|-----------------|
A|-----------------|-----------------|-----------------|-----------------|
E|-----------------|-----------------|-----------------|-----------------|`)
  const melody = (text: string) => beatsOf(text).slice(0, 15).map(beat => [beat.notes[0]!.string, beat.notes[0]!.fret, beat.playbackDuration])
  expect(melody(tex)).toEqual(melody(readFileSync(new URL('../../fixtures/ode-to-joy.atex', import.meta.url), 'utf8')))
})
