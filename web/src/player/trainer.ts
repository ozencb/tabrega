/** Speeds are percentages. */
export interface TrainerSettings {
  from: number
  to: number
  step: number
  passes: number
}

export const DEFAULT_TRAINER: TrainerSettings = { from: 60, to: 100, step: 5, passes: 2 }

export interface TrainerRun {
  settings: TrainerSettings
  speed: number
  passesLeft: number
  previousSpeed: number
}

/** Says what is wrong with the settings, or returns null when they work. */
export function validateTrainer({ from, to, step, passes }: TrainerSettings): string | null {
  if (![from, to, step, passes].every(Number.isInteger)) return 'Use whole numbers only.'
  if (from < 25 || from > 150) return 'Start must be between 25% and 150%.'
  if (to < from || to > 150) return `Finish must be between ${from}% and 150%.`
  if (step < 1 || step > 50) return 'Speed up must be between 1% and 50%.'
  if (passes < 1 || passes > 20) return 'Passes must be between 1 and 20.'
  return null
}

export function startTrainer(settings: TrainerSettings, currentSpeed: number): TrainerRun {
  return { settings, speed: settings.from, passesLeft: settings.passes, previousSpeed: currentSpeed }
}

export function finishPass(run: TrainerRun): TrainerRun {
  const { to, step, passes } = run.settings
  if (run.passesLeft > 1) return { ...run, passesLeft: run.passesLeft - 1 }
  return { ...run, speed: Math.min(run.speed + step, to), passesLeft: passes }
}

/** The speed of every pass up to the first one at full speed, which then repeats. */
export function passSpeeds(settings: TrainerSettings): number[] {
  const speeds: number[] = []
  let run = startTrainer(settings, settings.from)
  for (; run.speed < settings.to; run = finishPass(run)) speeds.push(run.speed)
  return [...speeds, settings.to]
}
