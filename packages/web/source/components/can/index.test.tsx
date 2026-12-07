import '@testing-library/jest-dom/vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { AuthService } from '../../core/builtin/auth/service.js'
import { browserPlatform } from '../../core/builtin/platform/index.js'
import { toaster } from '../../core/builtin/toast/index.js'
import { WebCoreContext } from '../../core/design/router/runtime/context.js'
import { Can } from './index.js'

import type { ReactNode } from 'react'
import type { RuntimeCore } from '../../core/design/router/runtime/context.js'
import type { WebAuthService } from '../../core/builtin/auth/index.js'

function renderCan(auth: WebAuthService, node: ReactNode) {
  const core: RuntimeCore = {
    env: {},
    router: null as never,
    services: {},
    auth,
    toaster,
    platform: browserPlatform,
  }

  return render(
    <WebCoreContext.Provider value={core}>
      {node}
    </WebCoreContext.Provider>,
  )
}

describe('Can', () => {
  it('auth 快照加载完成后按接口权限展示内容', async () => {
    const auth = new AuthService({
      loader: async () => ({
        user: { id: 'user-1' },
        permissions: [
          { service: 'notice', operationId: 'read', effect: 'Allow' as const },
        ],
      }),
    })

    renderCan(
      auth,
      <Can service="notice" operationId="read" fallback={<span>loading</span>}>
        <span>allowed</span>
      </Can>,
    )

    expect(screen.getByText('loading')).toBeInTheDocument()
    await waitFor(() => { expect(screen.getByText('allowed')).toBeInTheDocument() })
  })

  it('缺少权限时只渲染 fallback', async () => {
    const auth = new AuthService({
      loader: async () => ({ user: { id: 'user-1' }, permissions: [] }),
    })

    renderCan(
      auth,
      <Can service="notice" operationId="write" fallback={<span>denied</span>}>
        <span>hidden</span>
      </Can>,
    )

    await waitFor(() => {
      expect(screen.getByText('denied')).toBeInTheDocument()
      expect(screen.queryByText('hidden')).not.toBeInTheDocument()
    })
  })
})
