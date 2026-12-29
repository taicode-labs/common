import { describe, expect, it } from 'vitest'

import { defineLayerPolicy, planModules, runModules } from './module.js'

import type { LayerPolicy, ModuleNode, ModulePlan, ModuleReference } from './module.js'

const policy: LayerPolicy<string> = defineLayerPolicy({
  store: { uses: [], inputs: ['log', 'env'] },
  config: { uses: ['store'], inputs: ['log', 'env'], },
  client: { uses: ['store', 'config'], inputs: ['log'] },
  service: { uses: ['store', 'config', 'client', 'service'], inputs: ['log'] },
})

interface TestNode {
  layer: string
  name: string
  uses: TestNode[]
}

function node(layer: string, name: string, uses: TestNode[] = []): TestNode {
  return { layer, name, uses }
}

/** 测试用的依赖策略：按对象身份解析（生产里会按名字 / 能力解析） */
function plan<Layer extends string, Node extends ModuleNode<Layer, TestNode>>(target: LayerPolicy<Layer>, modules: readonly Node[]): ModulePlan<Layer, Node> {
  return planModules(target, modules, (reference) => modules.find((candidate) => candidate === reference))
}

describe('defineLayerPolicy', () => {
  it('保留声明序', () => {
    expect(Object.keys(policy)).toEqual(['store', 'config', 'client', 'service'])
  })

  it('保留每层的环境输入', () => {
    expect(policy.store.inputs).toEqual(['log', 'env'])
    expect(policy.client.inputs).toEqual(['log'])
  })

  it('拒绝引用未声明的层', () => {
    expect(() => defineLayerPolicy({ store: { uses: ['db'], inputs: [] } })).toThrow('引用了未知 layer "db"')
  })

  it('拒绝引用声明在后面的层', () => {
    expect(() => defineLayerPolicy({ api: { uses: ['store'], inputs: [] }, store: { uses: [], inputs: [] } })).toThrow('层顺序即依赖顺序')
  })

  it('允许引用自己（同层引用）', () => {
    expect(() => defineLayerPolicy({ service: { uses: ['service'], inputs: [] }, api: { uses: ['service'], inputs: [] } })).not.toThrow()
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

    const result = plan(policy, [database, redis, settings, account, billing, report])

    expect(result.order).toEqual(['store', 'config', 'client', 'service'])
    expect(result.layers.store.map((entry) => entry.name)).toEqual(['database', 'redis'])
    expect(result.layers.service.map((entry) => entry.name)).toEqual(['billing', 'report'])
    expect(result.dependencies.get(billing)).toEqual([database, settings, account])
    expect(result.dependencies.get(database)).toEqual([])
  })

  it('跨层可以同名，同层不行', () => {
    expect(() => plan(policy, [node('store', 'A'), node('service', 'A')])).not.toThrow()

    expect(() => plan(policy, [node('service', 'A'), node('service', 'A')])).toThrow('重复的 name "A"')
  })

  it('拒绝未知层', () => {
    expect(() => plan(policy, [node('cache', 'A')])).toThrow('未知的层 "cache"')
  })

  it('拒绝引用不在本次装配里的模块', () => {
    const database = node('store', 'database')
    const missing = node('store', 'missing')
    const service = node('service', 'billing', [missing])

    expect(() => plan(policy, [database, service])).toThrow('引用的 "missing" 不在本次装配里')
  })

  it('resolver 返回本次装配之外的节点时同样报错', () => {
    const outside = node('store', 'outside')
    const service = node('service', 'billing', [outside])

    expect(() => planModules(policy, [service], () => outside)).toThrow('引用的 "outside" 不在本次装配里')
  })

  it('拒绝越层引用', () => {
    const settings = node('config', 'settings')
    const service = node('service', 'billing', [settings])
    const store = node('store', 'database', [settings])

    expect(() => plan(policy, [settings, service, store])).toThrow('不能引用 config "settings"')
  })

  it('同层只能引用更早声明的模块', () => {
    const first = node('service', 'first')
    const second = node('service', 'second', [first])
    expect(() => plan(policy, [first, second])).not.toThrow()

    expect(() => plan(policy, [second, first])).toThrow('同层只能引用更早声明的模块')
  })

  it('策略未经验证时，环仍会被拒绝', () => {
    // 裸策略（未经 defineLayerPolicy）：层顺序校验让合法的策略不可能成环，这里兜底
    const cyclicPolicy: LayerPolicy<string> = {
      compute: { uses: ['compute', 'storage'], inputs: [] },
      storage: { uses: ['compute'], inputs: [] },
    }
    const compute = node('compute', 'compute')
    const storage = node('storage', 'storage', [compute])
    compute.uses.push(storage)

    expect(() => plan(cyclicPolicy, [compute, storage])).toThrow('依赖存在环')
  })

  it('uses 指向另一个层的同名节点时按层解析', () => {
    const storeA = node('store', 'A')
    const serviceA = node('service', 'A', [storeA])

    const result = plan(policy, [storeA, serviceA])

    expect(result.layers.store[0]!.name).toBe('A')
    expect(result.layers.service[0]!.uses[0]).toBe(storeA)
  })

  it('引用只要求能读出 name，其余语义交给 resolver', () => {
    interface CapabilityReference extends ModuleReference {
      capability: true
    }

    const database: ModuleNode<string, CapabilityReference> = { layer: 'store', name: 'database', uses: [] }
    // 能力引用的 name 与目标 name 不同：能落到哪由 resolver 决定
    const billing: ModuleNode<string, CapabilityReference> = { layer: 'service', name: 'billing', uses: [{ name: 'db', capability: true }] }

    const result = planModules(policy, [database, billing], (reference: CapabilityReference) => (reference.capability ? database : undefined))

    expect(result.layers.service[0]!.uses[0]!.name).toBe('db')
  })
})

describe('runModules', () => {
  const database = node('store', 'database')
  const redis = node('store', 'redis')
  const settings = node('config', 'settings', [database])
  const billing = node('service', 'billing', [database, settings])
  const modulePlan = plan(policy, [database, redis, settings, billing])

  const collect = async (direction: 'setup' | 'teardown', layers?: readonly string[]): Promise<string[]> => {
    const seen: string[] = []
    await runModules(modulePlan, [
      {
        name: direction,
        direction,
        ...(layers === undefined ? {} : { layers }),
        run: (entry) => {
          seen.push(`${entry.layer}:${entry.name}`)
        },
      },
    ])
    return seen
  }

  it('setup 按层序 + 声明序，teardown 层与层内都逆序', async () => {
    expect(await collect('setup')).toEqual(['store:database', 'store:redis', 'config:settings', 'service:billing'])
    expect(await collect('teardown')).toEqual(['service:billing', 'config:settings', 'store:redis', 'store:database'])
  })

  it('layers 收窄阶段范围，teardown 时列表本身也逆序', async () => {
    expect(await collect('setup', ['store', 'config'])).toEqual(['store:database', 'store:redis', 'config:settings'])
    expect(await collect('teardown', ['store', 'config'])).toEqual(['config:settings', 'store:redis', 'store:database'])
  })

  it('拒绝未知 layer', async () => {
    await expect(runModules(modulePlan, [{ name: 'bad', direction: 'setup', layers: ['cache'], run: () => {} }])).rejects.toThrow('未知 layer "cache"')
  })

  it('阶段按数组序串行，异步 run 会被等待', async () => {
    const seen: string[] = []
    const single = plan(policy, [node('store', 'database')])

    await runModules(single, [
      {
        name: 'first',
        direction: 'setup',
        run: async () => {
          await new Promise((resolve) => setTimeout(resolve, 1))
          seen.push('first')
        },
      },
      { name: 'second', direction: 'setup', run: () => { seen.push('second') } },
    ])

    expect(seen).toEqual(['first', 'second'])
  })
})
