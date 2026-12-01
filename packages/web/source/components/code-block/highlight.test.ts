import { describe, expect, it } from 'vitest'

import { splitTokensByLine, tokenizeCode } from './highlight.js'

describe('tokenizeCode', () => {
  it('marks keywords, strings, comments and calls', () => {
    const tokens = tokenizeCode([
      '// notice',
      'export async function run(userId: string) {',
      '  const value = "abc"',
      '}',
    ].join('\n'), 'typescript')

    const kinds = tokens.map(token => `${token.kind}:${token.value}`)
    expect(kinds).toContain('comment:// notice')
    expect(kinds).toContain('keyword:export')
    expect(kinds).toContain('keyword:async')
    expect(kinds).toContain('function:run')
    expect(kinds).toContain('string:"abc"')
  })

  it('keeps Go struct tags inside strings', () => {
    const tokens = tokenizeCode('type Event struct {\n  ID string `json:"id"`\n}', 'go')

    expect(tokens.some(token => token.kind === 'keyword' && token.value === 'struct')).toBe(true)
    expect(tokens.some(token => token.kind === 'string' && token.value.includes('json:"id"'))).toBe(true)
  })

  it('splits tokens into display lines', () => {
    const lines = splitTokensByLine(tokenizeCode('const a = 1\n\nconst b = 2', 'typescript'))

    expect(lines).toHaveLength(3)
    expect(lines[1]).toEqual([])
    expect(lines[2]?.map(token => token.value).join('')).toBe('const b = 2')
  })
})
