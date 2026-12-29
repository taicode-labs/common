import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { startServer } from '../server/entries.js'
import { defineServer } from '../server/define.js'
import { defineStoreSeed, getStoreSeedDefinition } from './store-seed.js'
import { createTestServer } from '../../test-support/test-server.js'
import { defineConfig, defineStore } from './define.js'

import type { SeedEnvironment, StoreSeedContext } from './store-seed.js'

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/app?schema=app_test'
  process.env.ENV = 'test'
  process.env.LOG_LEVEL = 'silent'
  process.env.API_PORT = '0'
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

const identity = { service: 'demo', title: 'Demo', version: '1.0.0' }

interface MemoryValue {
  items: string[]
}

/** seed 模块都是独立声明的，测试里用一个薄封装省掉重复泛型 */
// eslint-disable-next-line peculiar/func-signature-linebreak
function seed(
  name: string,
  load: (value: MemoryValue, ctx: StoreSeedContext) => void | Promise<void>,
  deps?: readonly string[],
  clean?: (value: MemoryValue, ctx: StoreSeedContext) => void | Promise<void>,
  environments: readonly SeedEnvironment[] = ['test'],
) {
  return defineStoreSeed<MemoryValue>({ name, environments, deps, load, clean })
}

function defineMemory() {
  return defineStore({
    name: 'memory',
    create: (): MemoryValue => ({ items: [] }),
  })
}

describe('defineStoreSeed', () => {
  it('校验 name / load / deps，产物冻结', () => {
    expect(() => defineStoreSeed({ name: '', load: () => {} } as never)).toThrow(/缺少 name/)
    expect(() => defineStoreSeed({ name: 'seed', load: () => {} } as never)).toThrow(/environments 必须是非空数组/)
    expect(() => defineStoreSeed({ name: 'seed', environments: [], load: () => {} })).toThrow(/environments 必须是非空数组/)
    expect(() => defineStoreSeed({ name: 'seed', environments: ['staging' as never], load: () => {} })).toThrow(/不支持的值/)
    expect(() => defineStoreSeed({ name: 'seed', environments: ['test', 'test'], load: () => {} })).toThrow(/不能重复声明/)
    expect(() => defineStoreSeed({ name: 'seed', environments: ['test'] } as never)).toThrow(/缺少 load/)
    expect(() => defineStoreSeed({ name: 'seed', environments: ['test'], deps: 'nope', load: () => {} } as never)).toThrow(/deps 必须是数组/)
    expect(() => defineStoreSeed({ name: 'seed', environments: ['test'], deps: [''], load: () => {} })).toThrow(/非空字符串/)
    expect(() => defineStoreSeed({ name: 'seed', environments: ['test'], deps: ['seed'], load: () => {} })).toThrow(/不能依赖自己/)
    expect(() => defineStoreSeed({ name: 'seed', environments: ['test'], load: () => {}, clean: 'nope' } as never)).toThrow(/clean 必须是函数/)

    const unit = defineStoreSeed({ name: 'seed', environments: ['test'], deps: ['other'], load: () => {} })
    expect(unit.kind).toBe('store-seed')
    expect(unit.name).toBe('seed')
    expect(Object.isFrozen(unit)).toBe(true)

    const definition = getStoreSeedDefinition(unit)
    expect(definition.name).toBe('seed')
    expect(definition.environments).toEqual(['test'])
    expect(definition.deps).toEqual(['other'])
  })

  it('普通对象不是 seed 模块，装配期报错', async () => {
    const memory = defineStore({
      name: 'memory',
      create: () => ({}),
      seeds: [{ name: 'fake', load: () => {} }] as never,
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })

    await expect(createTestServer(server)).rejects.toThrow(/不是 defineStoreSeed 的产物/)
  })
})

describe('store seeds', () => {
  it('seeds 必须是数组', () => {
    expect(() =>
      defineStore({
        name: 'memory',
        create: () => ({}),
        seeds: {} as never,
      }),
    ).toThrow(/seeds 必须是数组/)
  })

  it('按数组序装载；load 拿到本 store 的值与 env / log', async () => {
    const order: string[] = []
    let seen: { env: string; hasLog: boolean } | undefined

    const memory = defineStore({
      name: 'memory',
      create: (): MemoryValue => ({ items: [] }),
      seeds: [
        seed('first', (value, ctx) => {
          order.push('first')
          seen = { env: ctx.env.ENV, hasLog: typeof ctx.log.info === 'function' }
          value.items.push('a')
        }),
        seed('second', (value) => {
          order.push('second')
          value.items.push('b')
        }),
      ],
    })

    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      expect(order).toEqual(['first', 'second'])
      expect(ts.stores.memory.items).toEqual(['a', 'b'])
      expect(seen).toEqual({ env: 'test', hasLog: true })
    } finally {
      await ts.app.close()
    }
  })

  it('deps 优先于数组序，并可以跨 store', async () => {
    const order: string[] = []

    const users = defineStore({
      name: 'users',
      create: (): MemoryValue => ({ items: [] }),
      seeds: [
        seed('users', () => {
          order.push('users')
        }, ['roles']),
      ],
    })
    const roles = defineStore({
      name: 'roles',
      create: (): MemoryValue => ({ items: [] }),
      // 数组里 users 先声明，这里再让 users 依赖它，验证 deps 不是「数组序恰好正确」
      seeds: [
        seed('roles', () => {
          order.push('roles')
        }),
      ],
    })

    const server = defineServer({
      modules: {
        stores: [users, roles],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      expect(order).toEqual(['roles', 'users'])
    } finally {
      await ts.app.close()
    }
  })

  it('重复 name 在装配期报错', async () => {
    const first = defineStore({
      name: 'first',
      create: () => ({}),
      seeds: [seed('dup', () => {})],
    })
    const second = defineStore({
      name: 'second',
      create: () => ({}),
      seeds: [seed('dup', () => {})],
    })
    const server = defineServer({
      modules: {
        stores: [first, second],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })

    await expect(createTestServer(server)).rejects.toThrow(/重复的 name/)
  })

  it('deps 指向不存在的 seed → 装配期报错', async () => {
    const memory = defineStore({
      name: 'memory',
      create: () => ({}),
      seeds: [seed('orphan', () => {}, ['missing'])],
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })

    await expect(createTestServer(server)).rejects.toThrow(/依赖的 seed "missing" 不在本次定义里/)
  })

  it('循环依赖在装配期报错', async () => {
    const memory = defineStore({
      name: 'memory',
      create: () => ({}),
      seeds: [seed('a', () => {}, ['b']), seed('b', () => {}, ['a'])],
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })

    await expect(createTestServer(server)).rejects.toThrow(/循环依赖/)
  })

  it('某个 seed 失败即中断，后续 seed 不再执行', async () => {
    let afterRan = false
    const memory = defineStore({
      name: 'memory',
      create: () => ({}),
      seeds: [
        seed('bad', () => {
          throw new Error('seed boom')
        }),
        seed('after', () => {
          afterRan = true
        }),
      ],
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })

    await expect(createTestServer(server)).rejects.toThrow('seed boom')
    expect(afterRan).toBe(false)
  })

  it('store 没声明 clean 时，reset() 退回 seed.clean 只回滚自己的标记', async () => {
    const memory = defineStore({
      name: 'memory',
      create: (): MemoryValue => ({ items: [] }),
      seeds: [
        seed(
          'seed',
          (value) => {
            value.items.push('seed')
          },
          undefined,
          (value) => {
            // 只删自己的标记：清空整个 store 是 store.clean 的职责
            value.items = value.items.filter((item) => item !== 'seed')
          },
        ),
      ],
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      ts.stores.memory.items.push('manual')
      expect(ts.stores.memory.items).toEqual(['seed', 'manual'])

      await ts.reset()

      expect(ts.stores.memory.items).toEqual(['manual', 'seed'])
    } finally {
      await ts.app.close()
    }
  })

  it('reset() 先整体清空声明了 clean 的 store，再跳过它的 seed.clean', async () => {
    const events: string[] = []
    const memory = defineStore({
      name: 'memory',
      create: (): MemoryValue => ({ items: [] }),
      clean: (value) => {
        events.push(`store:${value.items.join(',')}`)
        value.items = []
      },
      seeds: [
        seed(
          'seed',
          (value) => {
            value.items.push('seed')
          },
          undefined,
          () => {
            events.push('seed:clean')
          },
        ),
      ],
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      ts.stores.memory.items.push('manual')
      await ts.reset()

      // 数据已整体清空，seed 再按标记回滚没有意义；随后重新装载回到基线
      expect(events).toEqual(['store:seed,manual'])
      expect(ts.stores.memory.items).toEqual(['seed'])
    } finally {
      await ts.app.close()
    }
  })

  it('reset() 按 store 声明序清理；没声明 clean 的 store 仍按 seed 标记回滚', async () => {
    const order: string[] = []
    const wiped = defineStore({
      name: 'wiped',
      create: (): MemoryValue => ({ items: [] }),
      clean: (value) => {
        order.push('wiped')
        value.items = []
      },
      seeds: [
        seed(
          'wiped-seed',
          (value) => {
            value.items.push('w')
          },
          undefined,
          () => {
            throw new Error('已被整体清空的 store 不应再执行 seed.clean')
          },
        ),
      ],
    })
    const kept = defineStore({
      name: 'kept',
      create: (): MemoryValue => ({ items: [] }),
      seeds: [
        seed(
          'kept-seed',
          (value) => {
            value.items.push('k')
          },
          undefined,
          (value) => {
            value.items = value.items.filter((item) => item !== 'k')
          },
        ),
      ],
    })
    const server = defineServer({
      modules: {
        stores: [wiped, kept],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      ts.stores.wiped.items.push('manual-w')
      ts.stores.kept.items.push('manual-k')

      await ts.reset()

      expect(order).toEqual(['wiped'])
      // wiped 整体清空后重新装载；kept 没有 store.clean，只回滚自己的标记，手工数据保留
      expect(ts.stores.wiped.items).toEqual(['w'])
      expect(ts.stores.kept.items).toEqual(['manual-k', 'k'])
    } finally {
      await ts.app.close()
    }
  })

  it('store.clean 失败即中止复位，后续 store 不再清理', async () => {
    let after = false
    const broken = defineStore({
      name: 'broken',
      create: () => ({}),
      clean: () => {
        throw new Error('clean boom')
      },
    })
    const afterStore = defineStore({
      name: 'after',
      create: () => ({}),
      clean: () => {
        after = true
      },
    })
    const server = defineServer({
      modules: {
        stores: [broken, afterStore],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      await expect(ts.reset()).rejects.toThrow('clean boom')
      expect(after).toBe(false)
    } finally {
      await ts.app.close()
    }
  })

  it('reset 逆序调用 seed.clean，seed 自己清掉自己写入的数据', async () => {
    const events: string[] = []
    let seen: { env: string; hasLog: boolean } | undefined

    const memory = defineStore({
      name: 'memory',
      create: (): MemoryValue => ({ items: [] }),
      seeds: [
        seed(
          'first',
          (value) => {
            value.items.push('a')
          },
          undefined,
          (value) => {
            events.push(`first:clean:${value.items.join(',')}`)
            value.items = value.items.filter((item) => item !== 'a')
          },
        ),
        seed(
          'second',
          (value) => {
            value.items.push('b')
          },
          undefined,
          (value, ctx) => {
            seen = { env: ctx.env.ENV, hasLog: typeof ctx.log.info === 'function' }
            events.push(`second:clean:${value.items.join(',')}`)
            value.items = value.items.filter((item) => item !== 'b')
          },
        ),
      ],
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      await ts.reset()

      // 后装载的先清理；此时数据还在，每个 seed 按自己的标记回滚
      expect(events).toEqual(['second:clean:a,b', 'first:clean:a'])
      expect(seen).toEqual({ env: 'test', hasLog: true })
      // 清理之后重新装载，回到基线
      expect(ts.stores.memory.items).toEqual(['a', 'b'])
    } finally {
      await ts.app.close()
    }
  })

  it('reprovision 也先清理再重新装配', async () => {
    let cleans = 0
    const memory = defineStore({
      name: 'memory',
      create: (): MemoryValue => ({ items: [] }),
      seeds: [
        seed(
          'seed',
          (value) => {
            value.items.push('seed')
          },
          undefined,
          () => {
            cleans += 1
          },
        ),
      ],
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })

    const first = await createTestServer(server)
    const second = await first.reprovision()

    try {
      expect(cleans).toBe(1)
      expect(second.stores.memory.items).toEqual(['seed'])
    } finally {
      await second.app.close()
    }
  })

  it('reprovision 先整体清空 store，再关旧实例、重新装配', async () => {
    const events: string[] = []
    const memory = defineStore({
      name: 'memory',
      create: (): MemoryValue => ({ items: [] }),
      clean: (value) => {
        events.push(`store:${value.items.join(',')}`)
        value.items = []
      },
      seeds: [
        seed(
          'seed',
          (value) => {
            value.items.push('seed')
          },
          undefined,
          () => {
            events.push('seed:clean')
          },
        ),
      ],
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })

    const first = await createTestServer(server)
    first.stores.memory.items.push('manual')

    const second = await first.reprovision()

    try {
      expect(events).toEqual(['store:seed,manual'])
      expect(second.stores.memory.items).toEqual(['seed'])
    } finally {
      await second.app.close()
    }
  })

  it('reprovision 重新装配时重放 seeds', async () => {
    let loads = 0
    const memory = defineStore({
      name: 'memory',
      create: (): MemoryValue => ({ items: [] }),
      seeds: [
        seed('seed', (value) => {
          loads += 1
          value.items.push('seed')
        }),
      ],
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })

    const first = await createTestServer(server)
    expect(loads).toBe(1)

    const second = await first.reprovision()

    try {
      expect(loads).toBe(2)
      expect(second.stores.memory.items).toEqual(['seed'])
    } finally {
      await second.app.close()
    }
  })

  it('装载后 configs 已重跑：seed 写数据后，同一次装配内读到新值', async () => {
    const memory = defineStore({
      name: 'memory',
      create: (): MemoryValue => ({ items: [] }),
      seeds: [
        seed('seed', (value) => {
          value.items.push('seeded')
        }),
      ],
    })
    const metrics = defineConfig({
      name: 'metrics',
      uses: [memory] as const,
      create: (ctx) => ({ count: ctx.stores.memory.items.length }),
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [metrics],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      expect(ts.configs.metrics.count).toBe(1)
    } finally {
      await ts.app.close()
    }
  })

  it('没有 seeds 时行为不变', async () => {
    const server = defineServer({
      modules: {
        stores: [defineMemory()],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      expect(ts.stores.memory.items).toEqual([])
    } finally {
      await ts.app.close()
    }
  })
})

describe('startServer 的环境过滤', () => {
  it('生产只执行声明了 production 的 seed，不执行其它环境的 seed', async () => {
    process.env.ENV = 'production'
    process.env.DATABASE_URL = ''

    let testLoaded = false
    let productionLoaded = false
    const memory = defineStore({
      name: 'memory',
      create: () => ({}),
      seeds: [
        seed(
          'test-only',
          () => {
            testLoaded = true
          },
          undefined,
          undefined,
          ['test'],
        ),
        seed(
          'production-baseline',
          () => {
            productionLoaded = true
          },
          undefined,
          undefined,
          ['production'],
        ),
      ],
    })
    const server = defineServer({
      modules: {
        stores: [memory],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })

    const app = await startServer(server)
    await app.close()

    expect(testLoaded).toBe(false)
    expect(productionLoaded).toBe(true)
  })
})
