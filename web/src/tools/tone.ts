import { frequency } from './tuning.ts'

const SECONDS = 3
/** Small speakers cannot play the lowest notes, but the ear finds them from their harmonics. */
const HARMONICS = [0, 1, 0.8, 0.6, 0.4, 0.3, 0.2]

/** Plays a note to tune to. Returns a way to stop it early, which does not call onEnd. */
export function playTone(note: number, onEnd: () => void): () => void {
  const context = new AudioContext()
  void context.resume()
  const wave = context.createPeriodicWave(new Float32Array(HARMONICS.length), Float32Array.from(HARMONICS))
  const tone = new OscillatorNode(context, { type: 'custom', periodicWave: wave, frequency: frequency(note) })
  const volume = new GainNode(context, { gain: 0 })
  const now = context.currentTime
  volume.gain.linearRampToValueAtTime(0.4, now + 0.01)
  volume.gain.exponentialRampToValueAtTime(0.001, now + SECONDS)
  tone.connect(volume).connect(context.destination)
  tone.onended = () => {
    void context.close()
    onEnd()
  }
  tone.start()
  tone.stop(now + SECONDS)
  return () => {
    tone.onended = null
    void context.close()
  }
}
