import { importer, Logger, LogLevel, midi, Settings, synth } from '@coderline/alphatab'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { exactRange, wholeSong } from '../src/player/loop.ts'
import { installSeamlessLoop } from '../src/player/seamless-loop.ts'
import { findClicks, intervalsMs } from './clicks.ts'

Logger.logLevel = LogLevel.Error
installSeamlessLoop(synth.AlphaSynthBase)
const SAMPLE_RATE = 44_100
const LATENCY_FRAMES = 1100 // 25 ms each way
const soundFont = new Uint8Array(readFileSync(join(dirname(createRequire(import.meta.url).resolve('@coderline/alphatab')), 'soundfont/sonivox.sf2')))
const jamSounds = fileURLToPath(new URL('../public/jam-sounds/musescore-general-0.2.sf3', import.meta.url))

function emitter() {
  const listeners: ((value: any) => void)[] = []
  return {
    on: (listener: (value: any) => void) => {
      listeners.push(listener)
      return () => {}
    },
    off: () => {},
    trigger: (value?: unknown) => listeners.forEach(listener => listener(value)),
  }
}

const FRAMES_PER_BUFFER = 2048

/**
 * Runs alphaTab's real synthesizer against a simulated sound card. Like in the
 * browser, messages between the two take time, and an empty buffer means silence.
 */
function record(options: { bpm: number; speed: number; seconds: number; loop?: [number, number]; passSpeeds?: number[]; countIn?: boolean; onPass?: () => void; during?: { second: number; run(player: synth.AlphaSynth): void }; onEnd?: (player: synth.AlphaSynth) => void; sounds?: Uint8Array }): Float32Array {
  const settings = new Settings()
  const reader = new importer.AlphaTexImporter()
  reader.initFromString(`\\tempo ${options.bpm}\n${Array(64).fill('r.1').join(' | ')} |`, settings)
  const score = reader.readScore()
  const file = new midi.MidiFile()
  const generator = new midi.MidiFileGenerator(score, settings, new midi.AlphaSynthMidiFileHandler(file))
  generator.generate()

  let now = 0
  const mail: { due: number; deliver: () => void }[] = []
  const send = (deliver: () => void) => mail.push({ due: now + LATENCY_FRAMES, deliver })
  let buffer: Float32Array[] = []
  let read = 0
  let buffered = 0
  let requested = 0
  const output = {
    sampleRate: SAMPLE_RATE,
    ready: emitter(),
    samplesPlayed: emitter(),
    sampleRequest: emitter(),
    open: () => output.ready.trigger(),
    addSamples: (stereo: Float32Array) =>
      send(() => {
        requested--
        if (stereo.length) buffer.push(stereo)
        buffered += stereo.length / 2
      }),
    resetSamples: () =>
      send(() => {
        buffer = []
        read = 0
        buffered = 0
      }),
    play() {},
    pause() {},
    destroy() {},
    activate() {},
  }
  const player = new synth.AlphaSynth(output as never, 500)
  player.loadSoundFont(options.sounds ?? soundFont, false)
  player.loadMidiFile(file)
  player.metronomeVolume = 1
  player.playbackSpeed = options.speed
  player.countInVolume = options.countIn ? 1 : 0
  player.finished.on(() => options.onPass?.())
  if (options.loop) {
    const range = exactRange(generator.tickLookup, score, { startBar: options.loop[0], endBar: options.loop[1] })
    player.playbackRange = Object.assign(range, options.passSpeeds && { passSpeeds: options.passSpeeds })
    player.isLooping = true
  }
  player.play()

  const recorded = new Float32Array(Math.ceil(options.seconds * SAMPLE_RATE))
  const low = Math.floor((0.5 * SAMPLE_RATE) / FRAMES_PER_BUFFER / 2)
  let { during } = options
  while (now < recorded.length) {
    if (during && now >= during.second * SAMPLE_RATE) {
      during.run(player)
      during = undefined
    }
    while (mail[0] && mail[0].due <= now) mail.shift()!.deliver()
    if (buffered / FRAMES_PER_BUFFER + requested < low) {
      requested += low
      for (let i = 0; i < low; i++) send(() => output.sampleRequest.trigger())
    }
    let played = 0
    for (let i = 0; i < 128 && now + i < recorded.length && buffer[0]; i++) {
      recorded[now + i] = buffer[0][read]!
      read += 2
      played++
      if (read >= buffer[0].length) {
        buffer.shift()
        read = 0
      }
    }
    buffered -= played
    if (played) send(() => output.samplesPlayed.trigger(played))
    now += 128
  }
  options.onEnd?.(player)
  return recorded
}

const CASES: { bpm: number; speed: number; loop?: [number, number] }[] = [
  { bpm: 120, speed: 1 },
  { bpm: 97, speed: 0.65 },
  { bpm: 173, speed: 0.85 },
  { bpm: 120, speed: 1, loop: [4, 5] },
  { bpm: 97, speed: 0.65, loop: [4, 5] },
  { bpm: 173, speed: 0.85, loop: [7, 7] },
]

function expectSteady(options: (typeof CASES)[number], sounds?: Uint8Array): void {
  const seconds = 30
  const beat = 60_000 / (options.bpm * options.speed)
  const intervals = intervalsMs(findClicks(record({ ...options, seconds, ...(sounds && { sounds }) }), SAMPLE_RATE), SAMPLE_RATE)
  expect(intervals.length).toBeGreaterThanOrEqual(Math.floor((seconds * 1000) / beat) - 1)
  expect(Math.max(...intervals.map(interval => Math.abs(interval - beat)))).toBeLessThan(3)
}

test.each(CASES)('every click is within 3 ms of its place: $bpm bpm at $speed, loop $loop', options => expectSteady(options))

// The file is 40 MB, so it is not in git. `npm run build` fetches it.
test.skipIf(!existsSync(jamSounds)).each(CASES)('the click is as steady with the jam sounds: $bpm bpm at $speed, loop $loop', options =>
  expectSteady(options, new Uint8Array(readFileSync(jamSounds))))

test('the trainer changes speed exactly between passes', () => {
  let passes = 0
  const samples = record({ bpm: 120, speed: 1, loop: [4, 4], passSpeeds: [1, 1.2, 1.2, 1.5], seconds: 9, onPass: () => passes++ })
  const intervals = intervalsMs(findClicks(samples, SAMPLE_RATE), SAMPLE_RATE)
  const expected = [500, 500, 500, 500, ...Array(8).fill(500 / 1.2), ...Array(4).fill(500 / 1.5)]
  expect(intervals.length).toBeGreaterThan(expected.length)
  expected.forEach((beat, index) => expect(Math.abs(intervals[index]! - beat), `interval ${index}`).toBeLessThan(3))
  // The last speed holds: 2000 + 2 * 1667 ms, then a pass every 1333 ms.
  expect(passes).toBe(5)
})

test('ending a loop while its next pass is already prepared keeps the position right', () => {
  let position = 0
  record({
    bpm: 120,
    speed: 1,
    loop: [4, 5], // 8 s to 12 s in the song
    seconds: 6,
    during: {
      second: 3.98,
      run(player) {
        player.playbackRange = null
        player.isLooping = false
      },
    },
    onEnd: player => (position = player.timePosition),
  })
  expect(position).toBeGreaterThan(9_900)
  expect(position).toBeLessThan(10_050)
})

test.each([{ loop: undefined }, { loop: [4, 5] as [number, number] }])('the song starts right on the beat after a count-in, loop $loop', ({ loop }) => {
  let position = 0
  const samples = record({ bpm: 120, speed: 0.6, seconds: 12, countIn: true, ...(loop && { loop }), onEnd: player => (position = player.timePosition) })
  const intervals = intervalsMs(findClicks(samples, SAMPLE_RATE), SAMPLE_RATE)
  const beat = 500 / 0.6
  expect(intervals.length).toBeGreaterThan(12)
  expect(Math.max(...intervals.map(interval => Math.abs(interval - beat)))).toBeLessThan(3)
  // 12 s minus a count-in of 4 beats, from where the song started.
  const heard = 12_000 - 4 * beat
  const start = loop ? 8000 / 0.6 : 0
  const expected = start + (loop ? heard % (8 * beat) : heard)
  expect(Math.abs(position - expected)).toBeLessThan(80)
})

test('seeking just before a pass ends keeps the trainer in step with the sound', () => {
  let passes = 0
  record({
    bpm: 120, speed: 1, loop: [4, 4], passSpeeds: [1, 1.2, 1.5], seconds: 2.5, onPass: () => passes++,
    during: { second: 1.98, run: player => (player.tickPosition = player.playbackRange!.startTick) },
  })
  expect(passes).toBe(1)
})

test('the whole song includes its repeats', () => {
  const settings = new Settings()
  const reader = new importer.AlphaTexImporter()
  reader.initFromString('\\ro r.1 | r.1 | r.1 | \\rc 2 r.1 |', settings)
  const score = reader.readScore()
  const generator = new midi.MidiFileGenerator(score, settings, new midi.AlphaSynthMidiFileHandler(new midi.MidiFile()))
  generator.generate()
  expect(wholeSong(generator.tickLookup)).toEqual({ startTick: 0, endTick: 8 * 3840 })
})
