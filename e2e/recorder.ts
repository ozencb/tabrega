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
    const recording = { chunks: [] as Float32Array[], sampleRate: 0, startFrame: 0, now: () => 0 }
    Object.assign(window, { recording })
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => AudioNode
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      const target = args[0]
      if (target instanceof AudioDestinationNode && !(this as { recorded?: boolean }).recorded) {
        ;(this as { recorded?: boolean }).recorded = true
        const context = this.context as AudioContext
        recording.sampleRate = context.sampleRate
        recording.now = () => context.currentTime
        void context.audioWorklet.addModule(source).then(() => {
          const recorder = new AudioWorkletNode(context, 'test-recorder')
          recorder.port.onmessage = event => {
            if (typeof event.data === 'number') recording.startFrame = event.data
            else recording.chunks.push(event.data)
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
      const { chunks, sampleRate, startFrame } = (window as unknown as { recording: { chunks: Float32Array<ArrayBuffer>[]; sampleRate: number; startFrame: number } }).recording
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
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
