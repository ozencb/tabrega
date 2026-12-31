import './tools.css'
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { pitch, TUNINGS } from '../editor/tunings.ts'
import { useKeys } from '../keys.ts'
import { ConfirmDialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Key } from '../ui/Key.tsx'
import { usePopups } from '../ui/popups.tsx'
import { readEar, type SavedEar } from './ear-settings.ts'
import { compareTex, questionTex } from './ear-sound.ts'
import { answersOf, inWords, LEVELS, makeQuestion, mixUps, weightName, type Direction, type EarQuestion, type EarSettings, type Exercise, type MixUp } from './ear.ts'
import { keepFocus, letGo } from './focus.ts'
import { advance, answer, FIRST_WEIGHT, nextWeight, ROUND, showAnswer, startRound, type Round } from './quiz.ts'
import { useStrum } from './useStrum.ts'

const KEY = 'tabrega-ear'
const NEXT_MS = 1000

const EXERCISES: { id: Exercise; name: string; asks: string }[] = [
  { id: 'intervals', name: 'Intervals', asks: 'What interval is this?' },
  { id: 'chords', name: 'Chords', asks: 'What chord is this?' },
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
  const { host, loading, strum, stop: silence } = useStrum()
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
  const make = () => makeQuestion(settings, weights, Math.random)
  const play = (question: EarQuestion) => void strum(questionTex(question, strings))

  const begin = () => {
    const question = make()
    setWrongs([])
    setMessage('')
    setRound(startRound(question, performance.now()))
    play(question)
  }
  const next = () => {
    if (!round) return
    const asked = advance(round, make(), performance.now())
    setMessage('')
    setRound(asked)
    if (asked.state === 'asking') play(asked.question)
    else silence()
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
    if (round.question.kind !== 'phrases') say(`It is ${named(round.question.answer)}.`)
    settle(showAnswer(round, performance.now()))
    play(round.question)
  }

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
      else if (asking) play(round.question)
    },
  })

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
            <button key={id} type="button" className="button outline" aria-pressed={id === exercise} onClick={() => id !== exercise && change({ exercise: id })}>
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
                <h2>{EXERCISES.find(({ id }) => id === exercise)!.asks}</h2>
                {/* A new element each time, or screen readers would not say the same thing twice. */}
                <p key={tries}>{message}</p>
              </>
            ) : (
              <p className="muted">{ROUND} sounds to recognize. The ones you miss come up more often.</p>
            )}
          </div>
          {playing && (
            <p className="quiz-count muted">
              {round.number} of {ROUND}
            </p>
          )}
        </div>
        {playing && (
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
              <button type="button" className="button primary" aria-label="Play again" onClick={() => play(round.question)}>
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
          {!playing && (
            <button type="button" className="button outline" disabled={!Object.keys(weights).length} onClick={() => setForgetting(true)}>
              Forget progress
            </button>
          )}
          {playing && (
            <button type="button" className="button outline quiz-change" onClick={andGo(end)}>
              Change settings
            </button>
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
