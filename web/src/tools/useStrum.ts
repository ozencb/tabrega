import { useCallback, useEffect, useRef, useState } from 'react'
import type { parseTex } from '../player/parse-song.ts'
import type { ScorePlayer } from '../player/score-player.ts'
import { useToast } from '../ui/Toast.tsx'

/** Plays one bar of alphaTex at a time. The player and its sounds are large, so they load with the first one. */
export function useStrum() {
  const toast = useToast()
  const host = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(false)
  /** From when a sound is asked for until its last bar has ended. */
  const [sounding, setSounding] = useState(false)
  const player = useRef<ScorePlayer | null>(null)
  /** What to play as soon as that is possible. */
  const wanted = useRef<string | null>(null)
  const shown = useRef<string | null>(null)
  const ready = useRef(false)
  const opening = useRef(false)
  const parse = useRef<typeof parseTex | null>(null)
  const gone = useRef(false)

  const close = useCallback(() => {
    player.current?.destroy()
    player.current = null
    wanted.current = null
    shown.current = null
    ready.current = false
  }, [])
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      close()
    }
  }, [close])

  const strum = async (text: string) => {
    wanted.current = text
    setSounding(true)
    if (ready.current && shown.current === text) {
      wanted.current = null
      player.current!.pause()
      player.current!.seekBar(0)
      return player.current!.play()
    }
    const fail = (message: string) => {
      close()
      setLoading(false)
      setSounding(false)
      toast(message || 'The sounds could not be loaded.')
    }
    if (!player.current) {
      if (opening.current) return
      opening.current = true
      setLoading(true)
      try {
        const [{ ScorePlayer }, song] = await Promise.all([import('../player/score-player.ts'), import('../player/parse-song.ts')])
        parse.current = song.parseTex
        if (gone.current) return
        const next = new ScorePlayer(host.current!, host.current!)
        next.on('ready', () => {
          ready.current = true
          setLoading(false)
          if (wanted.current === null) return
          wanted.current = null
          next.play()
        })
        next.on('passFinished', () => setSounding(false))
        next.on('error', fail)
        player.current = next
      } catch {
        if (!gone.current) fail('')
        return
      } finally {
        opening.current = false
      }
    }
    // Another one may have been asked for since.
    const latest = wanted.current
    // Stopped before there was anything to wait for.
    if (latest === null && shown.current === null) setLoading(false)
    if (latest === null || latest === shown.current || !player.current) return
    const parsed = parse.current!(latest)
    if ('errors' in parsed) return
    shown.current = latest
    ready.current = false
    player.current.showScore(parsed.score)
  }

  const stop = useCallback(() => {
    wanted.current = null
    player.current?.pause()
    setSounding(false)
  }, [])

  return { host, loading, sounding, strum, stop }
}
