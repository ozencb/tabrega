import { useCallback, useEffect, useRef, useState } from 'react'

export type MidiProblem = 'insecure' | 'unsupported' | 'denied'

const KEY_UP = 0x80
const KEY_DOWN = 0x90

/** Which keys are down, on any number of keyboards. */
export class HeldNotes {
  private readonly held = new Map<string, Set<number>>()
  /** The key that went down last. */
  pressed: number | null = null

  /**
   * Gives every held note, the lowest first, when a key goes down. Letting go gives
   * null, as fingers never leave a chord all at once.
   */
  message(input: string, data: Uint8Array): number[] | null {
    const [status = 0, note, velocity = 0] = data
    // The rest of the first byte is the channel.
    const kind = status & 0xf0
    if (note === undefined || (kind !== KEY_DOWN && kind !== KEY_UP)) return null
    const notes = this.held.get(input) ?? new Set()
    this.held.set(input, notes)
    // Many keyboards send a key going down without force instead of one going up.
    if (kind === KEY_UP || velocity === 0) {
      notes.delete(note)
      return null
    }
    notes.add(note)
    this.pressed = note
    return [...new Set([...this.held.values()].flatMap(notes => [...notes]))].sort((a, b) => a - b)
  }

  /** Forgets the keys of a keyboard that can no longer say they went up. */
  drop(input: string): void {
    this.held.delete(input)
  }
}

/** Listens to every connected keyboard, until the component is no longer shown. */
export function useMidi(onNotes: (notes: number[], pressed: number) => void) {
  const [on, setOn] = useState(false)
  const [starting, setStarting] = useState(false)
  const [keyboards, setKeyboards] = useState<string[]>([])
  const [problem, setProblem] = useState<MidiProblem | null>(null)
  const close = useRef<(() => void) | null>(null)
  // The browser can take a while to ask, and by then the answer may no longer be wanted.
  const attempt = useRef(0)

  const stop = useCallback(() => {
    attempt.current++
    close.current?.()
    close.current = null
    setOn(false)
    setStarting(false)
    setKeyboards([])
  }, [])
  useEffect(() => stop, [stop])

  const latest = useRef(onNotes)
  useEffect(() => {
    latest.current = onNotes
  })

  const start = async () => {
    stop()
    const mine = attempt.current
    setProblem(null)
    // Browsers leave this out over plain HTTP.
    if (!navigator.requestMIDIAccess) return setProblem(isSecureContext ? 'unsupported' : 'insecure')
    setStarting(true)
    let access: MIDIAccess
    try {
      access = await navigator.requestMIDIAccess()
    } catch {
      if (mine !== attempt.current) return
      setStarting(false)
      return setProblem('denied')
    }
    if (mine !== attempt.current) return
    const held = new HeldNotes()
    const known = new Map<string, MIDIInput>()
    const update = () => {
      const inputs = [...access.inputs.values()].filter(({ state }) => state === 'connected')
      for (const [id, input] of known) {
        if (inputs.includes(input)) continue
        input.onmidimessage = null
        held.drop(id)
        known.delete(id)
      }
      for (const input of inputs) {
        known.set(input.id, input)
        input.onmidimessage ??= ({ data }) => {
          const notes = data && held.message(input.id, data)
          if (notes) latest.current(notes, held.pressed!)
        }
      }
      setKeyboards(inputs.map(({ name }) => name ?? 'MIDI keyboard'))
    }
    access.onstatechange = update
    close.current = () => {
      access.onstatechange = null
      for (const input of known.values()) {
        input.onmidimessage = null
        void input.close()
      }
    }
    update()
    setStarting(false)
    setOn(true)
  }

  return { on, starting, keyboards, problem, start, stop }
}
