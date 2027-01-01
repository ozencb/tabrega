import type { Page } from '@playwright/test'

const PROCESSOR = `registerProcessor('test-recorder', class extends AudioWorkletProcessor {
  constructor() { super(); this.chunk = new Float32Array(12800); this.used = 0 }
  process([input]) {
    if (!this.started) { this.started = true; this.port.postMessage(currentFrame) }
    const frame = input[0] ?? new Float32Array(128)
    this.chunk.set(frame, this.used)
    this.used += frame.length
    if (this.used === this.chunk.length) { this.port.postMessage(this.chunk.slice()); this.used = 0 }
    return true
  }
})`

/** Records exactly what the page sends to the speakers, on the audio thread. Needs bypassCSP. */
export async function recordAudio(page: Page): Promise<() => Promise<{ samples: Float32Array; sampleRate: number; startFrame: number }>> {
  await page.addInitScript(processor => {
    const source = URL.createObjectURL(new Blob([processor], { type: 'text/javascript' }))
    // The player connects a new source each time it plays, and each gets a recorder.
    const recording = { sources: [] as { start: number; chunks: Float32Array[] }[], sampleRate: 0, now: () => 0, latency: () => 0 }
    Object.assign(window, { recording })
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => AudioNode
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      const target = args[0]
      if (target instanceof AudioDestinationNode && !(this as { recorded?: boolean }).recorded) {
        ;(this as { recorded?: boolean }).recorded = true
        const context = this.context as AudioContext
        recording.sampleRate = context.sampleRate
        recording.now = () => context.currentTime
        recording.latency = () => context.outputLatency + context.baseLatency
        void context.audioWorklet.addModule(source).then(() => {
          const recorder = new AudioWorkletNode(context, 'test-recorder')
          const source = { start: 0, chunks: [] as Float32Array[] }
          recorder.port.onmessage = event => {
            if (typeof event.data !== 'number') return source.chunks.push(event.data)
            source.start = event.data
            recording.sources.push(source)
          }
          connect.call(this, recorder)
          connect.call(recorder, context.destination)
        })
      }
      return connect.apply(this, args)
    } as typeof AudioNode.prototype.connect
  }, PROCESSOR)

  return async () => {
    const { base64, sampleRate, startFrame } = await page.evaluate(async () => {
      const { sources, sampleRate } = (window as unknown as { recording: { sources: { start: number; chunks: Float32Array[] }[]; sampleRate: number } }).recording
      const startFrame = Math.min(...sources.map(({ start }) => start), Infinity)
      const lengthOf = (chunks: Float32Array[]) => chunks.reduce((sum, { length }) => sum + length, 0)
      const mixed = new Float32Array(Math.max(0, ...sources.map(({ start, chunks }) => start - startFrame + lengthOf(chunks))))
      for (const { start, chunks } of sources) {
        let at = start - startFrame
        for (const chunk of chunks) {
          chunk.forEach((sample, index) => (mixed[at + index]! += sample))
          at += chunk.length
        }
      }
      const bytes = new Uint8Array(mixed.buffer)
      let binary = ''
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return { base64: btoa(binary), sampleRate, startFrame }
    })
    const buffer = Buffer.from(base64, 'base64')
    return { samples: new Float32Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length)), sampleRate, startFrame }
  }
}

/** Keeps the page's main thread busy for half of the time. */
export const keepBusy = (page: Page) =>
  page.evaluate(() => {
    setInterval(() => {
      const end = performance.now() + 50
      while (performance.now() < end);
    }, 100)
  })
