import './tools.css'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useKeys } from '../keys.ts'
import { parseTex } from '../player/parse-song.ts'
import { ScorePlayer } from '../player/score-player.ts'
import { useWakeLock } from '../player/wake-lock.ts'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Key } from '../ui/Key.tsx'
import { usePopups } from '../ui/popups.tsx'
import { useToast } from '../ui/Toast.tsx'
import {
  barTex, BASE_BPM, clampBpm, DIVISIONS, divisionsFor, MAX_BPM, METERS, MIN_BPM, nextBeat, readMetronome, TapTempo, withMeter,
  type Division, type MetronomeSettings,
} from './metronome.ts'

const KEY = 'tabrega-metronome'
/** With more beats than this, a phone shows them in two rows. */
const ONE_ROW = 7

function savedSettings(): MetronomeSettings {
  try {
    return readMetronome(localStorage.getItem(KEY))
  } catch {
    return readMetronome(null)
  }
}

/** Plays the bar round and round. Other notes start it again from the first beat, another tempo does not. */
function useClick(settings: MetronomeSettings) {
  const toast = useToast()
  const host = useRef<HTMLDivElement>(null)
  const [player, setPlayer] = useState<ScorePlayer | null>(null)
  const [ready, setReady] = useState(false)
  const [running, setRunning] = useState(false)
  const [beat, setBeat] = useState(0)

  // alphaTab stops whenever it gets other notes.
  const onReady = useEffectEvent(() => {
    setReady(true)
    if (running) player?.play()
  })
  const onError = useEffectEvent((message: string) => toast(message))
  useEffect(() => {
    const next = new ScorePlayer(host.current!, host.current!)
    next.on('ready', onReady)
    next.on('beat', (_, beat) => setBeat(beat))
    next.on('error', onError)
    next.setLoop({ startBar: 0, endBar: 0 })
    setPlayer(next)
    return () => {
      next.destroy()
      setPlayer(null)
      setReady(false)
      setRunning(false)
    }
  }, [])

  const { bpm, meter, division, beats } = settings
  const text = useMemo(() => barTex({ bpm: BASE_BPM, meter, division, beats }), [meter, division, beats])
  useEffect(() => {
    const parsed = parseTex(text)
    if (!player || 'errors' in parsed) return
    setBeat(0)
    player.showScore(parsed.score)
  }, [player, text])
  useEffect(() => player?.setSpeed((bpm / BASE_BPM) * 100), [player, bpm])

  const toggle = () => {
    if (!player || !ready) return
    setRunning(!running)
    if (!running) return player.play()
    player.pause()
    player.seekBar(0)
    setBeat(0)
  }
  return { host, ready, running, beat, toggle }
}

/** A click must not leave focus behind, or Space would press that button again instead of starting the metronome. */
function keepFocus(event: MouseEvent): void {
  if ((event.target as HTMLElement).closest('button')) event.preventDefault()
}

/** The same for controls that need focus to work, unless they are used by keyboard. */
function letGo(element: HTMLElement): void {
  if (element.matches('select:not(:focus-visible), input')) element.blur()
}

export function MetronomePage() {
  const navigate = useNavigate()
  const { openSettings } = usePopups()
  const [settings, setSettings] = useState(savedSettings)
  const { bpm, meter, division, beats } = settings
  const { host, ready, running, beat, toggle } = useClick(settings)
  const [taps] = useState(() => new TapTempo())
  useWakeLock(running)

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings))
    } catch {
      // They still apply until the page is closed.
    }
  }, [settings])

  const step = (by: number) => setSettings(now => ({ ...now, bpm: clampBpm(now.bpm + by) }))
  const tap = (event: { timeStamp: number }) => {
    const heard = taps.tap(event.timeStamp)
    if (heard !== null) setSettings(now => ({ ...now, bpm: heard }))
  }
  useKeys({
    Escape: () => void navigate('/tools'),
    Space: toggle,
    '-': () => step(-1),
    '+': () => step(1),
    t: tap,
  })

  const stepButton = (by: number) => (
    <button type="button" className="button outline" aria-label={`${Math.abs(by)} ${by < 0 ? 'slower' : 'faster'}`} onClick={() => step(by)}>
      {by < 0 ? '−' : '+'}
      {Math.abs(by)}
    </button>
  )
  return (
    <div className="page">
      <header className="topbar">
        <Link className="button" to="/tools" aria-label="Back to tools" title="Back to tools">
          <Icon name="back" />
        </Link>
        <h1 className="grow">Metronome</h1>
        <IconButton icon="settings" label="Settings" onClick={openSettings} />
      </header>
      <main className="tools metronome" onMouseDown={keepFocus}>
        <div className="tempo">
          {stepButton(-5)}
          {stepButton(-1)}
          <p>
            <strong>{bpm}</strong> bpm
          </p>
          {stepButton(1)}
          {stepButton(5)}
        </div>
        <input
          type="range"
          aria-label="Tempo"
          min={MIN_BPM}
          max={MAX_BPM}
          value={bpm}
          onChange={event => setSettings({ ...settings, bpm: event.target.valueAsNumber })}
          onPointerUp={event => letGo(event.currentTarget)}
        />
        <div className="beats" role="group" aria-label="Beats" style={{ '--beats': beats.length, '--row': beats.length > ONE_ROW ? Math.ceil(beats.length / 2) : beats.length } as CSSProperties}>
          {beats.map((kind, index) => (
            <button
              key={index}
              type="button"
              data-kind={kind}
              aria-label={`Beat ${index + 1}, ${kind}`}
              title="Accent, normal or silent"
              aria-current={running && beat === index ? 'true' : undefined}
              onClick={() => setSettings({ ...settings, beats: beats.map((other, at) => (at === index ? nextBeat(other) : other)) })}
            >
              <i />
              {index + 1}
            </button>
          ))}
        </div>
        <div className="metronome-options">
          <label className="field">
            <span>Meter</span>
            <select
              value={meter}
              onChange={event => {
                setSettings(withMeter(settings, event.target.value))
                letGo(event.target)
              }}
            >
              {METERS.map(({ name }) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Subdivision</span>
            <select
              value={division}
              onChange={event => {
                setSettings({ ...settings, division: event.target.value as Division })
                letGo(event.target)
              }}
            >
              {DIVISIONS.filter(({ id }) => divisionsFor(meter).includes(id)).map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="button outline" aria-label="Tap" onClick={tap}>
            Tap <Key k="T" />
          </button>
        </div>
        <button type="button" className="button primary start" aria-label={running ? 'Stop' : 'Start'} disabled={!ready} onClick={toggle}>
          <Icon name={running ? 'pause' : 'play'} />
          {running ? 'Stop' : 'Start'} <Key k="Space" />
        </button>
      </main>
      {/* alphaTab draws the bar it plays. It is of no use here, and has to have a size. */}
      <div className="metronome-score" aria-hidden="true">
        <div ref={host} />
      </div>
    </div>
  )
}
