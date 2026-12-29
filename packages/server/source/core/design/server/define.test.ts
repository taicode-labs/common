import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { definePlugin, defineServer } from './define.js'
import { defineRouter } from '../router.js'
import { defineConfig, defineService, defineStore } from '../unit/define.js'
import { assertRoleKey } from '../../builtin/schema/index.js'

import type { EnvOf } from './define.js'

const identity = { service: 'demo', title: 'Demo', version: '1.0.0' }

describe('defineServer', () => {
  it('只接受 manifest/modules 定义，不兼容旧字段', () => {
    expect(() => defineServer(undefined as never)).toThrow(/需要定义对象/)
    expect(() => defineServer({ manifest: { identity }, stores: [], routes: [] } as never)).toThrow(/需要 modules/)
    expect(() => defineServer({ modules: {} } as never)).toThrow(/需要 manifest/)
  })

  it('manifest.identity 的必填字段缺失时直接抛错', () => {
    expect(() => defineServer({
      manifest: { identity: { service: 'demo' } as never },
      modules: {},
    })).toThrow(/manifest\.identity/)
  })

  it('modules.auth 是固定契约，不接受 defineService 产物', () => {
    expect(() => defineServer({
      manifest: { identity },
      modules: { auth: {} as never },
    })).toThrow(/modules\.auth 缺少 create/)

    const oldAuthService = defineService({
      name: 'auth',
      create: () => ({
        verify: async () => ({}),
        registerOpenApi: async () => {},
      }),
    })
    expect(() => defineServer({
      manifest: { identity },
      modules: { auth: oldAuthService as never },
    })).toThrow(/不接受 defineService 产物/)
    expect(() => defineServer({
      manifest: { identity },
      modules: {
        services: [defineService({ name: 'auth', create: () => ({}) })],
      },
    })).toThrow(/不能声明名为 "auth" 的 service/)

    expect(() => defineServer({
      manifest: { identity },
      modules: {
        auth: {
          create: () => ({
            verify: async () => ({}),
            registerOpenApi: async () => {},
          }),
        },
      },
    })).not.toThrow()
  })

  it('模块槽位既接受单值也接受数组，非法槽位仍报错', () => {
    const database = defineStore({ name: 'database', create: () => ({}) })
    const server = defineServer({
      manifest: { identity },
      modules: {
        stores: database,
        routes: [],
      },
    })
    expect(server.definition.modules.stores).toEqual([database])

    expect(() => defineServer({
      manifest: {
        identity,
        roles: {},
      },
      modules: {},
    } as never)).toThrow(/manifest\.roles 必须是数组/)
    expect(() => defineServer({
      manifest: { identity },
      modules: { plugins: {} } as never,
    })).toThrow(/modules\.plugins 必须是模块或模块数组/)
  })

  it('返回值是纯定义：品牌 + 归一化后的定义', () => {
    const database = defineStore({ name: 'database', create: () => ({}) })
    const settings = defineConfig({ name: 'settings', create: () => ({}) })
    const userService = defineService({ name: 'user', create: () => ({}) })

    const role = { key: 'demo/basic', name: '基础用户', description: '只读', global: false } as const
    const server = defineServer({
      manifest: {
        identity,
        roles: [role],
      },
      modules: {
        stores: [database],
        configs: [settings],
        services: [userService],
      },
    })

    expect(server.__brand).toBe('taicode.server')
    expect(server.definition.modules.stores).toEqual([database])
    expect(server.definition.manifest.roles).toEqual([role])
    expect(server.definition.modules.routes).toEqual([])
  })

  it('角色 key 只允许内置 key 或本服务命名空间', () => {
    for (const key of ['super-admin', 'public', 'service', 'banned', 'frozen', 'demo/basic', 'demo/user.read']) {
      expect(() => assertRoleKey('demo', key, 'test')).not.toThrow()
    }

    for (const key of ['basic', 'demo', 'demo/', 'other/basic', 'Demo/basic', 'demo/basic/extra']) {
      expect(() => assertRoleKey('demo', key, 'test'), key).toThrow(/不合法/)
    }
  })

  it('defineServer 校验 roles 与路由 access.roles 的角色 key', () => {
    const identityRoute = (roles: string[]) =>
      defineRouter({
        method: 'GET',
        path: '/hello',
        operationId: 'getHello',
        summary: '测试',
        access: { roles } as never,
        response: z.object({ ok: z.boolean() }),
        handler: () => ({ ok: true }),
      })

    expect(() =>
      defineServer({
        manifest: {
          identity,
          roles: [{ key: 'other/basic', name: '别人的角色', description: '', global: false }],
        },
        modules: {},
      }),
    ).toThrow(/defineServer\(\{ manifest: \{ roles \} \}\)/)

    expect(() =>
      defineServer({
        manifest: { identity },
        modules: { routes: identityRoute(['other/basic']) },
      }),
    ).toThrow(/路由 GET \/hello/)
  })

  it('definePlugin 产出与单元同形状的值对象，并校验 name / setup', () => {
    const plugin = definePlugin({ name: 'timing', setup: () => {} })

    expect(plugin.kind).toBe('plugin')
    expect(plugin.name).toBe('timing')
    expect(Object.isFrozen(plugin)).toBe(true)

    expect(() => definePlugin({ name: '', setup: () => {} })).toThrow(/缺少 name/)
    expect(() => definePlugin({ name: 'timing' } as never)).toThrow(/缺少 setup/)
    expect(() => definePlugin({ name: 'timing', uses: 'nope', setup: () => {} } as never)).toThrow(/uses 必须是数组/)
  })

  it('Env 由 store / config 单元推导，调用处不写泛型', () => {
    interface DemoEnv {
      readonly APP_GREETING?: string
    }

    const database = defineStore<'database', object, DemoEnv>({ name: 'database', create: () => ({}) })
    const settings = defineConfig<'settings', { readonly greeting: string }, [], DemoEnv>({
      name: 'settings',
      create: () => ({ greeting: 'hi' }),
    })

    const server = defineServer({
      manifest: { identity },
      modules: {
        stores: database,
        configs: settings,
      },
    })

    type Env = EnvOf<typeof server>
    // 编译期：Env 必须真的是 DemoEnv；数组与单值槽位都要推出同一结果
    const key: keyof Env = 'APP_GREETING'
    const env: Env = { APP_GREETING: 'hi' }

    expect(server.__brand).toBe('taicode.server')
    expect(key).toBe('APP_GREETING')
    expect(env.APP_GREETING).toBe('hi')
  })
})
