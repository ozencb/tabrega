import './tools.css'
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { pitch, TUNINGS } from '../editor/tunings.ts'
import { Neck, type NeckTap } from '../jam/Neck.tsx'
import type { Mark } from '../jam/neck.ts'
import { useKeys } from '../keys.ts'
import { ConfirmDialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Key } from '../ui/Key.tsx'
import { useWakeLock } from '../player/wake-lock.ts'
import { usePopups } from '../ui/popups.tsx'
import { plainNote, ROOTS } from './chords.ts'
import { keepFocus, letGo } from './focus.ts'
import { useMic, type MicProblem } from './mic.ts'
import { useMidi, type MidiProblem } from './midi.ts'
import { isNarrow, watchWidth } from './narrow.ts'
import { NewNote } from './new-note.ts'
import { hearNote, WINDOW } from './pitch.ts'
import { readQuiz, type SavedQuiz } from './quiz-settings.ts'
import {
  advance, answer, FIRST_WEIGHT, nextWeight, pause, pickQuestion, questionsFor, RANGES, rangeOf, resume, ROUND, showAnswer, startRound, summary, weightKey,
  type Question, type QuizSettings, type Round,
} from './quiz.ts'
import { stringNames } from './tuning.ts'

const KEY = 'tabrega-fretboard'
const SPAN = 5
const MOVE = 3
const NEXT_MS = 700
const READ_EVERY_MS = 50

const MIC_PROBLEMS: Record<MicProblem, string> = {
  insecure: 'Browsers allow the microphone only over HTTPS. You can still tap the neck.',
  denied: "The microphone is blocked. Allow it for this site in your browser's settings, then try again.",
  missing: 'No microphone could be opened. Check that one is connected and not in use.',
  lost: 'The microphone was disconnected.',
}
const MIDI_PROBLEMS: Record<MidiProblem, string> = {
  insecure: 'Browsers allow MIDI only over HTTPS. You can still use the buttons.',
  unsupported: 'This browser has no MIDI. Safari does not offer it. You can still use the buttons.',
  denied: "MIDI is blocked. Allow it for this site in your browser's settings, then try again.",
}

/** Every note with its spellings, the sharp first. */
const ANSWERS = ROOTS.map(names => names.toSorted((a, b) => Number(a.includes('♭')) - Number(b.includes('♭'))))

function saved(): SavedQuiz {
  try {
    return readQuiz(localStorage.getItem(KEY))
  } catch {
    return readQuiz(null)
  }
}

const marksOf = (questions: Question[]): Mark[] =>
  questions.flatMap(({ string, frets, note }) => frets.map(fret => ({ string, fret, note, kind: 'heard' as const, coming: false })))

export function QuizPage() {
  const navigate = useNavigate()
  const { openSettings } = usePopups()
  const [{ settings, weights }, setSaved] = useState(saved)
  const [tuning, names] = TUNINGS.find(([name]) => name === settings.tuning)!
  const strings = useMemo(() => names.map(pitch), [names])
  const [round, setRound] = useState<Round | null>(null)
  const [message, setMessage] = useState('')
  const [tries, setTries] = useState(0)
  const said = useRef<HTMLDivElement>(null)
  const [forgetting, setForgetting] = useState(false)
  const { mic, starting, problem, start, stop } = useMic()
  useWakeLock(mic !== null)
  const narrow = useSyncExternalStore(watchWidth, isNarrow)
  const { from, to } = rangeOf(settings)
  const lowest = Math.max(1, from)
  const [first, setFirst] = useState(lowest)

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ settings, weights }))
    } catch {
      // They still apply until the page is closed.
    }
  }, [settings, weights])

  const change = (part: Partial<QuizSettings>) => {
    const next = { ...settings, ...part }
    setSaved({ settings: next, weights })
    setRound(null)
    setFirst(Math.max(1, rangeOf(next).from))
  }

  const naming = settings.mode === 'name'
  const setMode = (mode: QuizSettings['mode']) => {
    if (mode === settings.mode) return
    stop()
    midi.stop()
    change({ mode })
  }

  const labels = stringNames(strings).map(name => name.replace(/\d/, '').replace('b', '♭').replace('#', '♯'))
  const placeName = (string: number, fret: number) => `String ${string} (${labels[string - 1]}), ${fret ? `fret ${fret}` : 'open'}`
  const keyOf = ({ string, frets }: Question) => weightKey(settings.mode, strings[string - 1]!, frets[0]!)
  const pick = (last: Question | null) => pickQuestion(questionsFor(strings, settings), question => weights[keyOf(question)] ?? FIRST_WEIGHT, last, Math.random)

  const asking = round?.state === 'asking'
  const playing = round !== null && round.state !== 'done'
  /** Moves to where a question is, if only a part of the neck fits. An open string is always in view. */
  const lookAt = ({ frets: [fret = 0] }: Question) => {
    if (fret > 0 && (fret < first || fret >= first + SPAN)) setFirst(Math.min(Math.max(lowest, fret - 2), to - SPAN + 1))
  }
  const begin = () => {
    const question = pick(null)
    setMessage('')
    setRound(startRound(question, performance.now()))
    if (naming) lookAt(question)
  }
  const next = () => {
    if (!round) return
    const now = performance.now()
    const asked = advance(round, pick(round.question), now)
    setMessage('')
    const show = asked.state === 'done' ? summary(asked).missed[0] : naming ? asked.question : undefined
    if (show) lookAt(show)
    setRound(document.visibilityState === 'hidden' ? pause(asked, now) : asked)
  }
  /** Takes over the round, and learns from a question that is over. */
  const settle = (after: Round) => {
    setRound(after)
    const result = after.results.at(-1)
    if (!result || after.results.length === round?.results.length) return
    const key = keyOf(result.question)
    setSaved({ settings, weights: { ...weights, [key]: nextWeight(weights[key] ?? FIRST_WEIGHT, result.missed, result.ms) } })
  }
  const reply = (right: boolean, wrong: string) => {
    if (!round || !asking) return
    setMessage(right ? 'Right' : `${wrong} Try again.`)
    setTries(tries + 1)
    settle(answer(round, right, performance.now()))
  }
  const reveal = () => {
    if (!round || !asking) return
    lookAt(round.question)
    setMessage(naming ? `It is ${round.question.name}.` : round.question.frets.map(fret => (fret ? `Fret ${fret}` : 'Open string')).join(', '))
    settle(showAnswer(round, performance.now()))
  }

  /** For buttons that go when pressed, which would send the keyboard back to the top of the page. */
  const andGo = (press: () => void) => (event: MouseEvent) => {
    if (document.activeElement === event.currentTarget) said.current?.focus()
    press()
  }

  const goOn = useEffectEvent(next)
  const isRight = round?.state === 'right'
  useEffect(() => {
    if (!isRight) return
    const timer = setTimeout(() => goOn(), NEXT_MS)
    return () => clearTimeout(timer)
  }, [isRight])
  useEffect(() => {
    const onVisibility = () => {
      const change = document.visibilityState === 'hidden' ? pause : resume
      const now = performance.now()
      setRound(round => round && change(round, now))
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  useKeys({
    Escape: () => void navigate('/tools'),
    Space: () => (!playing ? begin() : round.state === 'shown' ? next() : undefined),
  })

  const heard = useEffectEvent((played: number) => {
    if (!round) return
    const { string, frets, note } = round.question
    const right = frets.some(fret => strings[string - 1]! + fret === played)
    reply(right, played % 12 === note ? 'Right note, wrong octave.' : `That is ${plainNote(played % 12)}.`)
  })
  // It listens between questions too, so that a note still ringing is not taken for the next answer.
  const played = useRef(new NewNote())
  useEffect(() => {
    if (asking) played.current.skip(performance.now())
  }, [asking])
  useEffect(() => {
    if (!mic) return
    const samples = new Float32Array(WINDOW)
    const timer = setInterval(() => {
      mic.read(samples)
      const note = played.current.add(hearNote(samples, mic.sampleRate), performance.now())
      if (note !== null) heard(note)
    }, READ_EVERY_MS)
    return () => clearInterval(timer)
  }, [mic])

  const name = (note: number) => reply(note === round?.question.note, `Not ${plainNote(note)}.`)
  const midi = useMidi(notes => {
    // Several keys at once are no answer.
    if (notes.length === 1) name(notes[0]! % 12)
  })

  const tap: NeckTap = {
    onTap: (string, fret) => {
      if (!round) return
      const { question } = round
      const note = (strings[string - 1]! + fret) % 12
      const right = string === question.string && question.frets.includes(fret)
      reply(right, note === question.note ? 'Right note, wrong string.' : `That is ${plainNote(note)}.`)
    },
    nameOf: placeName,
  }

  const result = round?.state === 'done' ? summary(round) : null
  const marks = result ? marksOf(result.missed) : round && (naming || !asking) ? marksOf([round.question]) : []
  const all = !narrow && to - lowest >= SPAN
  return (
    <div className="page">
      <header className="topbar">
        <Link className="button" to="/tools" aria-label="Back to tools" title="Back to tools">
          <Icon name="back" />
        </Link>
        <h1 className="grow">Fretboard quiz</h1>
        <IconButton icon="settings" label="Settings" onClick={openSettings} />
      </header>
      <main className="tools quiz" data-playing={playing} onMouseDown={keepFocus}>
        <div className="chord-modes" role="group" aria-label="Quiz">
          <button type="button" className="button outline" aria-pressed={!naming} onClick={() => setMode('find')}>
            Find the note
          </button>
          <button type="button" className="button outline" aria-pressed={naming} onClick={() => setMode('name')}>
            Name the note
          </button>
        </div>
        <div className="quiz-choices">
          <label className="field">
            <span>Tuning</span>
            <select
              value={tuning}
              onChange={event => {
                const name = event.target.value
                change({ tuning: name, strings: TUNINGS.find(([other]) => other === name)![1].map((_, index) => index + 1) })
                letGo(event.target)
              }}
            >
              {TUNINGS.map(([name]) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Frets</span>
            <select
              value={settings.range}
              onChange={event => {
                change({ range: event.target.value })
                letGo(event.target)
              }}
            >
              {RANGES.map(({ name }) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <div className="quiz-strings" role="group" aria-label="Strings">
            <span aria-hidden="true">Strings</span>
            {labels
              .map((label, index) => {
                const string = index + 1
                const on = settings.strings.includes(string)
                return (
                  <button
                    key={string}
                    type="button"
                    className="button outline"
                    aria-label={`String ${string} (${label})`}
                    aria-pressed={on}
                    disabled={on && settings.strings.length === 1}
                    onClick={() => change({ strings: on ? settings.strings.filter(other => other !== string) : [...settings.strings, string].sort((a, b) => a - b) })}
                  >
                    {label}
                  </button>
                )
              })
              .reverse()}
          </div>
          <label className="quiz-check">
            <input
              type="checkbox"
              checked={settings.accidentals}
              onChange={event => {
                change({ accidentals: event.target.checked })
                letGo(event.target)
              }}
            />
            Sharps and flats
          </label>
        </div>
        <div className="quiz-question">
          <div ref={said} role="status" tabIndex={-1}>
            {result ? (
              <>
                <h2>
                  {result.right} of {ROUND}
                </h2>
                <p>
                  {(result.averageMs / 1000).toFixed(1)} s per note. {result.missed.length ? 'The notes you missed are marked.' : 'Nothing missed.'}
                </p>
              </>
            ) : round ? (
              <>
                <h2>
                  {naming
                    ? placeName(round.question.string, round.question.frets[0]!)
                    : `Find ${round.question.name} on string ${round.question.string} (${labels[round.question.string - 1]})`}
                </h2>
                {/* A new element each time, or screen readers would not say the same thing twice. */}
                <p key={tries}>{message}</p>
              </>
            ) : (
              <p className="muted">{ROUND} notes to {naming ? 'name' : 'find'}. The ones you miss come up more often.</p>
            )}
          </div>
          {playing && (
            <p className="quiz-count muted">
              {round.number} of {ROUND}
            </p>
          )}
        </div>
        <Neck
          marks={marks}
          strings={strings}
          position={all ? (from ? from : null) : first}
          span={all ? to - from + 1 : SPAN}
          frets={to}
          open={from === 0}
          label="note"
          nameOf={note => (asking ? '?' : round && !result ? round.question.name : plainNote(note))}
          roleOf={() => ''}
          {...(playing && !naming ? { tap } : {})}
        />
        {naming && playing && (
          <div className="quiz-notes" data-all={settings.accidentals} role="group" aria-label="Notes">
            {ANSWERS.map(
              (names, note) =>
                (settings.accidentals || names.length === 1) && (
                  <button key={note} type="button" className="button outline" onClick={() => name(note)}>
                    {names.join(' ')}
                  </button>
                ),
            )}
          </div>
        )}
        <div className="chord-actions">
          {!playing && (
            <button type="button" className="button primary" aria-label={result ? 'New round' : 'Start'} onClick={andGo(begin)}>
              {result ? 'New round' : 'Start'} <Key k="Space" />
            </button>
          )}
          {asking && (
            <button type="button" className="button outline" onClick={andGo(reveal)}>
              Show me
            </button>
          )}
          {round?.state === 'shown' && (
            <button type="button" className="button primary" aria-label="Next" onClick={andGo(next)}>
              Next <Key k="Space" />
            </button>
          )}
          {narrow && to - lowest >= SPAN && (
            <>
              <button type="button" className="button outline" disabled={first === lowest} onClick={() => setFirst(Math.max(lowest, first - MOVE))}>
                Lower frets
              </button>
              <button type="button" className="button outline" disabled={first === to - SPAN + 1} onClick={() => setFirst(Math.min(to - SPAN + 1, first + MOVE))}>
                Higher frets
              </button>
            </>
          )}
          {naming ? (
            <button type="button" className="button outline" disabled={midi.starting} onClick={midi.on ? midi.stop : () => void midi.start()}>
              {midi.on ? 'Stop MIDI' : 'Use MIDI keyboard'}
            </button>
          ) : (
            <button type="button" className="button outline" disabled={starting} onClick={mic ? stop : () => void start()}>
              {mic ? 'Stop microphone' : 'Use microphone'}
            </button>
          )}
          {!playing && (
            <button type="button" className="button outline" disabled={!Object.keys(weights).length} onClick={() => setForgetting(true)}>
              Forget progress
            </button>
          )}
          {playing && (
            <button type="button" className="button outline quiz-change" onClick={andGo(() => setRound(null))}>
              Change settings
            </button>
          )}
          {mic && <p className="muted">Any string with this exact pitch counts. Mute strings that still ring.</p>}
          {midi.on && <p className="muted">{midi.keyboards.length ? `Listening to ${midi.keyboards.join(', ')}` : 'No keyboard connected. Plug one in.'}</p>}
          {!naming && problem && (
            <div className="problem" role="alert">
              {MIC_PROBLEMS[problem]}
            </div>
          )}
          {naming && midi.problem && (
            <div className="problem" role="alert">
              {MIDI_PROBLEMS[midi.problem]}
            </div>
          )}
        </div>
      </main>
      {forgetting && (
        <ConfirmDialog
          title="Forget progress?"
          action="Forget"
          danger
          onClose={() => setForgetting(false)}
          onConfirm={() => {
            setSaved({ settings, weights: {} })
            setForgetting(false)
          }}
        >
          Every note will come up equally often again, in every tuning.
        </ConfirmDialog>
      )}
    </div>
  )
}
