import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { catchIt } from '@taicode/common-base'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { AuthService } from '../../services/auth/auth.js'
import { AuthProvider } from '../../services/auth/context.js'
import { openExternal } from '../../core/builtin/platform/host.js'
import { SigninDialog, useSignin } from './index.js'

import type { WebSigninCheck, WebSigninTicket } from '../../core/builtin/auth/index.js'
import type { SigninApi, SigninApiError } from '../../services/auth/signin.js'

vi.mock('../../core/builtin/platform/host.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/builtin/platform/host.js')>()
  return { ...actual, openExternal: vi.fn() }
})

const signinUrl = 'https://account.example.com/sign-in'
const openExternalMock = vi.mocked(openExternal)

beforeAll(() => {
  if (typeof ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as typeof ResizeObserver
  }
})

function createAuth() {
  let signedIn = false
  const loader = vi.fn(async () => ({
    user: signedIn ? { id: 'user-1' } : null,
    permissions: signedIn
      ? [{ service: 'notice', operationId: 'read', effect: 'Allow' as const }]
      : [],
  }))
  const checkStatus: SigninApi['checkStatus'] = vi.fn(async () => {
    signedIn = true
    return catchIt<WebSigninCheck, SigninApiError>(Promise.resolve({
      status: 'Finished',
      token: 'token-1',
    }))
  })
  const auth = new AuthService({
    loader,
    signin: {
      pollInterval: 10,
      successDisplayDuration: 0,
      applySignin: () => catchIt<WebSigninTicket, SigninApiError>(Promise.resolve({
          ticket: 'ticket-1',
          signinUrl,
          expiredTime: new Date(Date.now() + 60_000),
      })),
      checkStatus,
    },
  })
  return { auth, loader, checkStatus }
}

beforeEach(() => {
  localStorage.clear()
  openExternalMock.mockClear()
})

describe('SigninDialog', () => {
  it('挂载时通过 auth.signin 恢复待登录票据', async () => {
    const checkStatus: SigninApi['checkStatus'] = vi.fn(async () => (
      catchIt<WebSigninCheck, SigninApiError>(Promise.resolve({ status: 'Pending' }))
    ))
    const auth = new AuthService({
      loader: async () => ({ user: null, permissions: [] }),
      signin: {
        pollInterval: 60_000,
        applySignin: () => catchIt<WebSigninTicket, SigninApiError>(Promise.resolve({
          ticket: 'ticket-new',
          signinUrl,
          expiredTime: new Date(Date.now() + 60_000),
        })),
        checkStatus,
      },
    })
    localStorage.setItem('__signin_service_state__', JSON.stringify({
      ticket: {
        ticket: 'ticket-restored',
        signinUrl,
        expiredTime: new Date(Date.now() + 60_000).toISOString(),
      },
      dialogStatus: 'waiting',
      errorMessage: '',
      timestamp: Date.now(),
    }))

    render(
      <AuthProvider service={auth}>
        <SigninDialog />
      </AuthProvider>,
    )

    await waitFor(() => { expect(auth.signin?.isDialogOpen).toBe(true) })
    expect(checkStatus).toHaveBeenCalledWith('ticket-restored')
    auth.dispose()
  })

  it('直接通过应用级 auth service 发起登录', async () => {
    const { auth } = createAuth()

    function LoginButton() {
      const { signin } = useSignin()
      return <button type="button" onClick={() => void signin()}>登录</button>
    }

    render(
      <AuthProvider service={auth}>
        <LoginButton />
        <SigninDialog />
      </AuthProvider>,
    )

    await act(async () => { await auth.load() })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    await waitFor(() => { expect(openExternalMock).toHaveBeenCalledWith(signinUrl) })
  })

  it('登录成功后刷新同一 auth service 的用户与权限快照', async () => {
    const { auth, loader } = createAuth()

    await auth.load()
    expect(auth.authenticated).toBe(false)
    expect(loader).toHaveBeenCalledTimes(1)

    await auth.signin?.start()

    await waitFor(() => { expect(auth.authenticated).toBe(true) })
    expect(loader).toHaveBeenCalledTimes(2)
    expect(auth.can('notice', 'read')).toBe(true)
  })
})
