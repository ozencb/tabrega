import type { Jam } from './chart.ts'

export interface BuiltIn {
  slug: string
  jam: Jam
}

/** Common progressions only. Never a riff or arrangement of a known song. */
export const BUILT_IN: BuiltIn[] = [
  {
    slug: 'slow-blues-in-a',
    jam: {
      title: 'Slow blues in A', key: 9, scale: 'minor-pentatonic', style: 'shuffle', tempo: 80,
      bars: [['A7'], ['D7'], ['A7'], [], ['D7'], [], ['A7'], [], ['E7'], ['D7'], ['A7'], ['E7']],
    },
  },
  {
    slug: 'minor-blues-in-a',
    jam: {
      title: 'Minor blues in A', key: 9, scale: 'minor-pentatonic', style: 'shuffle', tempo: 90,
      bars: [['Am7'], ['Dm7'], ['Am7'], [], ['Dm7'], [], ['Am7'], [], ['Bm7♭5'], ['E7'], ['Am7'], ['E7']],
    },
  },
  {
    slug: 'four-chords-in-g',
    jam: {
      title: 'Four chords in G', key: 7, scale: 'major-pentatonic', style: 'rock', tempo: 110,
      bars: [['G'], ['D'], ['Em'], ['C'], ['G'], ['D'], ['Em'], ['C']],
    },
  },
  {
    slug: 'mixolydian-vamp-in-d',
    jam: {
      title: 'Mixolydian vamp in D', key: 2, scale: 'mixolydian', style: 'rock', tempo: 100,
      bars: [['D'], ['C'], ['G'], ['D'], ['D'], ['C'], ['G'], ['D']],
    },
  },
  {
    slug: 'phrygian-metal-in-e',
    jam: {
      title: 'Phrygian metal in E', key: 4, scale: 'phrygian', style: 'metal', tempo: 120,
      bars: [['E5'], [], ['F5'], ['G5'], ['E5'], [], ['F5'], ['D5']],
    },
  },
  {
    slug: 'drop-d-metal',
    jam: {
      title: 'Drop D metal', key: 2, scale: 'minor', style: 'metal', tempo: 130,
      bars: [['D5'], [], ['B♭5'], ['C5'], ['D5'], [], ['F5'], ['C5']],
    },
  },
  {
    slug: 'two-five-one-in-c',
    jam: {
      title: 'Two five one in C', key: 0, scale: 'major', style: 'swing', tempo: 120,
      bars: [['Dm7'], ['G7'], ['Cmaj7'], [], ['Dm7'], ['G7'], ['Cmaj7'], []],
    },
  },
  {
    slug: 'minor-two-five-one-in-a',
    jam: {
      title: 'Minor two five one in A', key: 9, scale: 'harmonic-minor', style: 'swing', tempo: 110,
      bars: [['Bm7♭5'], ['E7'], ['Am7'], [], ['Bm7♭5'], ['E7'], ['Am7'], []],
    },
  },
]
