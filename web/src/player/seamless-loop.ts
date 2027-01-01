/**
 * What alphaTab 1.10.0's synthesizer does differently from what Tabrega needs:
 *
 * - It renders one more block after the end of a range and drops what that block
 *   overshot, so every pass of a loop runs up to 3 ms long.
 * - It cannot change speed between passes.
 * - The position it reports is at least 50 ms old by the time it is drawn.
 * - It adds reverb and chorus, which blur clicks and notes that are to be named.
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

const SPEEDS = 'tabrega.passSpeeds'
/** The transport command alphaTab sends for a seek. */
const SEEK = 3
/** How far ahead of the sound the position is reported, to be on time when drawn. */
const LEAD_SECONDS = 0.07
/** The samples alphaTab makes at a time. */
const BLOCK = 64

/**
 * Tells the synthesizer the speed of each pass. Send it after the range it belongs
 * to. Takes `api.player.instance`, or `_player` of an `AlphaSynth`.
 */
export function sendPassSpeeds(adapter: unknown, speeds: number[] | null): void {
  // Private members are not in alphaTab's types. The renderer is what talks to the synthesizer.
  ;(adapter as any)._player._output._renderer.sendMessage({ cmd: SPEEDS, speeds })
}

/** Takes the synthesizer in the worker, before it is given any message. */
export function installSeamlessLoop(synth: unknown): void {
  const handler = synth as any
  const original = {
    init: handler.init,
    handleMessage: handler.handleMessage,
    writeBlock: handler._writeBlock,
    loopToStart: handler._loopToStart,
    activateSegment: handler._activateSegment,
    reportPlayedFrames: handler._reportPlayedFrames,
    currentSegmentSample: handler._currentSegmentSample,
  }
  let speeds: number[] | null = null
  let pass = 0
  /** Where in the song the last block written ended. */
  let written = -1
  /** Speeds of passes that are prepared but not yet heard, by their first frame. */
  const prepared = new Map<number, number>()

  const dry = () => {
    handler._synth.setReverbType(-1)
    handler._synth.setChorusType(-1)
  }
  if (handler._synth) dry()

  handler.init = function (...args: unknown[]): void {
    original.init.apply(this, args)
    dry()
    // With every piece of sound the audio output has played.
    this._positionIntervalFrames = 0
  }

  handler.handleMessage = function (message: any): void {
    if (message.cmd === SPEEDS) {
      speeds = message.speeds
      pass = 0
      return
    }
    // alphaTab asks for its own effects.
    if (message.cmd === 'alphasynth.setReverbType' || message.cmd === 'alphasynth.setChorusType') return
    if (message.cmd === 'alphasynth.setPlaybackRange') pass = 0
    if (message.cmd !== 'alphasynth.transport') return original.handleMessage.call(this, message)
    // A transport command drops the passes prepared but not yet heard.
    if (prepared.size) this._playbackSpeed = this._sequencer.playbackSpeed
    prepared.clear()
    // A seek jumps straight into the pass being prepared, so the trainer has to hear about the ones skipped.
    let skipped = 0
    for (let i = 0; i < this._segmentCount; i++) if (speeds && message.action === SEEK && this._segmentKinds[i] === 0) skipped++
    original.handleMessage.call(this, message)
    // After the command, which starts counting passes afresh.
    this._seams += skipped
  }

  handler._writeBlock = function (): void {
    const { currentSample, currentTick } = this._sequencer
    // Past the end of the range the song stands still, and this block would only make the pass longer.
    const extra = this._phase === 2 && this._loopEnabled && this._rangeEndTick > 0 && currentTick >= this._rangeEndTick && currentSample === written
    written = currentSample
    if (!extra) original.writeBlock.call(this)
  }

  handler._loopToStart = function (): void {
    const { _sequencer: sequencer } = this
    const over = this._rangeEndTick > 0 ? Math.max(0, sequencer.currentSample - this._axisOfTick(this._rangeEndTick)) : 0
    original.loopToStart.call(this)
    written = -1
    // The new pass begins as far in as the old one ran over, and so does the click.
    sequencer._currentSample += over
    sequencer._currentTick += over / sequencer._samplesPerTick
    this._synth._metronomeGenerator._sampleCounter += over / this._playbackSpeed
    pass++
    if (!speeds?.length) return
    const speed = speeds[Math.min(pass, speeds.length - 1)]!
    sequencer.setPlaybackSpeed(speed)
    prepared.set(this._totalFramesGenerated, speed)
  }

  handler._activateSegment = function (): void {
    const speed = prepared.get(this._segmentFrames[0])
    prepared.delete(this._segmentFrames[0])
    original.activateSegment.call(this)
    // The position is counted at the speed of the pass being heard.
    if (speed !== undefined) this._playbackSpeed = speed
  }
  // Counting ahead moves the position, the start of each pass and its speed together.
  handler._reportPlayedFrames = function (frames: number): void {
    const made = this._totalFramesGenerated
    // The end of the song is not reached early, or its last sound would be cut off.
    original.reportPlayedFrames.call(this, frames < made ? Math.min(frames + LEAD_SECONDS * this._sampleRate, made - 1) : frames)
  }

  handler._currentSegmentSample = function (frames: number): number {
    const sample = original.currentSegmentSample.call(this, frames)
    if (!this._loopEnabled || this._rangeEndTick <= 0) return sample
    // The end of a range is where what follows it begins, which must not be shown.
    return Math.min(sample, this._axisOfTick(this._rangeEndTick) - BLOCK)
  }
}
