import { describe, expect, it } from 'vitest'

import {
  buildSetupDefaultValues,
  canonicalizeSetupValues,
  readSetupPath,
  setupIssuePathKey,
  validateSetupManifest,
  writeSetupPath,
} from './index.js'

import type { SetupManifest } from './index.js'

const manifest: SetupManifest = {
  version: 1,
  title: 'Setup',
  values: {
    account: { public: { serviceUrl: 'https://account.example.com' } },
    retry: 3,
  },
  sections: [
    {
      key: 'account',
      title: 'Account',
      fields: [
        {
          path: ['account', 'public', 'serviceUrl'],
          kind: 'url',
          label: 'Service URL',
          rule: { required: true, url: true },
        },
        {
          path: ['account', 'private', 'secretValue'],
          kind: 'password',
          label: 'Secret',
          rule: { required: true, minLength: 4 },
        },
        {
          path: ['account', 'private', 'confirmValue'],
          kind: 'password',
          label: 'Confirm',
          rule: { sameAs: ['account', 'private', 'secretValue'] },
        },
      ],
    },
    {
      key: 'options',
      title: 'Options',
      fields: [
        { path: ['enabled'], kind: 'switch', label: 'Enabled', defaultValue: true },
        { path: ['retry'], kind: 'number', label: 'Retry', rule: { min: 1, max: 5 } },
      ],
    },
  ],
}

describe('buildSetupDefaultValues', () => {
  it('保留 manifest 默认值，并按字段类型补齐缺失项', () => {
    const values = buildSetupDefaultValues(manifest)

    expect(readSetupPath(values, ['account', 'public', 'serviceUrl'])).toBe('https://account.example.com')
    expect(readSetupPath(values, ['account', 'private', 'secretValue'])).toBe('')
    expect(readSetupPath(values, ['retry'])).toBe(3)
    expect(readSetupPath(values, ['enabled'])).toBe(true)
    expect(manifest.values).toEqual({
      account: { public: { serviceUrl: 'https://account.example.com' } },
      retry: 3,
    })
  })
})

describe('writeSetupPath', () => {
  it('按路径写入且不修改原对象', () => {
    const source = { account: { public: { serviceUrl: '' } } }
    const next = writeSetupPath(source, ['account', 'private', 'secretKey'], 'key')

    expect(readSetupPath(next, ['account', 'private', 'secretKey'])).toBe('key')
    expect(source).toEqual({ account: { public: { serviceUrl: '' } } })
  })
})

describe('validateSetupManifest', () => {
  it('只使用 manifest 声明过的规则', () => {
    const issues = validateSetupManifest(manifest, {
      account: {
        public: { serviceUrl: 'ftp://account.example.com' },
        private: { secretValue: 'abc', confirmValue: 'abd' },
      },
      enabled: false,
      retry: 9,
    })

    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: ['account', 'public', 'serviceUrl'], code: 'FIELD_URL_INVALID' }),
      expect.objectContaining({ path: ['account', 'private', 'secretValue'], code: 'FIELD_TOO_SHORT' }),
      expect.objectContaining({ path: ['account', 'private', 'confirmValue'], code: 'FIELD_MISMATCH' }),
      expect.objectContaining({ path: ['retry'], code: 'FIELD_MAX' }),
    ]))
  })

  it('必填字段为空时直接阻断', () => {
    const issues = validateSetupManifest(manifest, {
      account: { public: { serviceUrl: '' }, private: { secretValue: '   ', confirmValue: '' } },
      retry: 2,
    })

    expect(issues.filter(issue => issue.code === 'FIELD_REQUIRED')).toHaveLength(2)
  })
})

describe('canonicalizeSetupValues', () => {
  it('键排序并忽略 undefined，便于前后端比较指纹', () => {
    expect(canonicalizeSetupValues({ b: 1, a: { d: 2, c: 3 }, skip: undefined }))
      .toBe('{"a":{"c":3,"d":2},"b":1}')
  })
})

describe('setupIssuePathKey', () => {
  it('生成稳定的字段路径字符串', () => {
    expect(setupIssuePathKey(['account', 'private', 'secretKey'])).toBe('account.private.secretKey')
    expect(setupIssuePathKey(['items', 0, 'name'])).toBe('items.0.name')
  })
})
