import { describe, expect, it } from 'vitest'

import { defineLayers } from './layers.js'

describe('defineLayers', () => {
  it('拒绝 dependsOn 里不存在的 layer', () => {
    expect(() => defineLayers({
      service: { dependsOn: ['store'], inputs: ['log'] },
    })).toThrow(/未知 layer "store"/)
  })

  it('允许 dependsOn 引用自身（同层依赖）', () => {
    const layers = defineLayers({
      service: { dependsOn: ['service'], inputs: ['log'] },
    })

    expect(layers.rules.service.dependsOn).toEqual(['service'])
  })

  it('curried 形式声明自定义输入并保留 rules', () => {
    const layers = defineLayers<{ app: { name: string } }>()({
      meta: { dependsOn: [], inputs: ['app', 'log'] },
    })

    expect(layers.rules.meta).toEqual({ dependsOn: [], inputs: ['app', 'log'] })
  })
})
