import { useCallback, useState, useSyncExternalStore } from 'react'
import { Neck } from '../jam/Neck.tsx'
import { noteName } from '../jam/theory.ts'
import { isWholeBarShown, onThemeChange } from '../theme.ts'
import { neckWindow, type NeckView } from './neck-notes.ts'
import type { ScorePlayer } from './score-player.ts'

const KEY = 'neck'
/** Below this width the whole neck is too small to read, so only the part in use is shown. */
const NARROW = '(max-width: 899px)'
const WINDOW_FRETS = 7

export function useNeckOpen(): [boolean, () => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(KEY) === 'true'
    } catch {
      return false
    }
  })
  const toggle = () => {
    try {
      localStorage.setItem(KEY, String(!open))
    } catch {
      // It still applies until the page is closed.
    }
    setOpen(!open)
  }
  return [open, toggle]
}

function watchWidth(changed: () => void): () => void {
  const narrow = matchMedia(NARROW)
  narrow.addEventListener('change', changed)
  return () => narrow.removeEventListener('change', changed)
}

export function PlayerNeck({ player, strung }: { player: ScorePlayer | null; strung: boolean }) {
  const watchNotes = useCallback((changed: () => void) => player?.on('neck', changed) ?? (() => {}), [player])
  const neck = useSyncExternalStore(watchNotes, () => player?.neck ?? null)
  const narrow = useSyncExternalStore(watchWidth, () => matchMedia(NARROW).matches)

  return (
    <section className="player-neck">
      {!strung ? <p>No neck: none of the shown tracks has strings.</p> : neck && <Heard neck={neck} narrow={narrow} />}
    </section>
  )
}

function Heard({ neck, narrow }: { neck: NeckView; narrow: boolean }) {
  const wholeBar = useSyncExternalStore(onThemeChange, isWholeBarShown)
  const [first, setFirst] = useState(1)
  const beatFrets = neck.marks.flatMap(mark => mark.fret || [])
  const shown = neckWindow(first, { barFrets: neck.barFrets, beatFrets, span: WINDOW_FRETS, frets: neck.frets })
  if (shown.first !== first) setFirst(shown.first)

  return (
    <Neck
      marks={wholeBar ? [...neck.rest, ...neck.marks] : neck.marks}
      strings={neck.strings}
      capo={neck.capo}
      frets={neck.frets}
      position={narrow ? shown.first : null}
      span={shown.span}
      open
      label="note"
      nameOf={note => (note < 0 ? '×' : noteName(note, neck.key, 'major', null))}
      roleOf={() => ''}
    />
  )
}
