import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { WebCoreContext } from '../../design/router/runtime/context.js'
import { browserPlatform } from '../platform/index.js'
import { toaster } from '../toast/index.js'
import { AuthService } from './service.js'
import { PermissionGuard } from './permission-guard.js'

import type { ReactNode } from 'react'
import type { RuntimeCore } from '../../design/router/runtime/context.js'
import type { WebAuthService } from './index.js'

const USER = { id: 'user-1' }

interface AuthTestProviderProps {
  readonly auth: WebAuthService
  readonly children: ReactNode
}

function AuthTestProvider(props: AuthTestProviderProps) {
  const core: RuntimeCore = {
    env: {},
    router: null as never,
    services: {},
    auth: props.auth,
    toaster,
    platform: browserPlatform,
  }
  return <WebCoreContext.Provider value={core}>{props.children}</WebCoreContext.Provider>
}

describe('PermissionGuard', () => {
  it('加载期间不渲染受保护内容，加载完成后按权限展示', async () => {
    const auth = new AuthService({
      loader: async () => ({
        user: USER,
        permissions: [
          { service: 'notice', operationId: 'read', effect: 'Allow' },
        ],
      }),
    })
    render(
      <AuthTestProvider auth={auth}>
        <PermissionGuard permission="notice:read" loadingFallback={<span>loading</span>}>
          <span>allowed</span>
        </PermissionGuard>
      </AuthTestProvider>,
    )

    expect(screen.getByText('loading')).toBeTruthy()
    expect(screen.queryByText('allowed')).toBeNull()
    await waitFor(() => { expect(screen.getByText('allowed')).toBeTruthy() })
  })

  it('无权时渲染 fallback，默认隐藏 children', async () => {
    const auth = new AuthService({ loader: async () => ({ user: USER, permissions: [] }) })

    render(
      <AuthTestProvider auth={auth}>
        <PermissionGuard permission="notice:write" fallback={<span>denied</span>}>
          <span>hidden</span>
        </PermissionGuard>
      </AuthTestProvider>,
    )

    await waitFor(() => { expect(screen.getByText('denied')).toBeTruthy() })
    expect(screen.queryByText('hidden')).toBeNull()
  })

  it('支持 any 组合', async () => {
    const auth = new AuthService({
      loader: async () => ({
        user: USER,
        permissions: [
          { service: 'notice', operationId: 'read', effect: 'Allow' },
        ],
      }),
    })

    render(
      <AuthTestProvider auth={auth}>
        <PermissionGuard
          permission={['notice:write', 'notice:read']}
          mode="any"
        >
          <span>mixed</span>
        </PermissionGuard>
      </AuthTestProvider>,
    )

    await waitFor(() => { expect(screen.getByText('mixed')).toBeTruthy() })
  })
})
