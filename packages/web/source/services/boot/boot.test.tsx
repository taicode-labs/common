import { defineModule, defineStage } from '@taicode/common-base/boot'
import { act, render, screen, waitFor } from '@testing-library/react'
import { makeObservable, observable, runInAction } from 'mobx'
import React from 'react'
import { describe, expect, it, vi } from 'vitest'

import { BootProvider } from './context.js'
import { fromClass, ServiceInitError } from './from-class.js'
import { useModule, useScopedModule } from './hooks.js'

import type { BootDefinition } from '@taicode/common-base/boot'

function definitionOf(stages: BootDefinition['stages']): BootDefinition {
  return { stages }
}

class TestErrorBoundary extends React.Component<{ onError: (error: Error) => void; children: React.ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: Error) {
    this.props.onError(error)
  }

  override render() {
    return this.state.failed ? null : this.props.children
  }
}

describe('web BootProvider', () => {
  it('初始化完成前渲染 fallback，完成后渲染 children', async () => {
    const init = vi.fn()
    const definition = definitionOf([
      defineStage('services', [
        defineModule('value', () => 'ready', { init }),
      ]),
    ])

    function Probe() {
      return <span>{useModule<string>('value')}</span>
    }

    render(
      <BootProvider definition={definition} fallback={<span>loading</span>}>
        <Probe />
      </BootProvider>,
    )

    expect(screen.getByText('loading')).toBeTruthy()
    expect(await screen.findByText('ready')).toBeTruthy()
    expect(init).toHaveBeenCalledTimes(1)
  })

  it('useModule 的 selector 跟随 MobX observable 更新', async () => {
    class Counter {
      count = 0

      constructor() {
        makeObservable(this, { count: observable })
      }
    }

    let counter: Counter | undefined
    const definition = definitionOf([
      defineStage('services', [defineModule(Counter, () => (counter = new Counter()))]),
    ])

    function Probe() {
      const count = useModule<Counter, number>(Counter, service => service.count)
      return <span data-testid="count">{count}</span>
    }

    render(
      <BootProvider definition={definition}>
        <Probe />
      </BootProvider>,
    )

    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('0'))

    act(() => {
      runInAction(() => {
        counter!.count = 2
      })
    })

    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('2'))
  })

  it('overrides 优先返回现成实例，且不触发生命周期', async () => {
    const init = vi.fn()
    const override = { name: 'override' }
    const definition = definitionOf([
      defineStage('services', [
        defineModule('value', () => ({ name: 'created' }), { init }),
      ]),
    ])
    const overrides = [['value', override] as const]

    function Probe() {
      return <span>{useModule<{ name: string }>('value').name}</span>
    }

    render(
      <BootProvider definition={definition} overrides={overrides}>
        <Probe />
      </BootProvider>,
    )

    expect(await screen.findByText('override')).toBeTruthy()
    expect(init).not.toHaveBeenCalled()
  })

  it('fromClass：init 返回 false 时抛出 ServiceInitError', async () => {
    class FailingService {
      inited = false

      async init(): Promise<boolean> {
        return false
      }
    }

    const definition = definitionOf([
      defineStage('services', [fromClass(FailingService, FailingService)]),
    ])
    const onError = vi.fn()

    function Probe() {
      useModule(FailingService)
      return null
    }

    // React 会把 boundary 捕获的错误再打一遍 console.error；测试里静音，避免污染输出
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      render(
        <TestErrorBoundary onError={onError}>
          <BootProvider definition={definition}>
            <Probe />
          </BootProvider>
        </TestErrorBoundary>,
      )

      await waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
      expect(onError.mock.calls[0][0]).toBeInstanceOf(ServiceInitError)
    } finally {
      consoleError.mockRestore()
    }
  })

  it('useScopedModule 在子作用域中创建模块', async () => {
    const parent = definitionOf([
      defineStage('base', [defineModule('base', () => 'base')]),
    ])
    const local = definitionOf([
      defineStage('local', [defineModule('local', () => ({ value: 42 }))]),
    ])

    function Probe() {
      const module = useScopedModule<{ value: number }>(local, 'local')
      return <span>{module?.value ?? 'loading'}</span>
    }

    render(
      <BootProvider definition={parent}>
        <Probe />
      </BootProvider>,
    )

    expect(await screen.findByText('42')).toBeTruthy()
  })
})
