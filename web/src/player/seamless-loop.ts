/**
 * alphaTab 1.9.0 rewinds a loop only after its last sample was heard, and then
 * asks for new sound. That leaves a gap of 12 ms or more before every pass, and
 * far more when the page is busy. This rewinds while the sound is prepared, so
 * the next pass is already waiting when the current one ends.
 *
 * It runs in alphaTab's audio worker (see vite.config.ts) and relies on private
 * parts of alphaTab, which is why alphaTab is pinned to an exact version.
 * web/test/metronome.test.ts and e2e/metronome.spec.ts guard it.
 */

/** A playback range that can also set the speed of each pass. The last speed holds. */
export interface LoopRange {
  startTick: number
  endTick: number
  passSpeeds?: number[]
}

interface Wrap {
  /** How much sound is still to be heard before this pass begins. */
  frames: number
  speed: number
  /** Where in the song it begins, at normal speed. */
  startTime: number
}

interface LoopState {
  range: LoopRange | null
  pass: number
  heardSpeed: number
  wraps: Wrap[]
}

const MICRO_BUFFER = 64
const MICRO_BUFFERS = 32

/**
 * Takes the class instead of importing alphaTab: in the audio worker, importing
 * its main entry would start a second synthesizer.
 */
export function installSeamlessLoop(AlphaSynthBase: { prototype: unknown }): void {
  // Private members are not in alphaTab's types.
  const player = AlphaSynthBase.prototype as any
  const original = {
    onSampleRequest: player.onSampleRequest,
    updateTimePosition: player.updateTimePosition,
    checkForFinish: player.checkForFinish,
  }
  const states = new WeakMap<object, LoopState>()

  function stateOf(self: any): LoopState {
    const range: LoopRange | null = self.sequencer.mainPlaybackRange ?? null
    let state = states.get(self)
    if (!state) {
      state = { range, pass: 0, heardSpeed: self.sequencer.playbackSpeed, wraps: [] }
      states.set(self, state)
    } else if (state.range !== range) {
      // Passes already prepared will still be heard, so they stay.
      state.range = range
      state.pass = 0
    }
    return state
  }

  const loops = (self: any): boolean => self.isLooping && self.sequencer.isPlayingMain

  function rewind(self: any, state: LoopState): number {
    const { sequencer } = self
    const main = sequencer._mainState
    const start = state.range ? main.playbackRangeStartTime : 0
    // Sound is made in steps of 64 samples. Carrying the rest over keeps passes from growing longer.
    const extra = main.currentTime - (state.range ? main.playbackRangeEndTime : main.endTime)
    const speeds = state.range?.passSpeeds
    state.pass++
    if (speeds?.length) sequencer.playbackSpeed = speeds[Math.min(state.pass, speeds.length - 1)]
    sequencer.mainSeek(start / sequencer.playbackSpeed)
    main.currentTime += extra
    return start
  }

  player.onSampleRequest = function (this: any): void {
    if (this.state !== 1 || !loops(this)) return original.onSampleRequest.call(this)
    const state = stateOf(this)
    const samples = new Float32Array(MICRO_BUFFER * MICRO_BUFFERS * 2)
    for (let offset = 0; offset < samples.length; offset += MICRO_BUFFER * 2) {
      this.sequencer.fillMidiEventQueue()
      this.synthesizer.synthesize(samples, offset, MICRO_BUFFER)
      if (this.sequencer.isFinished) {
        const startTime = rewind(this, state)
        state.wraps.push({ frames: (this._notPlayedSamples + offset) / 2 + MICRO_BUFFER, speed: this.sequencer.playbackSpeed, startTime })
      }
    }
    this._notPlayedSamples += samples.length
    this.output.addSamples(samples)
  }

  player._onSamplesPlayed = function (this: any, frames: number): void {
    if (frames === 0) return
    const state = stateOf(this)
    const { sequencer } = this
    const toMs = 1000 / this.synthesizer.outSampleRate
    this._notPlayedSamples -= frames * 2

    let time = this._timePosition + frames * toMs
    let passes = 0
    for (const wrap of state.wraps) wrap.frames -= frames
    while (state.wraps[0] && state.wraps[0].frames <= 0) {
      const wrap = state.wraps.shift()!
      state.heardSpeed = wrap.speed
      time = wrap.startTime / wrap.speed - wrap.frames * toMs
      passes++
    }

    // The sequencer may already be preparing a pass at another speed than the one being heard.
    const preparing = sequencer.playbackSpeed
    if (state.wraps.length) sequencer.playbackSpeed = state.heardSpeed
    original.updateTimePosition.call(this, time, false)
    sequencer.playbackSpeed = preparing

    for (let i = 0; i < passes; i++) this.finished.trigger()
    if (!loops(this) && !state.wraps.length) original.checkForFinish.call(this)
  }

  player.updateTimePosition = function (this: any, time: number, isSeek: boolean): void {
    if (isSeek) {
      const state = stateOf(this)
      state.wraps = []
      state.heardSpeed = this.sequencer.playbackSpeed
    }
    original.updateTimePosition.call(this, time, isSeek)
  }
}
