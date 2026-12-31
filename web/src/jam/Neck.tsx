import './jam.css'
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { isLeftHanded, onThemeChange } from '../theme.ts'
import { FRETS, POSITION_FRETS, type Mark } from './neck.ts'

const GAP = 38
const TOP = 24
const EDGE = 14
const OPEN = 46
const RADIUS = 15
const INLAYS = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24]

export interface NeckProps {
  marks: Mark[]
  /** MIDI notes of the open strings, the highest first. */
  strings: number[]
  /** The first fret shown, or null for the whole neck. */
  position: number | null
  /** How many frets a position shows. */
  span?: number
  /** The last fret of the whole neck. */
  frets?: number
  /** Show open strings even away from the first position. */
  open?: boolean
  capo?: number
  label: 'note' | 'role' | 'none'
  nameOf(note: number): string
  roleOf(note: number): string
  /** Makes every place a button. Strings count from 1, the highest, and fret 0 is the open string. */
  tap?: NeckTap
}

export interface NeckTap {
  onTap(string: number, fret: number): void
  nameOf(string: number, fret: number): string
  /** Left out where places are not switched on and off. */
  isOn?(string: number, fret: number): boolean
}

const ARROWS: Record<string, [strings: number, frets: number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }

export function Neck({ marks, strings: tuning, position, span = POSITION_FRETS, frets: end = FRETS, open = false, capo = 0, label, nameOf, roleOf, tap }: NeckProps) {
  const strings = tuning.length
  const leftHanded = useSyncExternalStore(onThemeChange, isLeftHanded)
  const box = useRef<HTMLDivElement>(null)
  // On a narrow screen the whole neck scrolls, and starts at the nut.
  useLayoutEffect(() => {
    if (box.current) box.current.scrollLeft = leftHanded ? box.current.scrollWidth : 0
  }, [leftHanded, position === null])
  const first = position ?? 1
  const last = position === null ? end : position + span - 1
  // Open strings belong to the first position.
  const openShown = open || first === 1
  const left = openShown ? OPEN : EDGE
  const width = position === null ? 1200 : 480
  const board = width - left - EDGE
  const height = TOP + GAP * (strings - 1) + 52
  const bottom = TOP + GAP * (strings - 1) + EDGE

  /** A left-handed neck is the mirror image, with the nut on the right. */
  const side = (x: number) => (leftHanded ? width - x : x)
  const boardLeft = leftHanded ? EDGE : left

  /** Where the wire of a fret is. On the whole neck, frets get narrower as on a guitar. */
  const wire = (fret: number) =>
    side(left + board * (position === null ? (1 - 2 ** (-fret / 12)) / (1 - 2 ** (-end / 12)) : (fret - first + 1) / span))
  const middle = (fret: number) => (fret === 0 ? side(left / 2) : (wire(fret - 1) + wire(fret)) / 2)
  const stringY = (string: number) => TOP + GAP * (string - 1)
  const frets = Array.from({ length: last - first + 1 }, (_, index) => first + index)
  const shown = marks.filter(({ fret }) => (fret === 0 ? openShown : fret >= first && fret <= last))
  const centre = (TOP - EDGE + bottom) / 2
  const places = openShown ? [0, ...frets] : frets

  // The neck is one stop for the Tab key, and arrows move on it.
  const [focused, setFocused] = useState({ string: 1, fret: 0 })
  const stop = { string: Math.min(focused.string, strings), fret: places.includes(focused.fret) ? focused.fret : places[0]! }
  const onKeyDown = (event: KeyboardEvent, string: number, fret: number) => {
    const arrow = ARROWS[event.key]
    if (!arrow && event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.stopPropagation()
    if (!arrow) {
      if (!event.repeat) tap?.onTap(string, fret)
      return
    }
    const [down, along] = arrow
    const place = places[places.indexOf(fret) + (leftHanded ? -along : along)] ?? fret
    box.current?.querySelector<SVGElement>(`[data-place='${Math.min(Math.max(string + down, 1), strings)}-${place}']`)?.focus()
  }
  /** The ends of a place along the string. */
  const edges = (fret: number) => {
    const ends = fret === 0 ? [side(0), side(left)] : [wire(fret - 1), wire(fret)]
    return { x: Math.min(...ends), width: Math.abs(ends[0]! - ends[1]!) }
  }

  return (
    <div ref={box} className={position === null ? 'neck whole' : 'neck'}>
      <svg viewBox={`0 0 ${width} ${height}`} role={tap ? 'group' : 'img'} aria-label="Neck">
        <rect className="board" x={boardLeft} y={TOP - EDGE} width={board} height={bottom - TOP + EDGE} />
        {frets
          .filter(fret => INLAYS.includes(fret))
          .map(fret =>
            (fret === 12 ? [-GAP, GAP] : [0]).map(offset => <circle key={`${fret}${offset}`} className="inlay" cx={middle(fret)} cy={centre + offset} r={7} />),
          )}
        {[first - 1, ...frets].map(fret => (
          <line key={fret} className={fret === 0 ? 'wire nut' : 'wire'} x1={wire(fret)} x2={wire(fret)} y1={TOP - EDGE} y2={bottom} />
        ))}
        {tuning.map((_, index) => (
          <line key={index} className="string" x1={boardLeft} x2={boardLeft + board} y1={stringY(index + 1)} y2={stringY(index + 1)} strokeWidth={1 + index * 0.45} />
        ))}
        {capo >= first && capo <= last && <rect className="capo" x={middle(capo) - 6} y={TOP - EDGE} width={12} height={bottom - TOP + EDGE} rx={6} />}
        {frets
          .filter(fret => position !== null || fret === 1 || INLAYS.includes(fret))
          .map(fret => (
            <text key={fret} className="fret" x={middle(fret)} y={height - 14}>
              {fret}
            </text>
          ))}
        {shown.map(({ string, fret, note, kind, coming }) => {
          const x = middle(fret)
          const y = stringY(string)
          return (
            <g key={`${string}-${fret}`} data-kind={kind} data-string={string} data-fret={fret} data-coming={coming}>
              {coming && <circle className="ring" cx={x} cy={y} r={RADIUS + 3.5} />}
              {kind === 'root' ? <rect x={x - RADIUS} y={y - RADIUS} width={RADIUS * 2} height={RADIUS * 2} rx={3} /> : <circle className="dot" cx={x} cy={y} r={RADIUS} />}
              {label !== 'none' && (
                <text x={x} y={y}>
                  {label === 'note' ? nameOf(note) : roleOf(note)}
                </text>
              )}
            </g>
          )
        })}
        {tap &&
          tuning.flatMap((_, index) =>
            places.map(fret => (
              <rect
                key={`${index + 1}-${fret}`}
                className="place"
                {...edges(fret)}
                y={stringY(index + 1) - GAP / 2}
                height={GAP}
                role="button"
                data-place={`${index + 1}-${fret}`}
                aria-label={tap.nameOf(index + 1, fret)}
                aria-pressed={tap.isOn?.(index + 1, fret)}
                tabIndex={stop.string === index + 1 && stop.fret === fret ? 0 : -1}
                onFocus={() => setFocused({ string: index + 1, fret })}
                onKeyDown={event => onKeyDown(event, index + 1, fret)}
                onClick={() => tap.onTap(index + 1, fret)}
              />
            )),
          )}
      </svg>
    </div>
  )
}
