import { useEffect, useEffectEvent } from 'react'

export type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'getModifierState'>

/** Keys that step, so holding one down is meant. */
const REPEATS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '-', '+']

export const runsOnRepeat = (name: string): boolean => REPEATS.includes(name)

/** The name a key goes by in a KeyMap, or null for a press that is not ours. */
export function keyName(event: KeyPress): string | null {
  // Many keyboard layouts need AltGr or Option to type a bracket.
  const bracket = (event.key === '[' || event.key === ']') && !event.metaKey && (!event.ctrlKey || event.getModifierState('AltGraph'))
  if (!bracket && (event.ctrlKey || event.metaKey || event.altKey)) return null
  return event.code === 'Space' ? 'Space' : event.key === '=' ? '+' : event.key.length === 1 ? event.key.toLowerCase() : event.key
}

export type KeyMap = Record<string, (event: KeyboardEvent) => boolean | void>

const PICKERS = 'input[type=range], input[type=radio]'
const TYPING = 'input:not([type=range]):not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable="true"]'

/** Whether the key belongs to whatever has focus rather than to the page. */
function taken(name: string, target: HTMLElement, fromSearch: readonly string[]): boolean {
  // An open popup owns the keyboard, even before focus has moved into it.
  if (target.closest('dialog, [popover]') || document.querySelector('dialog[open], :popover-open')) return true
  // Escape closes a panel from its fields too.
  if (name === 'Escape' && target.closest('.panel')) return false
  const search = target.matches('input[type=search]')
  if (search && fromSearch.includes(name)) return false
  if (target.closest(TYPING)) return true
  if (name === 'Space' || name === 'Enter') return target.closest('button, a, input') !== null
  return name.startsWith('Arrow') && target.matches(PICKERS)
}

/** Shortcuts for as long as the component is shown. A handler returns false to leave the key to the browser. */
export function useKeys(map: KeyMap, fromSearch: readonly string[] = []): void {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const name = keyName(event)
    const handler = name === null ? undefined : map[name]
    if (!handler || event.defaultPrevented || taken(name!, event.target as HTMLElement, fromSearch)) return
    // A held key must not do it again, nor fall through to the browser and scroll the page.
    if (event.repeat && !runsOnRepeat(name!)) return event.preventDefault()
    if (handler(event) !== false) event.preventDefault()
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event)
    addEventListener('keydown', listener)
    return () => removeEventListener('keydown', listener)
  }, [])
}

export const SHORTCUTS: { where: 'Anywhere' | 'Library' | 'Player' | 'Jam' | 'Metronome' | 'Chord finder' | 'Fretboard quiz' | 'Ear training'; keys: string; does: string }[] = [
  { where: 'Anywhere', keys: '?', does: 'List keys' },
  { where: 'Anywhere', keys: ',', does: 'Settings' },
  { where: 'Anywhere', keys: 'Esc', does: 'Close a popup or panel' },
  { where: 'Library', keys: '1 2 3', does: 'Songs, Jam or Tools' },
  { where: 'Library', keys: '/', does: 'Search' },
  { where: 'Library', keys: '↑ ↓', does: 'Choose a song' },
  { where: 'Library', keys: 'Enter', does: 'Open the song' },
  { where: 'Library', keys: 'F', does: 'Favorite' },
  { where: 'Library', keys: 'N', does: 'Add songs' },
  { where: 'Player', keys: 'Space', does: 'Play or pause' },
  { where: 'Player', keys: '← →', does: 'Previous or next bar' },
  { where: 'Player', keys: '[ ]', does: 'Loop from or to this bar' },
  { where: 'Player', keys: 'L', does: 'Loop on or off' },
  { where: 'Player', keys: '− +', does: 'Slower or faster' },
  { where: 'Player', keys: 'T', does: 'Speed trainer' },
  { where: 'Player', keys: 'M', does: 'Metronome' },
  { where: 'Player', keys: 'U', does: 'Tuner' },
  { where: 'Player', keys: 'V', does: 'Tracks' },
  { where: 'Player', keys: 'N', does: 'Neck' },
  { where: 'Player', keys: 'Esc', does: 'Back to the library' },
  { where: 'Jam', keys: 'Space', does: 'Play or pause' },
  { where: 'Jam', keys: '← →', does: 'Previous or next bar' },
  { where: 'Jam', keys: '− +', does: 'Slower or faster' },
  { where: 'Jam', keys: '1 2 3', does: 'Show scale, chord notes or next chord' },
  { where: 'Jam', keys: '4', does: 'Show or hide the theory chart' },
  { where: 'Jam', keys: 'M', does: 'Metronome' },
  { where: 'Jam', keys: 'V', does: 'Mix' },
  { where: 'Jam', keys: 'Esc', does: 'Back to the jams' },
  { where: 'Metronome', keys: 'Space', does: 'Start or stop' },
  { where: 'Metronome', keys: '− +', does: 'Slower or faster' },
  { where: 'Metronome', keys: 'T', does: 'Tap the tempo' },
  { where: 'Chord finder', keys: 'Space', does: 'Play the chord' },
  { where: 'Fretboard quiz', keys: 'Space', does: 'Start, or next question' },
  { where: 'Ear training', keys: 'Space', does: 'Start, play again, or next question' },
]
