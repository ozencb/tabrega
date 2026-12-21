import { expect, test } from 'vitest'
import { DEFAULT_TRAINER, finishPass, passSpeeds, startTrainer, validateTrainer } from '../src/player/trainer.ts'

test('speeds up after the set number of passes', () => {
  const run = startTrainer(DEFAULT_TRAINER, 75)
  expect(run).toMatchObject({ speed: 60, passesLeft: 2, previousSpeed: 75 })
  expect(finishPass(run)).toMatchObject({ speed: 60, passesLeft: 1 })
  expect(finishPass(finishPass(run))).toMatchObject({ speed: 65, passesLeft: 2 })
})

test('never goes past the target, and holds there', () => {
  const near = startTrainer({ from: 98, to: 100, step: 5, passes: 1 }, 100)
  expect(finishPass(near).speed).toBe(100)
  expect(finishPass(finishPass(near)).speed).toBe(100)
})

test('the planned speeds match what finishPass reports', () => {
  const settings = { from: 60, to: 73, step: 5, passes: 2 }
  const speeds = passSpeeds(settings)
  expect(speeds).toEqual([60, 60, 65, 65, 70, 70, 73])
  let run = startTrainer(settings, 100)
  for (const speed of [...speeds, 73, 73]) {
    expect(run.speed).toBe(speed)
    run = finishPass(run)
  }
})

test.each([
  [{ to: 50 }, /Finish/],
  [{ from: 20 }, /Start/],
  [{ to: 200 }, /Finish/],
  [{ step: 0 }, /Speed up/],
  [{ passes: 21 }, /Passes/],
  [{ from: 60.5 }, /whole/],
  [{ step: NaN }, /whole/],
])('explains bad settings: %j', (change, message) => {
  expect(validateTrainer({ ...DEFAULT_TRAINER, ...change })).toMatch(message)
})

test('accepts the defaults', () => expect(validateTrainer(DEFAULT_TRAINER)).toBeNull())
