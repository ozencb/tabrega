import { afterEach, describe, expect, it, vi } from 'vitest'
import { applySettings, parseSettings, savedSettings } from '../src/theme.ts'

const defaults = { theme: 'songbook', mode: 'system', leftHanded: false, wholeBar: false }

describe('saved settings', () => {
  it('starts with the defaults', () => {
    expect(parseSettings(null, null)).toEqual(defaults)
  })

  it('carries over the old light or dark choice', () => {
    expect(parseSettings(null, 'dark')).toEqual({ ...defaults, mode: 'dark' })
  })

  it('prefers what was saved since', () => {
    expect(parseSettings('{"theme":"nord","mode":"light"}', 'dark')).toEqual({ ...defaults, theme: 'nord', mode: 'light' })
    expect(parseSettings('{"theme":"nord"}', null)).toEqual({ ...defaults, theme: 'nord' })
    expect(parseSettings('{"leftHanded":true}', null)).toEqual({ ...defaults, leftHanded: true })
    expect(parseSettings('{"wholeBar":true}', null)).toEqual({ ...defaults, wholeBar: true })
  })

  it('ignores anything it does not know', () => {
    for (const bad of ['{', 'null', '7', '{"theme":"neon","mode":"dim"}']) expect(parseSettings(bad, null)).toEqual(defaults)
  })
})

describe('storage that fails', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('still shows the app', () => {
    const fail = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail, removeItem: fail })
    vi.stubGlobal('document', { documentElement: { dataset: {}, toggleAttribute: () => {} } })
    vi.stubGlobal('window', new EventTarget())
    expect(savedSettings()).toEqual(defaults)
    expect(() => applySettings({ theme: 'nord', mode: 'dark', leftHanded: true, wholeBar: true })).not.toThrow()
  })
})
