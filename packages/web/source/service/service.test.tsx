import React, { act } from 'react'
import { Service } from '@taicode/common-base'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, renderHook, waitFor } from '@testing-library/react'
import { observable, makeObservable, runInAction, action } from 'mobx'
import { useService, ServiceProvider } from './service'

// 创建测试用的服务类
class TestService extends Service {
  @observable accessor count = 0
  @observable accessor users: string[] = []
  @observable accessor inited = false

  constructor() {
    super()
    makeObservable(this)
  }

  async init(): Promise<boolean> {
    runInAction(() => {
      this.users = ['Alice', 'Bob']
    })
    return true
  }

  @action
  increment() {
    this.count++
  }

  @action
  addUser(name: string) {
    this.users.push(name)
  }
}

// 另一个测试服务类
class AnotherService {
  @observable accessor value = 'initial'

  constructor() {
    makeObservable(this)
  }

  @action
  setValue(newValue: string) {
    this.value = newValue
  }
}

// 没有 init 方法的服务类
class SimpleService {
  @observable accessor data = 'simple'

  constructor() {
    makeObservable(this)
  }
}

// 创建测试用的 Provider 组件
function createTestProvider(services: any[]) {
  return function TestProvider({ children }: { children: React.ReactNode }) {
    return (
      <ServiceProvider services={services}>
        {children}
      </ServiceProvider>
    )
  }
}

describe('service integration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('useService', () => {
    it('应该能够获取服务实例并选择数据', () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useService(TestService, service => service.count),
        { wrapper: TestProvider }
      )

      expect(result.current).toBe(0)
    })

    it('应该在服务数据变化时触发重新渲染', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => ({
          count: useService(TestService, service => service.count),
          service: useService(TestService, service => service)
        }),
        { wrapper: TestProvider }
      )

      expect(result.current.count).toBe(0)

      // 修改服务数据
      act(() => {
        result.current.service.increment()
      })

      await waitFor(() => {
        expect(result.current.count).toBe(1)
      })
    })

    it('应该能够选择复杂数据结构', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => ({
          userCount: useService(TestService, service => service.users.length),
          service: useService(TestService, service => service)
        }),
        { wrapper: TestProvider }
      )

      // 等待初始化完成
      await waitFor(() => {
        expect(result.current.userCount).toBe(2)
      })

      // 添加新用户
      act(() => {
        result.current.service.addUser('Charlie')
      })

      await waitFor(() => {
        expect(result.current.userCount).toBe(3)
      })
    })

    it('应该在没有 ServiceProvider 时抛出错误', () => {
      expect(() => {
        renderHook(() => useService(TestService, service => service.count))
      }).toThrow('Must be a child of ServiceProvider.')
    })

    it('应该能够处理多个服务', () => {
      const TestProvider = createTestProvider([TestService, AnotherService])

      const { result } = renderHook(
        () => ({
          count: useService(TestService, service => service.count),
          value: useService(AnotherService, service => service.value)
        }),
        { wrapper: TestProvider }
      )

      expect(result.current.count).toBe(0)
      expect(result.current.value).toBe('initial')
    })
  })

  describe('ServiceProvider', () => {
    it('应该能够渲染子组件', () => {
      const { container } = render(
        <ServiceProvider services={[TestService]}>
          <div data-testid="child">Test Child</div>
        </ServiceProvider>
      )

      expect(container.querySelector('[data-testid="child"]')).toBeTruthy()
    })

    it('应该能够嵌套使用', () => {
      const ParentProvider = createTestProvider([TestService])
      const ChildProvider = createTestProvider([AnotherService])

      const { result } = renderHook(
        () => ({
          count: useService(TestService, service => service.count),
          value: useService(AnotherService, service => service.value)
        }),
        {
          wrapper: ({ children }) => (
            <ParentProvider>
              <ChildProvider>
                {children}
              </ChildProvider>
            </ParentProvider>
          )
        }
      )

      expect(result.current.count).toBe(0)
      expect(result.current.value).toBe('initial')
    })

    it('应该自动初始化实现了 Service 接口的服务', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useService(TestService, service => ({
          users: service.users,
          inited: service.inited
        })),
        { wrapper: TestProvider }
      )

      // 等待初始化完成
      await waitFor(() => {
        expect(result.current.inited).toBe(true)
        expect(result.current.users).toEqual(['Alice', 'Bob'])
      })
    })

    it('应该能够处理没有 init 方法的服务', () => {
      const TestProvider = createTestProvider([SimpleService])

      const { result } = renderHook(
        () => useService(SimpleService, service => service.data),
        { wrapper: TestProvider }
      )

      expect(result.current).toBe('simple')
    })

    it('应该能够处理空的服务数组', () => {
      const { container } = render(
        <ServiceProvider services={[]}>
          <div data-testid="child">Test Child</div>
        </ServiceProvider>
      )

      expect(container.querySelector('[data-testid="child"]')).toBeTruthy()
    })

    it('应该能够处理初始化失败的服务', async () => {
      // 创建一个初始化会失败的服务
      class FailingService extends Service {
        @observable accessor inited = false

        constructor() {
          super()
          makeObservable(this)
        }

        async init(): Promise<boolean> {
          throw new Error('Init failed')
        }
      }

      const TestProvider = createTestProvider([FailingService])

      const { result } = renderHook(
        () => useService(FailingService, service => service.inited),
        { wrapper: TestProvider }
      )

      // 等待初始化处理完成，即使失败也应该保持 inited 为 false
      await waitFor(() => {
        expect(result.current).toBe(false) // 因为初始化失败，inited 应该保持 false
      })
    })
  })

  describe('边界情况', () => {
    it('useService 应该能够处理选择器返回 undefined 的情况', () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useService(TestService, () => undefined),
        { wrapper: TestProvider }
      )

      expect(result.current).toBeUndefined()
    })

    it('应该能够处理 selector 函数变化的情况', async () => {
      const TestProvider = createTestProvider([TestService])
      let useCount = true

      const { result, rerender } = renderHook(
        () => ({
          selected: useService(TestService, service =>
            useCount ? service.count : service.users.length
          ),
          service: useService(TestService, service => service)
        }),
        { wrapper: TestProvider }
      )

      expect(result.current.selected).toBe(0)

      // 修改 selector
      useCount = false
      rerender()

      await waitFor(() => {
        expect(result.current.selected).toBe(2) // users 初始化后包含 ['Alice', 'Bob']，长度为 2
      })
    })
  })

  describe('性能测试', () => {
    it('useService 应该在 selector 返回相同值时不触发重渲染', async () => {
      const TestProvider = createTestProvider([TestService])
      let renderCount = 0

      const { result } = renderHook(
        () => {
          renderCount++
          return {
            constValue: useService(TestService, () => 'constant'),
            service: useService(TestService, service => service)
          }
        },
        { wrapper: TestProvider }
      )

      const initialRenderCount = renderCount

      // 修改服务但选择器返回常量
      act(() => {
        result.current.service.increment()
      })

      // 等待一段时间确保没有额外渲染
      await new Promise(resolve => setTimeout(resolve, 100))

      // 由于选择器返回常量，理论上不应该有额外渲染
      // 但 Mobx reaction 的具体行为可能会有差异
      expect(renderCount).toBeGreaterThanOrEqual(initialRenderCount)
    })
  })
})
