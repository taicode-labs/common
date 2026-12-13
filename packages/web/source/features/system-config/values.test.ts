import { describe, expect, it } from 'vitest'

import {
  cloneConfigValue,
  formatConfigValue,
  getConfigEnabled,
  parseConfigValue,
  readConfigPath,
  writeConfigPath,
} from './values.js'

describe('system config values', () => {
  it('reads and writes nested paths without replacing untouched siblings', () => {
    const value = { public: { serviceUrl: 'https://old.example.com' }, private: { secretKey: 'old' } }
    writeConfigPath(value, ['public', 'serviceUrl'], 'https://new.example.com')

    expect(readConfigPath(value, ['public', 'serviceUrl'])).toBe('https://new.example.com')
    expect(readConfigPath(value, ['private', 'secretKey'])).toBe('old')
  })

  it('returns undefined when a path crosses a non-object value', () => {
    expect(readConfigPath({ account: 'not-an-object' }, ['account', 'serviceUrl'])).toBeUndefined()
  })

  it('clones values so edits do not mutate the source object', () => {
    const source = { nested: { enabled: true } }
    const cloned = cloneConfigValue(source)
    cloned.nested.enabled = false

    expect(source.nested.enabled).toBe(true)
  })

  it('reads enabled only when it is a boolean', () => {
    expect(getConfigEnabled({ enabled: true })).toBe(true)
    expect(getConfigEnabled({ enabled: 'yes' })).toBeNull()
    expect(getConfigEnabled(null)).toBeNull()
  })

  it('formats and parses JSON values', () => {
    const value = { enabled: true, list: [1, 2] }
    expect(parseConfigValue(formatConfigValue(value))).toEqual(value)
  })
})
