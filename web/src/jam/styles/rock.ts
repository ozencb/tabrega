import { BASS, BASS_SETUP, bassRoot, bassTo, DRUM_SETUP, eachNote, following, GUITAR, GUITAR_TUNING, isLast, nameOf, place, voiceAll, type Style } from '../parts.ts'
import type { Chord } from '../theory.ts'

function drums(bars: Chord[][], bar: number): string {
  const first = bar === 0 ? 'CrashHighHit' : 'HiHatClosed'
  const pickup = bar % 2 ? '(KickHit HiHatClosed).8{dy mf}' : 'HiHatClosed.8{dy p}'
  const start = `(KickHit ${first}).8{dy f} HiHatClosed.8{dy p} (SnareHit HiHatClosed).8{dy f} ${pickup}`
  if (isLast(bars, bar)) {
    return `${start} ${Array(4).fill('SnareHit.16{dy mf}').join(' ')} HighTomHit.16{dy f} HighTomHit.16{dy f} LowTomHit.16{dy f} LowTomHit.16{dy f}`
  }
  return `${start} (KickHit HiHatClosed).8{dy mf} (KickHit HiHatClosed).8{dy f} (SnareHit HiHatClosed).8{dy f} HiHatClosed.8{dy p}`
}

function bass(bars: Chord[][], bar: number): string {
  const chords = bars[bar]!
  const next = following(bars, bar)
  const last = chords.at(-1)!
  const roots = Array.from({ length: 8 }, (_, eighth) => bassRoot(eighth < 4 ? chords[0]! : last))
  if (next.root !== last.root) roots[7] = bassTo(last, next)
  return roots.map((note, eighth) => `${place([note], BASS)}.8{dy ${eighth % 2 ? 'mf' : 'f'}}`).join(' ')
}

function guitar(chords: Chord[], voicings: number[][], bar: number): string {
  return [0, 1]
    .map(half => {
      const chord = chords[half]
      const notes = place(voicings[half] ?? voicings[0]!, GUITAR)
      const name = chord ? ` ${nameOf(chord)}` : ''
      const muted = eachNote(notes, 'pm')
      if (bar % 2) return `${notes}.8{dy f${name}} ${muted}.8{dy mf} ${muted}.8{dy mf} ${muted}.8{dy mf}`
      return `${notes}.4{dy f${name}} ${notes}.8{dy mf} ${notes}.8{dy mf}`
    })
    .join(' ')
}

/** Long chords under the busier guitar. */
const acoustic = (voicings: number[][]) =>
  [0, 1].map(half => place(voicings[half] ?? voicings[0]!, GUITAR)).map(notes => `${notes}.4{dy mf} ${notes}.8{dy p} ${notes}.8{dy mf}`).join(' ')

export const rock: Style = {
  id: 'rock',
  name: 'Rock',
  tempo: 110,
  parts(bars) {
    const low = voiceAll(bars, [50, 68])
    const high = voiceAll(bars, [57, 75])
    return [
      { kind: 'drums', name: 'Drums', setup: `{volume 14}\n${DRUM_SETUP}`, bars: bars.map((_, bar) => drums(bars, bar)) },
      { kind: 'bass', name: 'Bass', setup: `{volume 14}\n\\instrument 34\n${BASS_SETUP}`, bars: bars.map((_, bar) => bass(bars, bar)) },
      { kind: 'chords', name: 'Guitar', setup: `{volume 14 balance 4}\n\\instrument 29\n${GUITAR_TUNING}`, bars: bars.map((chords, bar) => guitar(chords, low[bar]!, bar)) },
      { kind: 'chords', name: 'Acoustic guitar', setup: `{volume 15 balance 12}\n\\instrument 25\n${GUITAR_TUNING}`, bars: high.map(acoustic) },
    ]
  },
}
