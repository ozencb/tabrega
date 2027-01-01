import { afterEach, describe, expect, it, vi } from 'vitest'
import { applySettings, parseSettings, savedSettings } from '../src/theme.ts'

const defaults = { mode: 'system', leftHanded: false, wholeBar: false }

describe('saved settings', () => {
  it('starts with the defaults', () => {
    expect(parseSettings(null, null)).toEqual(defaults)
  })

  it('carries over the old light or dark choice', () => {
    expect(parseSettings(null, 'dark')).toEqual({ ...defaults, mode: 'dark' })
  })

  it('prefers what was saved since', () => {
    expect(parseSettings('{"mode":"light"}', 'dark')).toEqual({ ...defaults, mode: 'light' })
    expect(parseSettings('{"leftHanded":true}', null)).toEqual({ ...defaults, leftHanded: true })
    expect(parseSettings('{"wholeBar":true}', null)).toEqual({ ...defaults, wholeBar: true })
  })

  it('drops the theme an earlier version saved', () => {
    expect(parseSettings('{"theme":"gruvbox","mode":"dark"}', null)).toEqual({ ...defaults, mode: 'dark' })
  })

  it('ignores anything it does not know', () => {
    for (const bad of ['{', 'null', '7', '{"mode":"dim"}']) expect(parseSettings(bad, null)).toEqual(defaults)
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
    expect(() => applySettings({ mode: 'dark', leftHanded: true, wholeBar: true })).not.toThrow()
  })
})
