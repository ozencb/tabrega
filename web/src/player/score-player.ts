import { AlphaTabApi, FileLoadError, NotationElement, PlayerMode, ScrollMode, model, type rendering } from '@coderline/alphatab'
import type { PlayerState } from '@tabrega/shared/api'
import { onThemeChange } from '../theme.ts'
import { heardNeck, neckStaff, type NeckView } from './neck-notes.ts'
import { barRange, exactRange, wholeSong, type BarRange } from './loop.ts'
import { sendPassSpeeds, type LoopRange } from './seamless-loop.ts'

export const HOLD_MS = 350
export const TAP_SLOP = 8
const NOTE_BAND_WIDTH = 18
/** alphaTab's synthesizer is quiet. This is as loud as it goes, and the bundled songs stay below full scale. */
const MASTER_VOLUME = 3
/** What stands above the first bar. The copyright line stays, as it is part of the attribution. */
const TITLE_ELEMENTS = (['ScoreTitle', 'ScoreSubTitle', 'ScoreArtist', 'ScoreAlbum', 'ScoreWords', 'ScoreMusic', 'ScoreWordsAndMusic', 'GuitarTuning'] as const).map(
  name => NotationElement[name],
)
/** Ticks in a quarter note. */
const QUARTER = 960

/** A place in the score. Strings count from 1, the highest. */
export interface Place {
  track: number
  staff: number
  bar: number
  voice: number
  beat: number
  string: number
}

export interface ScorePlayerEvents {
  ready: () => void
  playing: (playing: boolean) => void
  loop: (range: BarRange) => void
  passFinished: () => void
  /** The bar now being heard, or where the cursor is. */
  bar: (bar: number) => void
  /** The quarter note now being heard, or where the cursor is. Counts from 0 in each bar. */
  beat: (bar: number, beat: number) => void
  /** A click on the score. The string is known only on tab. */
  pick: (beat: model.Beat, string: number | null) => void
  /** The notes now being heard, or where the cursor is, are not the ones they were. Read them from `neck`. */
  neck: () => void
  error: (message: string) => void
}

function themeColors() {
  const probe = document.createElement('span')
  document.body.append(probe)
  const color = (name: string) => {
    probe.style.color = `var(${name})`
    return getComputedStyle(probe).color
  }
  const ink = color('--ink')
  const muted = color('--muted')
  probe.remove()
  return {
    staffLineColor: muted,
    barSeparatorColor: muted,
    barNumberColor: muted,
    mainGlyphColor: ink,
    secondaryGlyphColor: muted,
    scoreInfoColor: ink,
  }
}

// 190 mm, which fits A4 and US Letter inside 10 mm margins.
const PAPER_WIDTH = 718

/** Black on white, whatever the theme. */
const PAPER_COLORS = {
  staffLineColor: '#777777',
  barSeparatorColor: '#444444',
  barNumberColor: '#444444',
  mainGlyphColor: '#000000',
  secondaryGlyphColor: '#444444',
  scoreInfoColor: '#000000',
}

/** alphaTab prints "All Rights Reserved" under every copyright line, which is wrong for free music. */
function hideDefaultRights(score: model.Score): void {
  score.style ??= new model.ScoreStyle()
  const { headerAndFooter } = score.style
  const line = model.ScoreSubElement.CopyrightSecondLine
  if (!headerAndFooter.has(line)) headerAndFooter.set(line, new model.HeaderFooterStyle('', false))
}

/** The only code that talks to alphaTab's player. Setters can be called at any time and apply once it is ready. */
export class ScorePlayer {
  private readonly api: AlphaTabApi
  private readonly host: HTMLElement
  private readonly loopBands = document.createElement('div')
  private readonly noteBand = document.createElement('div')
  private readonly editCell = document.createElement('div')
  private readonly badBars = document.createElement('div')
  private place: Place | null = null
  private heardBar = 0
  private heardBeat = 0
  /** Where the cursor was just sent, until alphaTab reports being there. It answers late. */
  private soughtBar: number | null = null
  /** A bar to scroll to once the cursor is there. */
  private revealBar: number | null = null
  private markedBars: number[] = []
  /** Null without a shown track that has strings. */
  neck: NeckView | null = null
  /** What `neck` was made from, to make it again only when that changes. */
  private neckFrom: unknown[] = []
  private readonly listeners: { [E in keyof ScorePlayerEvents]: Set<ScorePlayerEvents[E]> } = {
    ready: new Set(),
    playing: new Set(),
    loop: new Set(),
    passFinished: new Set(),
    bar: new Set(),
    beat: new Set(),
    pick: new Set(),
    neck: new Set(),
    error: new Set(),
  }
  private readonly cleanup: (() => void)[] = []
  private endPrint = () => {}
  private ready = false
  private midiLoaded = false
  private loop: BarRange | null = null
  private passSpeeds: number[] | null = null
  private tracks: PlayerState['tracks'] = []
  private clickOnly = false
  private click = false
  private shownTracks = [0]
  private staff: PlayerState['staff'] = 'both'

  /**
   * With `ownSounds`, nothing can be played until `loadSounds` is called. Without
   * `titles`, the score starts with the music, for a page that names the song itself.
   */
  constructor(host: HTMLElement, scroller: HTMLElement, { ownSounds = false, titles = true }: { ownSounds?: boolean; titles?: boolean } = {}) {
    this.host = host
    this.loopBands.className = 'loop-bands'
    this.noteBand.className = 'note-band'
    this.editCell.className = 'edit-cell'
    this.badBars.className = 'bad-bars'
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.api = new AlphaTabApi(host, {
      core: { fontDirectory: '/font/' },
      display: { resources: themeColors(), scale: host.clientWidth < 600 ? 0.9 : 1.1 },
      ...(titles ? {} : { notation: { elements: new Map(TITLE_ELEMENTS.map(element => [element, false])) } }),
      player: {
        playerMode: PlayerMode.EnabledSynthesizer,
        soundFont: ownSounds ? null : '/soundfont/default.sf3',
        scrollElement: scroller,
        scrollMode: ScrollMode.Off,
        scrollOffsetY: -24,
        nativeBrowserSmoothScroll: !calm,
        ...(calm ? { scrollSpeed: 0 } : {}),
        // Selection is handled below: alphaTab's own cuts loops short and does not work with touch.
        enablePlaybackRangeSelection: false,
        enableSeekToClick: false,
      },
    })

    this.api.playerReady.on(() => {
      this.ready = true
      this.applyMix()
      this.applyLoop()
      this.loopBands.firstElementChild?.scrollIntoView({ block: 'nearest' })
      this.emit('ready')
    })
    this.api.midiLoaded.on(() => {
      this.midiLoaded = true
      this.applyLoop()
    })
    this.api.playerStateChanged.on(event => {
      const playing = event.state === 1
      this.soughtBar = null
      // Following the cursor all the time would scroll the title away as soon as a song opens.
      this.api.settings.player.scrollMode = playing ? ScrollMode.Continuous : ScrollMode.Off
      this.api.updateSettings()
      this.emit('playing', playing)
    })
    this.api.playerFinished.on(() => this.emit('passFinished'))
    this.api.postRenderFinished.on(() => {
      this.showLoop()
      this.showNote(this.api.tickPosition)
      this.showPlace(this.place)
      this.markBars(this.markedBars)
    })
    this.api.playerPositionChanged.on(event => this.showNote(event.currentTick))
    // alphaTab's message for a file that did not arrive is about addresses and servers.
    this.api.error.on(error => this.emit('error', error instanceof FileLoadError ? 'The sounds could not be loaded.' : error.message))

    this.cleanup.push(
      onThemeChange(() => {
        this.api.settings.fillFromJson({ display: { resources: themeColors() } })
        this.api.updateSettings()
        this.api.render()
      }),
      this.listenForSelection(host),
    )
  }

  on<E extends keyof ScorePlayerEvents>(event: E, listener: ScorePlayerEvents[E]): () => void {
    this.listeners[event].add(listener)
    return () => this.listeners[event].delete(listener)
  }

  private emit<E extends keyof ScorePlayerEvents>(event: E, ...args: Parameters<ScorePlayerEvents[E]>): void {
    for (const listener of this.listeners[event]) (listener as (...values: typeof args) => void)(...args)
  }

  showScore(score: model.Score): void {
    this.midiLoaded = false
    this.heardBar = 0
    this.heardBeat = 0
    hideDefaultRights(score)
    if (this.loop && this.loop.endBar >= score.masterBars.length) this.loop = null
    this.shownTracks = [...new Set(this.shownTracks.map(index => Math.min(index, score.tracks.length - 1)))]
    this.chooseStaffs(score)
    this.api.renderScore(score, this.shownTracks)
  }

  loadSounds(bytes: Uint8Array): void {
    this.api.loadSoundFont(bytes, false)
  }

  playPause(): void {
    this.api.playPause()
  }

  play(): void {
    this.api.play()
  }

  pause(): void {
    this.api.pause()
  }

  /** Starts at a beat, or as close to it as the loop allows. */
  playFrom(place: Place): void {
    const beat = this.beatAt(place)
    if (beat && this.api.tickCache) this.seek(this.api.tickCache.getBeatStart(beat))
    this.api.play()
  }

  /** Outlines a string of a beat for editing, or the whole beat where there is no tab. */
  showPlace(place: Place | null): void {
    this.place = place
    const beat = place && this.beatAt(place)
    const staves = place ? this.staffBounds(place.bar, place.track, place.staff) : []
    const bar = staves.at(-1)
    const x = beat && bar?.beats.find(bounds => bounds.beat === beat)?.onNotesX
    if (!place || !beat || !bar || typeof x !== 'number') {
      this.editCell.remove()
      return
    }
    const { y, h } = bar.visualBounds
    const strings = this.hasTab(beat.voice.bar.staff) ? beat.voice.bar.staff.tuning.length : 0
    const gap = strings > 1 ? h / (strings - 1) : h
    const width = 22
    Object.assign(this.editCell.style, {
      width: `${width}px`,
      height: `${strings ? gap : h + 24}px`,
      transform: `translate(${x - width / 2}px, ${strings ? y + (place.string - 1.5) * gap : y - 12}px)`,
    })
    if (this.editCell.parentElement !== this.host) this.host.append(this.editCell)
  }

  revealPlace(): void {
    this.editCell.scrollIntoView({ block: 'nearest' })
  }

  /** Tints bars that are too long or too short. */
  markBars(bars: number[]): void {
    this.markedBars = bars
    this.badBars.replaceChildren(...this.barBlocks(index => bars.includes(index)))
    if (this.badBars.parentElement !== this.host) this.host.prepend(this.badBars)
  }

  private beatAt({ track, staff, bar, voice, beat }: Place): model.Beat | undefined {
    return this.api.score?.tracks[track]?.staves[staff]?.bars[bar]?.voices[voice]?.beats[beat]
  }

  private staffBounds(bar: number, track: number, staff: number): rendering.BarBounds[] {
    const master = this.api.boundsLookup?.staffSystems.flatMap(system => system.bars).find(bounds => bounds.index === bar)
    return (
      master?.bars.filter(bounds => {
        const own = bounds.beats[0]?.beat.voice.bar.staff
        return own?.track.index === track && own.index === staff
      }) ?? []
    )
  }

  private hasTab(staff: model.Staff): boolean {
    return staff.isStringed && !staff.isPercussion && this.staff !== 'notes'
  }

  /** Moves the cursor to the start of a bar, or as close to it as the loop allows. */
  seekBar(bar: number): void {
    const { score, tickCache } = this.api
    const master = score?.masterBars[Math.min(Math.max(bar, 0), score.masterBars.length - 1)]
    if (!master || !tickCache) return
    // While playing, alphaTab follows the cursor itself.
    this.seek(tickCache.getMasterBarStart(master), this.api.playerState !== 1)
  }

  get currentBar(): number {
    return this.soughtBar ?? this.barAtTick(this.api.tickPosition) ?? 0
  }

  private barAtTick(tick: number): number | undefined {
    return this.api.tickCache?.findBeat(new Set(this.shownTracks), tick)?.beat.voice.bar.index
  }

  private heard(bar: number, tick: number): void {
    const { score, tickCache } = this.api
    const master = score?.masterBars[bar]
    const beat = master && tickCache ? Math.max(0, Math.floor((tick - tickCache.getMasterBarStart(master)) / QUARTER)) : 0
    const moved = bar !== this.heardBar
    if (!moved && beat === this.heardBeat) return
    this.heardBar = bar
    this.heardBeat = beat
    if (moved) this.emit('bar', bar)
    this.emit('beat', bar, beat)
  }

  setSpeed(percent: number): void {
    this.api.playbackSpeed = percent / 100
  }

  /** Repeats the loop, or the whole song without one, at a planned speed for each pass. The last speed holds. */
  startPasses(percents: number[]): void {
    this.passSpeeds = percents.map(percent => percent / 100)
    this.setSpeed(percents[0] ?? 100)
    this.applyLoop()
    this.api.play()
  }

  stopPasses(): void {
    this.passSpeeds = null
    this.applyLoop()
  }

  setLoop(range: BarRange | null): void {
    this.loop = range
    this.applyLoop()
  }

  setClick(on: boolean): void {
    this.click = on
    this.applyMix()
  }

  setClickOnly(on: boolean): void {
    this.clickOnly = on
    this.applyMix()
  }

  setCountIn(on: boolean): void {
    this.api.countInVolume = on ? 1 : 0
  }

  setTracks(tracks: PlayerState['tracks']): void {
    this.tracks = tracks
    this.applyMix()
  }

  showTracks(indices: number[]): void {
    this.shownTracks = indices
    this.redraw()
  }

  setStaff(staff: PlayerState['staff']): void {
    this.staff = staff
    this.redraw()
  }

  /**
   * Draws the shown tracks again for paper, then opens the print dialog. alphaTab's
   * own print() is not used: it needs a popup window, and keeps the theme's colors.
   */
  print(): void {
    const { score } = this.api
    if (!score) return
    this.endPrint()
    const sheet = document.createElement('div')
    sheet.className = 'print-sheet'
    sheet.style.width = `${PAPER_WIDTH}px`
    document.body.append(sheet)
    const paper = new AlphaTabApi(sheet, {
      core: { fontDirectory: '/font/', enableLazyLoading: false },
      display: { resources: PAPER_COLORS, scale: 0.8, stretchForce: 0.8 },
      player: { playerMode: PlayerMode.Disabled },
    })
    const title = document.title
    let frame = 0
    // Not `afterprint`: some phone browsers send it while the page is still being read. Anyone
    // who can touch the page or press a key again is done with the dialog.
    const over = ['pointerdown', 'keydown']
    const end = () => {
      this.endPrint = () => {}
      for (const event of over) removeEventListener(event, end, true)
      cancelAnimationFrame(frame)
      document.title = title
      paper.destroy()
      sheet.remove()
    }
    this.endPrint = end
    paper.postRenderFinished.on(() => {
      if (frame) return
      // The drawing reaches the page a frame later.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          // Browsers suggest the page title as the name of a PDF.
          document.title = score.artist ? `${score.title} - ${score.artist}` : score.title
          for (const event of over) addEventListener(event, end, true)
          window.print()
        })
      })
    })
    paper.error.on(error => {
      end()
      this.emit('error', error.message)
    })
    paper.renderScore(score, this.shownTracks)
  }

  destroy(): void {
    this.endPrint()
    this.cleanup.forEach(run => run())
    this.api.destroy()
  }

  private redraw(): void {
    const { score } = this.api
    if (!score) return
    const tracks = this.shownTracks.flatMap(index => score.tracks[index] ?? [])
    if (!tracks.length) return
    this.chooseStaffs(score)
    this.api.renderTracks(tracks)
  }

  /**
   * Set on each staff, as one profile for the whole score would hide drums among
   * tabbed tracks. Drums and instruments without strings have no tab.
   */
  private chooseStaffs(score: model.Score): void {
    for (const staff of score.tracks.flatMap(track => track.staves)) {
      if (!staff.isStringed || staff.isPercussion) continue
      staff.showTablature = this.staff !== 'notes'
      staff.showStandardNotation = this.staff !== 'tab'
    }
  }

  private applyMix(): void {
    this.api.masterVolume = MASTER_VOLUME
    this.api.metronomeVolume = this.click || this.clickOnly ? 1 : 0
    if (!this.ready) return
    this.api.score?.tracks.forEach((track, index) => {
      const { mute = false, solo = false, volume = 100 } = this.tracks[index] ?? {}
      this.api.changeTrackMute([track], mute || this.clickOnly)
      this.api.changeTrackSolo([track], solo && !this.clickOnly)
      this.api.changeTrackVolume([track], volume / 100)
    })
  }

  private applyLoop(): void {
    const { score, tickCache } = this.api
    if (!this.ready || !this.midiLoaded || !score || !tickCache) return
    let range: LoopRange | null = this.loop && exactRange(tickCache, score, this.loop)
    // Bars that are never played, such as after a jump, have no place in time to loop.
    if (range && range.endTick <= range.startTick) range = null
    if (!range && this.passSpeeds) range = wholeSong(tickCache)
    if (range && this.passSpeeds) range.passSpeeds = this.passSpeeds
    this.api.playbackRange = range
    this.api.isLooping = range !== null
    // alphaTab passes on only where a range starts and ends.
    sendPassSpeeds((this.api.player as unknown as { instance: unknown }).instance, range?.passSpeeds ?? null)
    this.showLoop()
  }

  /**
   * Marks the note being heard. alphaTab's own cursor slides on towards the next
   * note, and is drawn several frames late.
   */
  private showNote(tick: number): void {
    const beat = this.api.tickCache?.findBeat(new Set(this.shownTracks), tick)?.beat ?? this.firstBeat()
    const index = beat?.voice.bar.index
    if (index === this.soughtBar) this.soughtBar = null
    if (index !== undefined && this.soughtBar === null) this.heard(index, tick)
    this.showNeck(tick)
    const bounds = beat && this.api.boundsLookup?.findBeat(beat)
    if (!bounds) return
    const bar = bounds.barBounds.masterBarBounds.visualBounds
    Object.assign(this.noteBand.style, {
      width: `${NOTE_BAND_WIDTH}px`,
      height: `${bar.h}px`,
      transform: `translate(${bounds.onNotesX - NOTE_BAND_WIDTH / 2}px, ${bar.y}px)`,
    })
    if (this.noteBand.parentElement !== this.host) this.host.prepend(this.noteBand)
    if (index !== undefined && index === this.revealBar) {
      this.revealBar = null
      this.noteBand.scrollIntoView({ block: 'nearest' })
    }
  }

  /** Finds the notes from the same tick as the highlight, so the two agree. */
  private showNeck(tick: number): void {
    const { score, tickCache } = this.api
    if (!score) return
    const staff = neckStaff(score, this.shownTracks)
    // A slice of time in which every voice of the track stays as it is.
    const slice = staff && tickCache?.findBeat(new Set([staff.track.index]), tick)?.beatLookup
    if (this.neckFrom[0] === staff && this.neckFrom[1] === slice) return
    this.neckFrom = [staff, slice]
    const beats = slice?.highlightedBeats.map(item => item.beat).filter(beat => beat.voice.bar.staff === staff)
    const neck = staff ? heardNeck(staff, beats ?? []) : null
    if (JSON.stringify(neck) === JSON.stringify(this.neck)) return
    this.neck = neck
    this.emit('neck')
  }

  private firstBeat(): model.Beat | undefined {
    return this.api.score?.tracks[this.shownTracks[0]!]?.staves[0]?.bars[0]?.voices[0]?.beats[0]
  }

  /** Draws the loop itself, because alphaTab shows nothing for a bar with a single note. */
  private showLoop(range: BarRange | null = this.loop): void {
    this.loopBands.replaceChildren(...(range ? this.barBlocks(index => index >= range.startBar && index <= range.endBar) : []))
    if (this.loopBands.parentElement !== this.host) this.host.prepend(this.loopBands)
  }

  /** Boxes over the chosen bars, joined where they are next to each other. */
  private barBlocks(isChosen: (bar: number) => boolean): HTMLElement[] {
    return (this.api.boundsLookup?.staffSystems ?? []).flatMap(system => {
      const runs: { x: number; y: number; end: number; h: number }[] = []
      let joined = false
      for (const { index, realBounds } of system.bars) {
        const chosen = isChosen(index)
        const last = runs.at(-1)
        if (chosen && joined && last) last.end = realBounds.x + realBounds.w
        else if (chosen) runs.push({ x: realBounds.x, y: realBounds.y, end: realBounds.x + realBounds.w, h: realBounds.h })
        joined = chosen
      }
      return runs.map(run => {
        const block = document.createElement('div')
        Object.assign(block.style, { left: `${run.x}px`, top: `${run.y}px`, width: `${run.end - run.x}px`, height: `${run.h}px` })
        return block
      })
    })
  }

  /** Drag to loop with a mouse. With touch, dragging scrolls, so hold first. A click or tap moves the cursor. */
  private listenForSelection(host: HTMLElement): () => void {
    let start: { beat: model.Beat; bar: number; tick: number; x: number; y: number } | null = null
    let end = 0
    let selecting = false
    let hold = 0

    const beatAt = (event: PointerEvent) => {
      const box = host.getBoundingClientRect()
      return this.api.boundsLookup?.getBeatAtPos(event.clientX - box.left, event.clientY - box.top) ?? null
    }
    const reset = () => {
      clearTimeout(hold)
      start = null
      selecting = false
    }
    const down = (event: PointerEvent) => {
      const beat = event.button === 0 && beatAt(event)
      if (!beat) return
      const { bar } = beat.voice
      start = { beat, bar: bar.index, tick: this.api.tickCache?.getBeatStart(beat) ?? 0, x: event.clientX, y: event.clientY }
      end = bar.index
      if (event.pointerType === 'touch') {
        hold = window.setTimeout(() => {
          selecting = true
          this.showLoop(barRange(end, end))
          navigator.vibrate?.(10)
        }, HOLD_MS)
      }
    }
    const move = (event: PointerEvent) => {
      if (!start) return
      const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y) > TAP_SLOP
      if (!selecting) {
        if (!moved) return
        if (event.pointerType === 'touch') return reset()
        selecting = true
      }
      const beat = beatAt(event)
      if (beat) end = beat.voice.bar.index
      this.showLoop(barRange(start.bar, end))
    }
    const up = (event: PointerEvent) => {
      if (!start) return
      const { bar, tick, beat } = start
      const wasSelecting = selecting
      reset()
      if (wasSelecting && (event.pointerType === 'touch' || bar !== end)) {
        this.emit('loop', barRange(bar, end))
      } else {
        this.showLoop()
        this.seek(tick)
        this.emit('pick', beat, this.stringAt(beat, event.clientY - host.getBoundingClientRect().top))
      }
    }
    const cancel = () => {
      reset()
      this.showLoop()
    }
    // Scrolling must stay possible until the hold is recognized, and stop after it.
    const touchMove = (event: TouchEvent) => selecting && event.preventDefault()
    const menu = (event: Event) => (selecting || start) && event.preventDefault()

    host.addEventListener('pointerdown', down)
    host.addEventListener('touchmove', touchMove, { passive: false })
    host.addEventListener('contextmenu', menu)
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', cancel)
    return () => {
      reset()
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', cancel)
    }
  }

  private stringAt(beat: model.Beat, y: number): number | null {
    const { staff, index } = beat.voice.bar
    const bounds = this.staffBounds(index, staff.track.index, staff.index).at(-1)?.visualBounds
    const strings = staff.tuning.length
    if (!bounds || !this.hasTab(staff) || strings < 2) return null
    const string = Math.round(((y - bounds.y) / bounds.h) * (strings - 1)) + 1
    return string >= 0 && string <= strings + 1 ? Math.min(Math.max(string, 1), strings) : null
  }

  private seek(tick: number, reveal = false): void {
    const range = this.api.playbackRange
    const target = range ? Math.min(Math.max(tick, range.startTick), range.endTick - 1) : tick
    this.soughtBar = this.barAtTick(target) ?? null
    if (this.soughtBar !== null) this.heard(this.soughtBar, target)
    // Set first, as alphaTab can report the new position at once.
    if (reveal) this.revealBar = this.soughtBar
    this.api.tickPosition = target
  }
}
