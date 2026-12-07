import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { AuthService } from './auth.js'
import { AuthProvider } from './context.js'
import { PermissionGuard } from './permission-guard.js'

const USER = { id: 'user-1' }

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
      <AuthProvider service={auth}>
        <PermissionGuard permission="notice:read" loadingFallback={<span>loading</span>}>
          <span>allowed</span>
        </PermissionGuard>
      </AuthProvider>,
    )

    expect(screen.getByText('loading')).toBeTruthy()
    expect(screen.queryByText('allowed')).toBeNull()
    await waitFor(() => { expect(screen.getByText('allowed')).toBeTruthy() })
  })

  it('无权时渲染 fallback，默认隐藏 children', async () => {
    const auth = new AuthService({ loader: async () => ({ user: USER, permissions: [] }) })

    render(
      <AuthProvider service={auth}>
        <PermissionGuard permission="notice:write" fallback={<span>denied</span>}>
          <span>hidden</span>
        </PermissionGuard>
      </AuthProvider>,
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
      <AuthProvider service={auth}>
        <PermissionGuard
          permission={['notice:write', 'notice:read']}
          mode="any"
        >
          <span>mixed</span>
        </PermissionGuard>
      </AuthProvider>,
    )

    await waitFor(() => { expect(screen.getByText('mixed')).toBeTruthy() })
  })
})
