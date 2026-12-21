/** Finds where each metronome click starts, in samples. The recording must contain clicks only. */
export function findClicks(samples: Float32Array, sampleRate: number): number[] {
  let peak = 0
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
  const threshold = peak * 0.02
  const quiet = sampleRate * 0.02
  const clicks: number[] = []
  let lastLoud = -Infinity
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]!) <= threshold) continue
    if (i - lastLoud > quiet) clicks.push(i)
    lastLoud = i
  }
  return clicks
}

export const intervalsMs = (clicks: number[], sampleRate: number): number[] =>
  clicks.slice(1).map((click, index) => ((click - clicks[index]!) / sampleRate) * 1000)
