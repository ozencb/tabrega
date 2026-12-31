import { useEffect, useEffectEvent, useRef } from 'react'
import type { Mic } from './mic.ts'
import { NewNote } from './new-note.ts'
import { hearNote, WINDOW } from './pitch.ts'

const READ_EVERY_MS = 50

/** Listens for played notes, except while `deaf`. Notes that ring when it listens again are left out, as are those at a `skip`. */
export function useNotes(mic: Mic | null, deaf: boolean, onNote: (note: number) => void): { skip(): void } {
  const played = useRef(new NewNote())
  const heard = useEffectEvent(onNote)
  useEffect(() => {
    if (!mic || deaf) return
    const samples = new Float32Array(WINDOW)
    played.current.skip(performance.now())
    const timer = setInterval(() => {
      mic.read(samples)
      const note = played.current.add(hearNote(samples, mic.sampleRate), performance.now())
      if (note !== null) heard(note)
    }, READ_EVERY_MS)
    return () => clearInterval(timer)
  }, [mic, deaf])
  return { skip: () => played.current.skip(performance.now()) }
}
