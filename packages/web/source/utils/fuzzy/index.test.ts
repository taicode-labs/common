import { describe, expect, it } from 'vitest'

import { createFuzzySearch } from './index.js'

describe('createFuzzySearch', () => {
  it('orders exact, prefix and contains matches before fuzzy matches', () => {
    const search = createFuzzySearch([
      { item: 'my-gpt-4o-proxy', text: 'My GPT-4o Proxy my-gpt-4o-proxy', fields: ['My GPT-4o Proxy', 'my-gpt-4o-proxy'] },
      { item: 'gpt-4o-mini', text: 'GPT-4o mini gpt-4o-mini', fields: ['GPT-4o mini', 'gpt-4o-mini'] },
      { item: 'gpt-4o', text: 'GPT-4o gpt-4o', fields: ['GPT-4o', 'gpt-4o'] },
    ])

    expect(search('gpt-4o')).toEqual(['gpt-4o', 'gpt-4o-mini', 'my-gpt-4o-proxy'])
  })

  it('uses extra search fields without letting them outrank the display name', () => {
    const search = createFuzzySearch([
      { item: 'alias', text: 'Friendly Name gpt-4o', fields: ['Friendly Name', 'gpt-4o'] },
      { item: 'name', text: 'GPT-4o upstream-id', fields: ['GPT-4o', 'upstream-id'] },
    ])

    expect(search('gpt-4o')[0]).toBe('name')
  })
})
