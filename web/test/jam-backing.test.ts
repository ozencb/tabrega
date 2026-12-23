import type { model } from '@coderline/alphatab'
import { expect, test } from 'vitest'
import { STYLES, writeBacking } from '../src/jam/backing.ts'
import { checkJam, resolveBars, type Jam } from '../src/jam/chart.ts'
import { bassTo, GUITAR, place, voiceNear, type Style } from '../src/jam/parts.ts'
import { chordNotes, keyName, parseChord } from '../src/jam/theory.ts'
import { BUILT_IN } from '../src/jam/tracks.ts'
import { parseTex } from '../src/player/parse-song.ts'

const QUALITIES = ['', 'm', '5', '6', 'm6', '7', 'maj7', 'm7', 'm7b5', 'dim7', 'sus4', '9', 'm9']
const styles = Object.values(STYLES) as Style[]
const jamOf = (style: Style, bars: string[][], key = 9): Jam => ({ title: 'Test', key, scale: 'minor', style: style.id, tempo: 100, bars })
const chord = (text: string) => parseChord(text)!

function play(jam: Jam) {
  const backing = writeBacking(jam)
  const parsed = parseTex(backing.text)
  if ('errors' in parsed) throw new Error(JSON.stringify(parsed.errors.slice(0, 3)))
  return { ...backing, score: parsed.score }
}
const beatsOf = (track: model.Track, bar: number) => track.staves[0]!.bars[bar]!.voices[0]!.beats
const starts = (track: model.Track, bar: number) => {
  let tick = 0
  return beatsOf(track, bar).map(beat => {
    const at = { tick, beat }
    tick += beat.playbackDuration
    return at
  })
}

/** Checks what must hold for any chart: full bars, playable notes, chord names, and roots in the bass. */
function expectSound(jam: Jam) {
  const { score, kinds } = play(jam)
  const chords = resolveBars(jam)
  expect(score.masterBars.length).toBe(jam.bars.length)
  expect(score.tracks.length).toBe(kinds.length)
  const wrong: string[] = []
  score.tracks.forEach((track, index) => {
    chords.forEach((inBar, bar) => {
      const where = `${jam.style} key ${jam.key}, ${track.name}, bar ${bar + 1}`
      const beats = starts(track, bar)
      const length = beats.reduce((sum, { beat }) => sum + beat.playbackDuration, 0)
      if (Math.abs(length - 3840) > 1) wrong.push(`${where} lasts ${length}`)
      if (kinds[index] === 'drums') return
      for (const { beat } of beats) {
        if (beat.notes.some(note => note.fret < 0 || note.fret > 15)) wrong.push(`${where} has a note off the neck`)
        if (new Set(beat.notes.map(note => note.string)).size !== beat.notes.length) wrong.push(`${where} has two notes on a string`)
      }
      if (kinds[index] !== 'bass') return
      inBar.forEach((chord, half) => {
        const first = beats.find(({ tick }) => Math.abs(tick - half * 1920) < 2)?.beat.notes[0]
        if (first === undefined || first.realValue % 12 !== chord.root) wrong.push(`${where} does not start ${chord.name} on its root`)
      })
    })
  })
  const named = score.tracks[kinds.indexOf('chords')]!
  chords.forEach((inBar, bar) => {
    const names = beatsOf(named, bar).flatMap(beat => beat.chord?.name ?? [])
    if (names.join() !== inBar.map(({ name }) => name).join()) wrong.push(`bar ${bar + 1} is named ${names.join()}`)
  })
  expect(wrong).toEqual([])
}

test.each(styles)('$name plays every chord type in every key', style => {
  for (let key = 0; key < 12; key++) {
    const names = QUALITIES.map(quality => keyName(key, 'minor') + quality)
    expectSound(jamOf(style, [...names.map(name => [name]), ...names.map((name, index) => [name, names[(index + 5) % names.length]!])], key))
  }
})

test.each(styles)('$name plays 1, 2 and 64 bars', style => {
  for (const length of [1, 2, 64]) expectSound(jamOf(style, Array.from({ length }, (_, bar) => [['A7'], ['Dm7', 'G7'], []][bar % 3]!)))
})

test.each(styles)('$name is always written the same way', style => {
  const jam = jamOf(style, [['A7'], ['D7', 'E7'], []])
  expect(writeBacking(jam)).toEqual(writeBacking(jam))
})

test('titles cannot break the file', () => {
  for (const title of ['a" \\tempo 300 // {', 'back\\slash', '<b>Blues</b>']) {
    const { score } = play({ ...BUILT_IN[0]!.jam, title })
    expect([score.title, score.artist, score.tempo]).toEqual([title, 'Jams', 80])
  }
})

test('control characters in a title are left out', () => {
  expect(play({ ...BUILT_IN[0]!.jam, title: 'a\b\f\t\u0001\u007fb' }).score.title.replace(/\s+/g, ' ')).toBe('a b')
})

test('built-in tracks are sound', () => {
  for (const { jam } of BUILT_IN) {
    expect(checkJam(jam)).toEqual(jam)
    expectSound(jam)
  }
  expect(new Set(BUILT_IN.map(({ slug }) => slug)).size).toBe(BUILT_IN.length)
})

test('chords move by small steps', () => {
  const first = voiceNear(chord('A7'), [], [55, 72])
  const second = voiceNear(chord('D7'), first, [55, 72])
  expect(second).toHaveLength(first.length)
  second.forEach((note, index) => {
    expect(chordNotes(chord('D7'))).toContain(note % 12)
    expect(Math.abs(note - first[index]!)).toBeLessThanOrEqual(3)
  })
})

test('a voicing never doubles a note at the same pitch', () => {
  for (let low = 50; low < 62; low++) expect(new Set(voiceNear(chord('E5'), [], [low, low + 18])).size).toBe(3)
})

test('the bass leads into the next chord', () => {
  expect([1, 11]).toContain((((bassTo(chord('A7'), chord('D7')) - 2) % 12) + 12) % 12)
  expect(chordNotes(chord('A7'))).toContain(bassTo(chord('A7'), chord('A7')) % 12)
})

test('places notes on strings within reach', () => {
  expect(place([55, 61, 64], GUITAR)).toBe('(5.2 6.3 5.4)')
  expect(place([40], GUITAR)).toBe('0.6')
})

const lowest = (track: model.Track) => Math.min(...track.staves[0]!.bars.flatMap(bar => bar.voices[0]!.beats.flatMap(beat => beat.notes.map(note => note.realValue))))
const builtIn = (slug: string) => play(BUILT_IN.find(track => track.slug === slug)!.jam)

test('metal in D uses the low D', () => {
  for (const [slug, guitar, bass] of [['drop-d-metal', 38, 26], ['phrygian-metal-in-e', 40, 28]] as const) {
    const { score } = builtIn(slug)
    expect([slug, lowest(score.tracks[2]!), lowest(score.tracks[1]!)]).toEqual([slug, guitar, bass])
  }
})

test('the walking bass moves every beat', () => {
  const jam = jamOf(STYLES.swing!, [['Dm7', 'G7'], ['C'], ['E5'], [], ['Am7', 'Am7'], ['Bdim7', 'E9'], ['Dsus4'], []])
  const track = play(jam).score.tracks[1]!
  resolveBars(jam).forEach((chords, bar) => {
    const notes = beatsOf(track, bar).map(beat => beat.notes[0]!.realValue)
    expect(notes).toHaveLength(4)
    expect(notes[0]! % 12).toBe(chords[0]!.root)
    if (chords[1]) expect(notes[2]! % 12).toBe(chords[1].root)
    for (let beat = 1; beat < 4; beat++) expect([bar, notes[beat]]).not.toEqual([bar, notes[beat - 1]])
  })
})

test('every style has two built-in tracks', () => {
  expect(styles.map(style => [style.id, BUILT_IN.filter(({ jam }) => jam.style === style.id).length])).toEqual([['shuffle', 2], ['rock', 2], ['metal', 2], ['swing', 2]])
})
