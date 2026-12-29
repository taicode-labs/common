import { describe, expect, it, vi } from 'vitest'

import { DefaultAuthService } from '../../builtin/auth/service.js'
import { createMemoryKeyValueStore } from '../../builtin/platform/store.js'
import { AccessDeniedError } from '../router/runtime/access-error.js'
import { defineAuth, createAuthGuard } from './auth.js'

import type { CatchResult } from '@taicode/common-base'
import type { Access, AuthService } from '../../builtin/auth/index.js'
import type { SigninApiError } from '../../builtin/auth/signin.js'
import type { GuardContext } from '../router/guard.js'
import type { ServiceModule } from '../unit/define.js'

interface TestUser {
  readonly id: string
}

const USER: TestUser = { id: 'user-1' }

function ok<T>(value: T): CatchResult<T, SigninApiError> {
  return { value, isError: () => false } as CatchResult<T, SigninApiError>
}

type AuthModule = ServiceModule<'auth', AuthService>

function createContext(
  auth: AuthService,
  access?: Access,
): GuardContext<[AuthModule]> {
  return {
    match: {
      kind: 'page',
      path: '/reports',
      pattern: '/reports',
      href: '/reports',
      chain: [],
      leaf: {} as never,
      meta: {},
      ...(access === undefined ? {} : { access }),
      params: {},
      rawSearch: {},
      search: {},
      hash: '',
    },
    services: { auth } as never,
    signal: new AbortController().signal,
  }
}

function createAuth(
  user: TestUser | null,
  permissions: Array<{ service: string; operationId: string; effect: 'Allow' | 'Deny' }> = [],
) {
  return new DefaultAuthService<TestUser>({
    loader: async () => ({ user, permissions }),
  })
}

function createConfig() {
  return defineAuth({
    provider: {
      loadSession: async () => ({ user: USER, permissions: [] }),
    },
  })
}

describe('defineAuth', () => {
  it('校验 provider 与成对票据能力', () => {
    expect(() => defineAuth({} as never)).toThrow(/缺少 provider/)
    expect(() => defineAuth({
      provider: {
        loadSession: async () => ({ user: USER, permissions: [] }),
        requestTicket: async () => ({
          ticket: 'ticket',
          signinUrl: 'https://example.com/signin',
          expiredTime: Date.now() + 60_000,
        }),
      },
    } as never)).toThrow(/必须成对声明/)
    expect(createConfig()).toBeDefined()
  })
})

describe('createAuthGuard', () => {
  it('没有 access 声明或 public 时不加载 auth service', async () => {
    const auth = createAuth(USER)
    const load = vi.spyOn(auth, 'load')
    const guard = createAuthGuard(createConfig())

    await guard.run(createContext(auth))
    await guard.run(createContext(auth, 'public'))

    expect(load).not.toHaveBeenCalled()
  })

  it('anonymous 与无权限都交给内核访问页处理', async () => {
    const config = createConfig()
    const guard = createAuthGuard(config)

    await expect(guard.run(createContext(createAuth(null), 'authenticated')))
      .rejects.toMatchObject({ kind: 'unauthenticated' })
    await expect(guard.run(createContext(createAuth(USER), 'report:read')))
      .rejects.toMatchObject({ kind: 'denied' })
  })

  it('按单个权限键、AND 与 anyOf 判定', async () => {
    const auth = createAuth(USER, [
      { service: 'account', operationId: 'queryAnyUser', effect: 'Allow' },
    ])
    const guard = createAuthGuard(createConfig())
    const requirements = [
      'account:queryAnyUser',
      'account:listAnyUserLabel',
    ] as const

    await expect(guard.run(createContext(auth, 'account:queryAnyUser'))).resolves.toBeUndefined()
    await expect(guard.run(createContext(auth, requirements)))
      .rejects.toBeInstanceOf(AccessDeniedError)
    await expect(guard.run(createContext(auth, { anyOf: requirements }))).resolves.toBeUndefined()
  })
})

describe('DefaultAuthService signOut', () => {
  it('远端撤销失败也清空本地会话', async () => {
    const revokeSession = vi.fn(async () => {
      throw new Error('revoke failed')
    })
    const auth = new DefaultAuthService<TestUser>({
      loader: async () => ({ user: USER, permissions: [] }),
      revokeSession,
    })
    await auth.load()

    await expect(auth.signOut()).rejects.toThrow('revoke failed')
    expect(revokeSession).toHaveBeenCalledOnce()
    expect(auth.ready).toBe(false)
    expect(auth.user).toBeNull()
    expect(auth.authenticated).toBe(false)
  })
})

describe('DefaultAuthService 登录弹窗', () => {
  it('已登录时关闭刷新后恢复的等待弹窗并清理持久化状态', async () => {
    const store = createMemoryKeyValueStore({
      '__signin_service_state__': JSON.stringify({
        ticket: {
          ticket: 'ticket-1',
          signinUrl: 'https://example.com/signin',
          expiredTime: new Date(Date.now() + 60_000).toISOString(),
        },
        dialogStatus: 'waiting',
        errorMessage: '',
        timestamp: Date.now(),
      }),
    })
    const checkStatus = vi.fn(async () => ok({ status: 'Pending' as const }))
    const auth = new DefaultAuthService<TestUser>({
      loader: async () => ({ user: USER, permissions: [] }),
      signin: {
        store,
        pollInterval: 10,
        applySignin: async () => ok({
          ticket: 'ticket-2',
          signinUrl: 'https://example.com/signin',
          expiredTime: new Date(Date.now() + 60_000).toISOString(),
        }),
        checkStatus,
      },
    })

    await auth.load()

    expect(auth.authenticated).toBe(true)
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(auth.signin?.isDialogOpen).toBe(false)
    expect(store.get('__signin_service_state__')).toBeNull()

    const settledCount = checkStatus.mock.calls.length
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(checkStatus.mock.calls.length).toBe(settledCount)

    auth.dispose()
  })
})
