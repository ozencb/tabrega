import { useState } from 'react'
import { LAST_POSITION, TUNINGS, type Layers, type TuningId } from './neck.ts'

/** What helps the player, remembered on each device. */
export interface Helpers {
  layers: Layers
  label: 'note' | 'role' | 'none'
  tuning: TuningId
  /** The first fret of the position shown, or null for the whole neck. */
  position: number | null
  /** Which theory chart, and whether it is shown. */
  chart: ChartId
  chartOn: boolean
}

export type ChartId = 'circle' | 'key' | 'intervals'

const KEY = 'jam-helpers'
const LABELS: Helpers['label'][] = ['note', 'role', 'none']
const CHART_IDS: ChartId[] = ['circle', 'key', 'intervals']

export function parseHelpers(stored: string | null, phone: boolean): Helpers {
  let saved: Record<string, unknown> = {}
  try {
    saved = Object(JSON.parse(stored ?? 'null'))
  } catch {
    // Unreadable choices are the same as none.
  }
  const layers = Object(saved.layers) as Record<string, unknown>
  const layer = (name: keyof Layers, usual: boolean) => (typeof layers[name] === 'boolean' ? layers[name] : usual)
  const { position } = saved
  const isPosition = position === null || (Number.isInteger(position) && (position as number) >= 1 && (position as number) <= LAST_POSITION)
  return {
    layers: { scale: layer('scale', true), chord: layer('chord', false), next: layer('next', false) },
    label: LABELS.find(label => label === saved.label) ?? 'note',
    tuning: (Object.keys(TUNINGS) as TuningId[]).find(id => id === saved.tuning) ?? 'guitar',
    position: isPosition ? (position as number | null) : phone ? 5 : null,
    chart: CHART_IDS.find(chart => chart === saved.chart) ?? 'circle',
    chartOn: saved.chartOn === true,
  }
}

function savedHelpers(): Helpers {
  const phone = matchMedia('(max-width: 699px)').matches
  try {
    return parseHelpers(localStorage.getItem(KEY), phone)
  } catch {
    return parseHelpers(null, phone)
  }
}

export function useHelpers(): [Helpers, (change: Partial<Helpers>) => void] {
  const [helpers, setHelpers] = useState(savedHelpers)
  const change = (part: Partial<Helpers>) => {
    const next = { ...helpers, ...part }
    setHelpers(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      // They still apply until the page is closed.
    }
  }
  return [helpers, change]
}
