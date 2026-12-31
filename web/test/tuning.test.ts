import { expect, test } from 'vitest'
import { centsFrom, frequency, Needle, stringNames, tuningName, verdict } from '../src/tools/tuning.ts'

const STANDARD = [64, 59, 55, 50, 45, 40]
const near = (note: number, cents: number) => frequency(note) * 2 ** (cents / 1200)

test('measures cents from a note', () => {
  expect(frequency(69)).toBe(440)
  expect(centsFrom(440, 69)).toBe(0)
  expect(centsFrom(near(40, -12), 40)).toBeCloseTo(-12)
})

test('names strings as the tuning does, and those of a custom one with flats', () => {
  expect(stringNames([62, 57, 54, 50, 45, 38])).toEqual(['D4', 'A3', 'F#3', 'D3', 'A2', 'D2'])
  expect(stringNames([63, 58])).toEqual(['Eb4', 'Bb3'])
  expect(tuningName([64, 59, 55, 50, 45, 38])).toBe('Drop D')
  expect(tuningName([63, 58])).toBe('Custom tuning')
})

test('calls 5 cents either way in tune', () => {
  expect([-5.1, -5, 0, 5, 5.1].map(verdict)).toEqual(['Too low', 'In tune', 'In tune', 'In tune', 'Too high'])
})

test('chooses the nearest string', () => {
  const reading = new Needle(STANDARD).add(near(40, -12), 0)!
  expect(reading.string).toBe(5)
  expect(reading.cents).toBeCloseTo(-12)
  expect(new Needle([69, 64, 60, 67]).add(392, 0)!.string).toBe(3)
})

test('one wild reading does not move the needle', () => {
  const needle = new Needle(STANDARD)
  for (let at = 0; at < 5; at++) needle.add(near(45, 0), at * 50)
  expect(needle.add(near(45, 40), 250)!.cents).toBeCloseTo(0)
})

test('changes string only when heard twice, and then starts afresh', () => {
  const needle = new Needle(STANDARD)
  for (let at = 0; at < 5; at++) needle.add(near(45, 0), at * 50)
  expect(needle.add(near(50, 20), 250)).toMatchObject({ string: 4 })
  const next = needle.add(near(50, 20), 300)!
  expect(next.string).toBe(3)
  expect(next.cents).toBeCloseTo(20)
})

test('a locked string stays, even when it is so slack that another is nearer', () => {
  const needle = new Needle(STANDARD)
  needle.lock(4)
  const slack = needle.add(near(38, 20), 0)!
  expect(slack.string).toBe(4)
  expect(slack.cents).toBeLessThan(-50)
  needle.lock(null)
  expect(needle.add(near(38, 20), 50)!.string).toBe(5)
})

test('keeps the last reading for two seconds of silence', () => {
  const needle = new Needle(STANDARD)
  const last = needle.add(near(45, 3), 1000)
  expect(needle.add(null, 3000)).toEqual(last)
  expect(needle.add(null, 3001)).toBeNull()
})

test('starts afresh after a reset, still on the locked string', () => {
  const needle = new Needle(STANDARD)
  needle.lock(4)
  for (let at = 0; at < 5; at++) needle.add(near(45, -30), at * 50)
  needle.reset()
  expect(needle.add(null, 300)).toBeNull()
  const reading = needle.add(near(50, 0), 350)!
  expect(reading.string).toBe(4)
  expect(reading.cents).toBeCloseTo(500)
})
