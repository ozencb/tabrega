import './jam.css'
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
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
}

export function Neck({ marks, strings: tuning, position, span = POSITION_FRETS, frets: end = FRETS, open = false, capo = 0, label, nameOf, roleOf }: NeckProps) {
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

  return (
    <div ref={box} className={position === null ? 'neck whole' : 'neck'}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Neck">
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
      </svg>
    </div>
  )
}
