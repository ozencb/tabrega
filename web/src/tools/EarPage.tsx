import './tools.css'
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { pitch, TUNINGS } from '../editor/tunings.ts'
import { Neck, type NeckTap } from '../jam/Neck.tsx'
import type { Mark } from '../jam/neck.ts'
import { useKeys } from '../keys.ts'
import { useWakeLock } from '../player/wake-lock.ts'
import { ConfirmDialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Key } from '../ui/Key.tsx'
import { usePopups } from '../ui/popups.tsx'
import { plainNote } from './chords.ts'
import { readEar, type SavedEar } from './ear-settings.ts'
import { compareTex, questionTex } from './ear-sound.ts'
import {
  answersOf, inWords, LEVELS, makeQuestion, mixUps, PHRASE_FRETS, PhraseCheck, weightName,
  type Direction, type EarQuestion, type EarSettings, type Exercise, type MixUp,
} from './ear.ts'
import { keepFocus, letGo } from './focus.ts'
import { useMic } from './mic.ts'
import { useMidi } from './midi.ts'
import { isNarrow, watchWidth } from './narrow.ts'
import { MIC_PROBLEMS, MIDI_PROBLEMS } from './problems.ts'
import { advance, answer, FIRST_WEIGHT, nextWeight, ROUND, showAnswer, startRound, type Round } from './quiz.ts'
import { stringNames } from './tuning.ts'
import { useNotes } from './useNotes.ts'
import { useStrum } from './useStrum.ts'

const KEY = 'tabrega-ear'
const NEXT_MS = 1000
const SPAN = 5
const MOVE = 3
const LAST_FIRST = PHRASE_FRETS - SPAN + 1

const EXERCISES: { id: Exercise; name: string; asks: string }[] = [
  { id: 'intervals', name: 'Intervals', asks: 'What interval is this?' },
  { id: 'chords', name: 'Chords', asks: 'What chord is this?' },
  { id: 'phrases', name: 'Play it back', asks: 'Play it back.' },
]
const DIRECTIONS: { id: Direction; name: string }[] = [
  { id: 'up', name: 'Up' },
  { id: 'down', name: 'Down' },
  { id: 'together', name: 'Together' },
  { id: 'mix', name: 'Mix' },
]

function saved(): SavedEar {
  try {
    return readEar(localStorage.getItem(KEY))
  } catch {
    return readEar(null)
  }
}

function watchVisible(changed: () => void): () => void {
  document.addEventListener('visibilitychange', changed)
  return () => document.removeEventListener('visibilitychange', changed)
}

/** Such as "a major 3rd" or "m7". */
function named(name: string): string {
  const words = inWords(name)
  return words === name ? name : `${words === 'octave' ? 'an' : 'a'} ${words}`
}

/** Where a note is played: at its lowest fret. */
function placeOf(strings: number[], note: number): { string: number; fret: number } {
  const places = strings.map((open, index) => ({ string: index + 1, fret: note - open })).filter(({ fret }) => fret >= 0)
  return places.reduce((best, place) => (place.fret < best.fret ? place : best))
}

export function EarPage() {
  const navigate = useNavigate()
  const { openSettings } = usePopups()
  const [{ settings, weights }, setSaved] = useState(saved)
  const { exercise } = settings
  const strings = useMemo(() => TUNINGS.find(([name]) => name === settings.tuning)![1].map(pitch), [settings.tuning])
  const [round, setRound] = useState<Round<EarQuestion> | null>(null)
  const [wrongs, setWrongs] = useState<MixUp[]>([])
  const [message, setMessage] = useState('')
  const [tries, setTries] = useState(0)
  const said = useRef<HTMLDivElement>(null)
  const [forgetting, setForgetting] = useState(false)
  const { host, loading, sounding, strum, stop: silence } = useStrum()
  const { mic, starting, problem, start, stop: stopMic } = useMic()
  useWakeLock(mic !== null)
  const narrow = useSyncExternalStore(watchWidth, isNarrow)
  const [first, setFirst] = useState(1)
  const check = useRef(new PhraseCheck([]))
  /** How many notes of the phrase are found. */
  const [found, setFound] = useState(0)
  const visible = useSyncExternalStore(watchVisible, () => document.visibilityState !== 'hidden')

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ settings, weights }))
    } catch {
      // They still apply until the page is closed.
    }
  }, [settings, weights])

  const asking = round?.state === 'asking'
  const playing = round !== null && round.state !== 'done'
  const say = (text: string) => {
    setMessage(text)
    setTries(tries + 1)
  }
  const end = () => {
    silence()
    setRound(null)
  }
  const change = (part: Partial<EarSettings>) => {
    setSaved({ settings: { ...settings, ...part }, weights })
    end()
  }
  const setExercise = (exercise: Exercise) => {
    stopMic()
    midi.stop()
    change({ exercise })
  }
  const make = () => makeQuestion(settings, weights, Math.random)
  /** Starts a phrase over, and moves to its first note if only a part of the neck fits. */
  const prepare = (question: EarQuestion) => {
    if (question.kind !== 'phrases') return
    check.current = new PhraseCheck(question.notes)
    setFound(0)
    const { fret } = placeOf(strings, question.notes[0]!)
    if (fret > 0 && (fret < first || fret >= first + SPAN)) setFirst(Math.min(Math.max(1, fret - 2), LAST_FIRST))
  }
  const play = (question: EarQuestion) => void strum(questionTex(question, strings))

  /** Whoever hears a phrase again plays it from the start. */
  const again = (question: EarQuestion) => {
    if (question.kind === 'phrases') setMessage('')
    prepare(question)
    play(question)
  }

  const begin = () => {
    const question = make()
    setWrongs([])
    setMessage('')
    setRound(startRound(question, performance.now()))
    prepare(question)
    play(question)
  }
  const next = () => {
    if (!round) return
    const asked = advance(round, make(), performance.now())
    setMessage('')
    setRound(asked)
    if (asked.state !== 'asking') return silence()
    prepare(asked.question)
    play(asked.question)
  }
  /** Takes over the round, and learns from a question that is over. */
  const settle = (after: Round<EarQuestion>) => {
    setRound(after)
    const result = after.results.at(-1)
    const key = result && weightName(result.question)
    if (!result || !key || after.results.length === round?.results.length) return
    setSaved({ settings, weights: { ...weights, [key]: nextWeight(weights[key] ?? FIRST_WEIGHT, result.missed, 0) } })
  }
  const choose = (name: string) => {
    if (!round || !asking || round.question.kind === 'phrases') return
    const { question } = round
    const right = name === question.answer
    if (right) {
      say(`Right, it is ${named(name)}.`)
      silence()
    } else {
      say(`Not ${named(name)}. Try again.`)
      setWrongs([...wrongs, { asked: question.answer, taken: name }])
      void strum(compareTex(question, name))
    }
    settle(answer(round, right, performance.now()))
  }
  const reveal = () => {
    if (!round || !asking) return
    const { question } = round
    say(`It is ${question.kind === 'phrases' ? question.notes.map(note => plainNote(note % 12)).join(', ') : named(question.answer)}.`)
    settle(showAnswer(round, performance.now()))
    play(round.question)
  }

  const hear = (note: number) => {
    if (!round || !asking || round.question.kind !== 'phrases') return
    const { notes } = round.question
    const begun = check.current.count > 0
    const heard = check.current.add(note)
    setFound(check.current.count)
    if (heard === 'wrong' && !begun) {
      // It was given, and the microphone may have missed it if it came too soon.
      say(`That is ${plainNote(note % 12)}. It starts on ${plainNote(notes[0]! % 12)}.`)
      return silence()
    }
    if (heard === 'wrong') {
      say(`That is ${plainNote(note % 12)}. Start again from ${plainNote(notes[0]! % 12)}.`)
      play(round.question)
    } else {
      say(heard === 'done' ? 'Right' : `${check.current.count} of ${notes.length}`)
      silence()
    }
    if (heard !== 'more') settle(answer(round, heard === 'done', performance.now()))
  }
  // The microphone would hear the app itself.
  useNotes(mic, sounding, hear)
  const midi = useMidi((_, pressed) => hear(pressed))

  /** For buttons that go when pressed, which would send the keyboard back to the top of the page. */
  const andGo = (press: () => void) => (event: MouseEvent) => {
    if (document.activeElement === event.currentTarget) said.current?.focus()
    press()
  }

  const goOn = useEffectEvent(next)
  const waits = round?.state === 'right' && visible
  useEffect(() => {
    if (!waits) return
    const timer = setTimeout(() => goOn(), NEXT_MS)
    return () => clearTimeout(timer)
  }, [waits])

  useKeys({
    Escape: () => void navigate('/tools'),
    Space: () => {
      if (!playing) begin()
      else if (round.state === 'shown') next()
      else if (asking) again(round.question)
    },
  })

  const phrases = exercise === 'phrases'
  const phrase = round?.question.kind === 'phrases' && playing ? round.question.notes : []
  const marks = (asking ? phrase.slice(0, Math.max(1, found)) : phrase).map((note): Mark => ({ ...placeOf(strings, note), note: note % 12, kind: 'heard', coming: false }))
  const labels = stringNames(strings).map(name => name.replace(/\d/, '').replace('b', '♭').replace('#', '♯'))
  const tap: NeckTap = {
    onTap: (string, fret) => hear(strings[string - 1]! + fret),
    nameOf: (string, fret) => `String ${string} (${labels[string - 1]}), ${fret ? `fret ${fret}` : 'open'}`,
  }
  const result = round?.state === 'done' ? { right: round.results.filter(({ missed }) => !missed).length, lines: mixUps(wrongs) } : null
  return (
    <div className="page">
      <header className="topbar">
        <Link className="button" to="/tools" aria-label="Back to tools" title="Back to tools">
          <Icon name="back" />
        </Link>
        <h1 className="grow">Ear training</h1>
        <IconButton icon="settings" label="Settings" onClick={openSettings} />
      </header>
      <main className="tools quiz ear" data-playing={playing} onMouseDown={keepFocus}>
        <div className="chord-modes" role="group" aria-label="Exercise">
          {EXERCISES.map(({ id, name }) => (
            <button key={id} type="button" className="button outline" aria-pressed={id === exercise} onClick={() => id !== exercise && setExercise(id)}>
              {name}
            </button>
          ))}
        </div>
        <div className="quiz-choices">
          <label className="field">
            <span>Level</span>
            <select
              value={settings.levels[exercise]}
              onChange={event => {
                change({ levels: { ...settings.levels, [exercise]: Number(event.target.value) } })
                letGo(event.target)
              }}
            >
              {LEVELS[exercise].map((_, index) => (
                <option key={index}>{index + 1}</option>
              ))}
            </select>
          </label>
          {exercise === 'intervals' && (
            <label className="field">
              <span>Direction</span>
              <select
                value={settings.direction}
                onChange={event => {
                  change({ direction: event.target.value as Direction })
                  letGo(event.target)
                }}
              >
                {DIRECTIONS.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {phrases && (
            <label className="field">
              <span>Tuning</span>
              <select
                value={settings.tuning}
                onChange={event => {
                  change({ tuning: event.target.value })
                  letGo(event.target)
                }}
              >
                {TUNINGS.map(([name]) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="quiz-question">
          <div ref={said} role="status" tabIndex={-1}>
            {result ? (
              <>
                <h2>
                  {result.right} of {ROUND}
                </h2>
                {result.lines.length > 0 && (
                  <ul>
                    {result.lines.map(line => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </>
            ) : round ? (
              <>
                <h2>
                  {EXERCISES.find(({ id }) => id === exercise)!.asks}
                  {phrases && ` It starts on ${plainNote(phrase[0]! % 12)}.`}
                </h2>
                {/* A new element each time, or screen readers would not say the same thing twice. */}
                <p key={tries}>{message}</p>
              </>
            ) : (
              <p className="muted">{phrases ? `${ROUND} phrases to play back, in any octave.` : `${ROUND} sounds to recognize. The ones you miss come up more often.`}</p>
            )}
          </div>
          {playing && (
            <p className="quiz-count muted">
              {round.number} of {ROUND}
            </p>
          )}
        </div>
        {phrases && (
          <Neck
            marks={marks}
            strings={strings}
            position={narrow ? first : null}
            span={SPAN}
            frets={PHRASE_FRETS}
            open
            label="note"
            nameOf={note => (asking ? plainNote(note) : `${phrase.findIndex(other => other % 12 === note) + 1}`)}
            roleOf={() => ''}
            {...(playing ? { tap } : {})}
          />
        )}
        {playing && !phrases && (
          <div className="ear-answers" role="group" aria-label="Answers">
            {answersOf(settings).map(name => (
              <button key={name} type="button" className="button outline" onClick={() => choose(name)}>
                {name}
              </button>
            ))}
          </div>
        )}
        <div className="chord-actions">
          {!playing && (
            <button type="button" className="button primary" aria-label={result ? 'New round' : 'Start'} onClick={andGo(begin)}>
              {result ? 'New round' : 'Start'} <Key k="Space" />
            </button>
          )}
          {asking && (
            <>
              <button type="button" className="button primary" aria-label="Play again" onClick={() => again(round.question)}>
                <Icon name="play" />
                {loading ? 'Loading…' : 'Play again'} <Key k="Space" />
              </button>
              <button type="button" className="button outline" onClick={andGo(reveal)}>
                Show me
              </button>
            </>
          )}
          {round?.state === 'shown' && (
            <button type="button" className="button primary" aria-label="Next" onClick={andGo(next)}>
              Next <Key k="Space" />
            </button>
          )}
          {phrases && (
            <>
              {narrow && (
                <>
                  <button type="button" className="button outline" disabled={first === 1} onClick={() => setFirst(Math.max(1, first - MOVE))}>
                    Lower frets
                  </button>
                  <button type="button" className="button outline" disabled={first === LAST_FIRST} onClick={() => setFirst(Math.min(LAST_FIRST, first + MOVE))}>
                    Higher frets
                  </button>
                </>
              )}
              <button type="button" className="button outline" disabled={starting} onClick={mic ? stopMic : () => void start()}>
                {mic ? 'Stop microphone' : 'Use microphone'}
              </button>
              <button type="button" className="button outline" disabled={midi.starting} onClick={midi.on ? midi.stop : () => void midi.start()}>
                {midi.on ? 'Stop MIDI' : 'Use MIDI keyboard'}
              </button>
            </>
          )}
          {!playing && !phrases && (
            <button type="button" className="button outline" disabled={!Object.keys(weights).length} onClick={() => setForgetting(true)}>
              Forget progress
            </button>
          )}
          {playing && (
            <button type="button" className="button outline quiz-change" onClick={andGo(end)}>
              Change settings
            </button>
          )}
          {mic && <p className="muted">{sounding ? 'Wait for the phrase to end.' : 'Listening. Mute strings that still ring.'}</p>}
          {midi.on && <p className="muted">{midi.keyboards.length ? `Listening to ${midi.keyboards.join(', ')}` : 'No keyboard connected. Plug one in.'}</p>}
          {phrases && problem && (
            <div className="problem" role="alert">
              {MIC_PROBLEMS[problem]}
            </div>
          )}
          {phrases && midi.problem && (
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
          Every interval and chord will come up equally often again.
        </ConfirmDialog>
      )}
      {/* alphaTab draws the bar it plays. It is of no use here, and has to have a size. */}
      <div className="offscreen-score" aria-hidden="true">
        <div ref={host} />
      </div>
    </div>
  )
}
