import { act, fireEvent, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { UserError } from '@taicode/common-base'

import type { ErrorCatalog } from '../errors/index.js'
import { useAction, useErrorText } from './index.js'
import { defineApp } from '../../design/app/define.js'
import { mountApp } from '../../design/app/mount.js'
import { browserPlatform } from '../platform/index.js'
import { defineRoute } from '../../design/router/route.js'

const catalog = {
  default: {
    'zh-CN': '请求失败，请稍后重试',
    'en-US': 'The request failed. Please try again.',
  },
  codes: {
    TOO_MANY_REQUESTS: {
      messages: {
        'zh-CN': '请求过于频繁，请稍后再试',
        'en-US': 'Too many requests, please try again later',
      },
    },
    PRESERVE_SERVER_MESSAGE: null,
  },
} satisfies ErrorCatalog

describe('useAction', () => {
  it('捕获异常并返回原始错误对象，不向页面 reject', async () => {
    let result: unknown
    const failure = new UserError('TOO_MANY_REQUESTS', { retryAfter: 30 }, '请求过于频繁')

    function Page() {
      const action = useAction({
        presentation: 'inline',
        run: async () => { throw failure },
      })
      const text = useErrorText(action.error)
      return (
        <main>
          <button
            type="button"
            onClick={() => {
              void action.run().then((next) => { result = next })
            }}
          >
            run
          </button>
          <span>{text}</span>
        </main>
      )
    }

    window.history.replaceState({}, '', '/')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: Page })],
      },
      runtime: {
        error: { catalog },
      },
    }), browserPlatform, { container, env: {} }))

    fireEvent.click(container.querySelector('button') as HTMLButtonElement)
    await waitFor(() => {
      expect(container.textContent).toContain('请求过于频繁，请稍后再试')
    })
    expect(result).toMatchObject({ ok: false })
    expect((result as { readonly error: unknown }).error).toBe(failure)

    await act(async () => { await mount.unmount() })
  })

  it('global action 默认由框架消费为 toast', async () => {
    const failure = new UserError('TOO_MANY_REQUESTS', { retryAfter: 30 }, '请求过于频繁')
    function Page() {
      const action = useAction({
        run: async () => { throw failure },
      })
      return <button type="button" onClick={() => void action.run()}>run</button>
    }

    window.history.replaceState({}, '', '/')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: Page })],
      },
      runtime: {
        error: { catalog },
      },
    }), browserPlatform, { container, env: {} }))

    fireEvent.click(container.querySelector('button') as HTMLButtonElement)
    await waitFor(() => {
      expect(document.body.textContent).toContain('请求过于频繁，请稍后再试')
    })

    await act(async () => { await mount.unmount() })
    container.remove()
  })

  it('并发调用只让最后一次结算更新状态，reset 会废弃在途结果', async () => {
    const resolvers: Array<(value: string) => void> = []
    let action: ReturnType<typeof useAction<string, [string]>> | undefined

    function Page() {
      action = useAction({
        presentation: 'silent',
        run: (value: string) => new Promise<string>((resolve) => {
          resolvers.push(() => resolve(value))
        }),
      })
      return <span>{action.loading ? 'loading' : action.data ?? 'idle'}</span>
    }

    window.history.replaceState({}, '', '/')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: Page })],
      },
    }), browserPlatform, { container, env: {} }))

    let first: Promise<unknown> | undefined
    let second: Promise<unknown> | undefined
    await act(async () => {
      first = action?.run('first')
      second = action?.run('second')
    })
    await act(async () => {
      resolvers[1]?.('second')
      await second
      resolvers[0]?.('first')
      await first
    })
    expect(container.textContent).toBe('second')
    expect(action?.loading).toBe(false)

    let pending: Promise<unknown> | undefined
    await act(async () => { pending = action?.run('third') })
    act(() => action?.reset())
    await act(async () => {
      resolvers[2]?.('third')
      await pending
    })
    expect(container.textContent).toBe('idle')
    expect(action?.loading).toBe(false)

    await act(async () => { await mount.unmount() })
  })
})
