import { describe, expect, it } from 'vitest'
import { keyName, runsOnRepeat, type KeyPress } from '../src/keys.ts'

const press = (key: string, extra: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code: '',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  getModifierState: () => false,
  ...extra,
})

describe('key names', () => {
  it('reads letters, space and plus however they are typed', () => {
    expect(keyName(press('L'))).toBe('l')
    expect(keyName(press(' ', { code: 'Space' }))).toBe('Space')
    expect(keyName(press('='))).toBe('+')
  })

  it('leaves shortcuts of the browser alone', () => {
    expect(keyName(press('k', { metaKey: true }))).toBeNull()
    expect(keyName(press('l', { altKey: true }))).toBeNull()
  })

  it('takes brackets typed with Option or AltGr', () => {
    expect(keyName(press('[', { altKey: true }))).toBe('[')
    expect(keyName(press(']', { ctrlKey: true, altKey: true, getModifierState: key => key === 'AltGraph' }))).toBe(']')
  })

  it('repeats only the keys that step', () => {
    expect(runsOnRepeat('l')).toBe(false)
    expect(runsOnRepeat('Space')).toBe(false)
    expect(runsOnRepeat('ArrowRight')).toBe(true)
    expect(runsOnRepeat('-')).toBe(true)
  })
})
