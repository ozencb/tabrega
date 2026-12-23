import { BASS, BASS_SETUP, DRUM_SETUP, eachNote, GUITAR, GUITAR_TUNING, isLast, nameOf, place, type Style } from '../parts.ts'
import type { Chord } from '../theory.ts'

const D = 2
const E = 4

/** What a guitar or bass plays: its strings, and the note its low string rings when it can carry the riff. */
interface Tuned {
  strings: number[]
  open: number | null
}

const tuned = (strings: number[], key: number): Tuned => {
  const low = strings.at(-1)!
  if (key === D) return { strings: [...strings.slice(0, -1), low - 2], open: low - 2 }
  return { strings, open: key === E ? low : null }
}

const rootOn = (chord: Chord, strings: number[]): number => {
  const low = strings.at(-1)!
  return low + ((((chord.root - low) % 12) + 12) % 12)
}

function drums(bars: Chord[][], bar: number): string {
  const top = bar % 4 === 0 ? 'CrashHighHit' : 'HiHatOpen'
  const kicks = 'KickHit.16 KickHit.16'
  const start = `(KickHit ${top}).8{dy f} ${kicks} (SnareHit HiHatOpen).8{dy f} ${kicks}`
  if (isLast(bars, bar)) return `${start} SnareHit.16 SnareHit.16 HighTomHit.16 HighTomHit.16 LowTomHit.16 LowTomHit.16 (KickHit SnareHit).8{dy f}`
  return `${start} (KickHit HiHatOpen).8 ${kicks} (SnareHit HiHatOpen).8{dy f} ${bar % 2 ? kicks : 'KickHit.8'}`
}

/** One rhythm for guitars and bass: chords where they change, muted notes between them. */
function riff(chords: Chord[], bar: number, hit: (chord: Chord) => string, mute: (chord: Chord) => string, named: boolean): string {
  return [0, 1]
    .map(half => {
      const chord = chords[half] ?? chords[0]!
      const isNew = chords[half] !== undefined
      const full = hit(chord)
      const m = mute(chord)
      const name = named && isNew ? ` ${nameOf(chord)}` : ''
      if (bar % 4 > 1) return `${full}.4{dy ff${name}} ${m}.16 ${m}.16 ${half ? `${m}.16 ${m}.16` : `${m}.8`}`
      return isNew ? `${full}.8{dy ff${name}} ${m}.16 ${m}.16 ${m}.8 ${m}.16 ${m}.16` : `${m}.8 ${m}.16 ${m}.16 ${full}.8{dy ff} ${full}.8{dy ff}`
    })
    .join(' ')
}

export const metal: Style = {
  id: 'metal',
  name: 'Metal',
  tempo: 120,
  parts(bars, key) {
    const guitar = tuned(GUITAR, key)
    const bass = tuned(BASS, key)
    const power = (chord: Chord) => {
      const root = rootOn(chord, guitar.strings)
      return place([root, root + 7], guitar.strings)
    }
    const muted = (chord: Chord) => eachNote(place([guitar.open ?? rootOn(chord, guitar.strings)], guitar.strings), 'pm')
    const low = (chord: Chord) => place([rootOn(chord, bass.strings)], bass.strings)
    const pulse = (chord: Chord) => place([bass.open ?? rootOn(chord, bass.strings)], bass.strings)
    const guitarTuning = key === D ? GUITAR_TUNING.replace('E2', 'D2') : GUITAR_TUNING
    const bassSetup = key === D ? BASS_SETUP.replace('E1', 'D1') : BASS_SETUP
    const guitarBars = bars.map((chords, bar) => riff(chords, bar, power, muted, true))
    return [
      { kind: 'drums', name: 'Drums', setup: `{volume 14}\n${DRUM_SETUP}`, bars: bars.map((_, bar) => drums(bars, bar)) },
      { kind: 'bass', name: 'Bass', setup: `{volume 14}\n\\instrument 34\n${bassSetup}`, bars: bars.map((chords, bar) => riff(chords, bar, low, pulse, false)) },
      { kind: 'chords', name: 'Guitar left', setup: `{volume 16 balance 2}\n\\instrument 30\n${guitarTuning}`, bars: guitarBars },
      { kind: 'chords', name: 'Guitar right', setup: `{volume 16 balance 14}\n\\instrument 29\n${guitarTuning}`, bars: guitarBars },
    ]
  },
}
