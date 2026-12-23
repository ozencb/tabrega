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
]
