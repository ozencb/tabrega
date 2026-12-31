import './tools.css'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useWakeLock } from '../player/wake-lock.ts'
import { useMic, type MicProblem } from './mic.ts'
import { findPitch, WINDOW } from './pitch.ts'
import { playTone } from './tone.ts'
import { Needle, RANGE, stringNames, verdict, type Reading } from './tuning.ts'

const READ_EVERY_MS = 50
/** After this long without sound, the last reading is shown faintly. */
const FRESH_MS = 300
/** How long the end of the reference tone can still be in what the microphone gives. */
const TONE_GONE_MS = 300

const PROBLEMS: Record<MicProblem, string> = {
  insecure: 'Browsers allow the microphone only over HTTPS. You can still tune by ear with the reference tone.',
  denied: "The microphone is blocked. Allow it for this site in your browser's settings, then try again.",
  missing: 'No microphone could be opened. Check that one is connected and not in use.',
  lost: 'The microphone was disconnected.',
}

function describeCents(cents: number): string {
  const rounded = Math.round(cents)
  return `${rounded < 0 ? '−' : rounded > 0 ? '+' : ''}${Math.abs(rounded)} cents`
}

interface Props {
  /** MIDI notes, the highest string first. Pass the same array until they change. */
  strings: number[]
  capo?: number
}

export function Tuner({ strings, capo = 0 }: Props) {
  const { mic, starting, problem, start, stop } = useMic()
  const needle = useMemo(() => new Needle(strings), [strings])
  const names = stringNames(strings)
  const [locked, setLocked] = useState<number | null>(null)
  const [heard, setHeard] = useState<{ reading: Reading; faint: boolean } | null>(null)
  const [sounding, setSounding] = useState(false)
  const stopTone = useRef<(() => void) | null>(null)
  useWakeLock(mic !== null)

  useEffect(() => {
    // The microphone would hear the reference tone.
    if (!mic || sounding) return
    const samples = new Float32Array(WINDOW)
    const from = performance.now() + TONE_GONE_MS
    const timer = setInterval(() => {
      const now = performance.now()
      if (now < from) return
      mic.read(samples)
      const reading = needle.add(findPitch(samples, mic.sampleRate), now)
      setHeard(reading && { reading, faint: now - reading.at > FRESH_MS })
    }, READ_EVERY_MS)
    return () => {
      clearInterval(timer)
      needle.reset()
      setHeard(null)
    }
  }, [mic, sounding, needle])

  const endTone = () => {
    stopTone.current?.()
    stopTone.current = null
    setSounding(false)
  }
  // Other strings start over, but leave the microphone on.
  useLayoutEffect(
    () => () => {
      endTone()
      setLocked(null)
      setHeard(null)
    },
    [strings],
  )
  const startTone = (string: number | null) => {
    endTone()
    stopTone.current = playTone(string === null ? Math.min(...strings) : strings[string]!, () => {
      stopTone.current = null
      setSounding(false)
    })
    setSounding(true)
  }
  const choose = (string: number) => {
    const next = locked === string ? null : string
    needle.lock(next)
    setLocked(next)
    setHeard(null)
    if (sounding) startTone(next)
  }

  const reading = heard?.reading
  const result = reading && verdict(reading.cents)
  const place = reading ? Math.min(Math.max(reading.cents, -RANGE), RANGE) : 0
  return (
    // A press must not leave focus behind, or Space would press that button again instead of playing the song.
    <div className="tuner" onMouseDown={event => event.preventDefault()}>
      {capo > 0 && <p>Tune before putting the capo on fret {capo}.</p>}
      <div className="tuner-strings" role="group" aria-label="Strings">
        {strings
          .map((_, string) => (
            <button
              key={string}
              type="button"
              className={reading?.string === string ? 'button outline heard' : 'button outline'}
              aria-pressed={locked === string}
              onClick={() => choose(string)}
            >
              {names[string]}
            </button>
          ))
          .reverse()}
      </div>
      <div className={heard?.faint ? 'tuner-reading faint' : 'tuner-reading'} data-verdict={result}>
        <p className="verdict" role="status">
          {reading ? `${names[reading.string]} ${result}` : mic && !sounding ? 'Play a string' : ''}
        </p>
        <div className="meter" aria-hidden="true">
          {reading && <i style={{ left: `${50 + (place / RANGE) * 50}%` }} />}
        </div>
        <div className="meter-ends">
          <span>Flat</span>
          <span className="cents">{reading && describeCents(reading.cents)}</span>
          <span>Sharp</span>
        </div>
      </div>
      {problem && <div className="problem" role="alert">{PROBLEMS[problem]}</div>}
      <div className="tuner-actions">
        <button type="button" className={mic ? 'button outline' : 'button primary'} disabled={starting} onClick={mic ? stop : () => void start()}>
          {mic ? 'Stop microphone' : 'Use microphone'}
        </button>
        <button type="button" className="button outline" onClick={() => (sounding ? endTone() : startTone(locked))}>
          {sounding ? 'Stop tone' : 'Play reference tone'}
        </button>
      </div>
    </div>
  )
}
