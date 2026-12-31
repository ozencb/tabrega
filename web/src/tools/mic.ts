import { useCallback, useEffect, useRef, useState } from 'react'
import { WINDOW } from './pitch.ts'

export type MicProblem = 'insecure' | 'denied' | 'missing' | 'lost'

export class MicError extends Error {
  readonly reason: MicProblem

  constructor(reason: MicProblem) {
    super(reason)
    this.reason = reason
  }
}

export interface Mic {
  sampleRate: number
  /** Fills in the latest sound. */
  read(into: Float32Array<ArrayBuffer>): void
  close(): void
}

/** Opens the microphone. Call it from a press, or iOS stays silent. */
export async function openMic(onLost: () => void): Promise<Mic> {
  // Browsers leave this out over plain HTTP.
  if (!navigator.mediaDevices) throw new MicError('insecure')
  const context = new AudioContext()
  let stream: MediaStream | undefined
  const close = () => {
    for (const track of stream?.getTracks() ?? []) {
      track.removeEventListener('ended', onLost)
      track.stop()
    }
    void context.close()
  }
  try {
    void context.resume()
    // These are made for speech, and would fade a ringing string.
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
    const analyser = new AnalyserNode(context, { fftSize: WINDOW })
    context.createMediaStreamSource(stream).connect(analyser)
    for (const track of stream.getTracks()) track.addEventListener('ended', onLost)
    return { sampleRate: context.sampleRate, read: into => analyser.getFloatTimeDomainData(into), close }
  } catch (error) {
    close()
    throw new MicError(error instanceof DOMException && error.name === 'NotAllowedError' ? 'denied' : 'missing')
  }
}

/** A microphone that is let go when the component or the page is no longer shown. */
export function useMic() {
  const [mic, setMic] = useState<Mic | null>(null)
  const [starting, setStarting] = useState(false)
  const [problem, setProblem] = useState<MicProblem | null>(null)
  const open = useRef<Mic | null>(null)
  // The browser can take a while to ask, and by then the answer may no longer be wanted.
  const attempt = useRef(0)

  const stop = useCallback(() => {
    attempt.current++
    open.current?.close()
    open.current = null
    setMic(null)
    setStarting(false)
  }, [])

  const start = useCallback(async () => {
    stop()
    const mine = attempt.current
    const fail = (reason: MicProblem) => {
      if (mine !== attempt.current) return
      stop()
      setProblem(reason)
    }
    setStarting(true)
    setProblem(null)
    try {
      const next = await openMic(() => fail('lost'))
      if (mine !== attempt.current) return next.close()
      open.current = next
      setMic(next)
      setStarting(false)
    } catch (error) {
      fail(error instanceof MicError ? error.reason : 'missing')
    }
  }, [stop])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') stop()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      stop()
    }
  }, [stop])

  return { mic, starting, problem, start, stop }
}
