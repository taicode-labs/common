import { describe, expect, it } from 'vitest'

import { defineLayerPolicy, planModules } from './module.js'

import type { LayerPolicy } from './module.js'

const policy: LayerPolicy<string> = defineLayerPolicy({
  store: { dependsOn: [] },
  config: { dependsOn: ['store'] },
  client: { dependsOn: ['store', 'config'] },
  service: { dependsOn: ['store', 'config', 'client', 'service'] },
})

interface TestNode {
  layer: string
  name: string
  uses: TestNode[]
}

function node(layer: string, name: string, uses: TestNode[] = []): TestNode {
  return { layer, name, uses }
}

describe('defineLayerPolicy', () => {
  it('保留声明序', () => {
    expect(Object.keys(policy)).toEqual(['store', 'config', 'client', 'service'])
  })

  it('拒绝引用未声明的层', () => {
    expect(() => defineLayerPolicy({ store: { dependsOn: ['db'] } })).toThrow('依赖了未知 layer "db"')
  })
})

describe('planModules', () => {
  it('按层与声明序给出构造顺序，释放序完全逆序', () => {
    const database = node('store', 'database')
    const redis = node('store', 'redis')
    const settings = node('config', 'settings', [database])
    const account = node('client', 'account', [database, settings])
    const billing = node('service', 'billing', [database, settings, account])
    const report = node('service', 'report', [billing])

    const plan = planModules(policy, [database, redis, settings, account, billing, report])

    expect(plan.order).toEqual(['store', 'config', 'client', 'service'])
    expect(plan.layers.store.map((entry) => entry.name)).toEqual(['database', 'redis'])
    expect(plan.layers.service.map((entry) => entry.name)).toEqual(['billing', 'report'])
    expect(plan.disposal.map((entry) => entry.name)).toEqual(['report', 'billing', 'account', 'settings', 'redis', 'database'])
  })

  it('跨层可以同名，同层不行', () => {
    expect(() => planModules(policy, [node('store', 'A'), node('service', 'A')])).not.toThrow()

    expect(() => planModules(policy, [node('service', 'A'), node('service', 'A')])).toThrow('重复的 name "A"')
  })

  it('拒绝未知层', () => {
    expect(() => planModules(policy, [node('cache', 'A')])).toThrow('未知的层 "cache"')
  })

  it('拒绝引用不在本次装配里的模块', () => {
    const database = node('store', 'database')
    const missing = node('store', 'missing')
    const service = node('service', 'billing', [missing])

    expect(() => planModules(policy, [database, service])).toThrow('引用的 store "missing" 不在本次装配里')
  })

  it('拒绝越层引用', () => {
    const settings = node('config', 'settings')
    const service = node('service', 'billing', [settings])
    const store = node('store', 'database', [settings])

    expect(() => planModules(policy, [settings, service, store])).toThrow('store "database" 不能引用 config "settings"')
  })

  it('同层只能引用更早声明的模块', () => {
    const first = node('service', 'first')
    const second = node('service', 'second', [first])
    expect(() => planModules(policy, [first, second])).not.toThrow()

    expect(() => planModules(policy, [second, first])).toThrow('同层只能引用更早声明的模块')
  })

  it('策略允许跨层互引时，环仍会被拒绝', () => {
    const cyclicPolicy: LayerPolicy<string> = defineLayerPolicy({
      compute: { dependsOn: ['compute', 'storage'] },
      storage: { dependsOn: ['compute'] },
    })
    const compute = node('compute', 'compute')
    const storage = node('storage', 'storage', [compute])
    compute.uses.push(storage)

    expect(() => planModules(cyclicPolicy, [compute, storage])).toThrow('依赖存在环')
  })

  it('uses 指向另一个层的同名节点时按层解析', () => {
    const storeA = node('store', 'A')
    const serviceA = node('service', 'A', [storeA])

    const plan = planModules(policy, [storeA, serviceA])

    expect(plan.layers.store[0]!.name).toBe('A')
    expect(plan.layers.service[0]!.uses[0]).toBe(storeA)
  })
})
