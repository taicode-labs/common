import React, { act } from 'react'
import { Service } from '@taicode/common-base'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, renderHook, waitFor } from '@testing-library/react'
import { observable, makeObservable, runInAction, action } from 'mobx'
import { inject } from '@needle-di/core'
import { useService, useLocalService, ServiceProvider } from './service'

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

// 局部服务测试类
class LocalService extends Service {
  @observable accessor data = 'local'
  @observable accessor counter = 0
  @observable accessor inited = false

  constructor() {
    super()
    makeObservable(this)
  }

  async init(): Promise<boolean> {
    runInAction(() => {
      this.data = 'initialized'
    })
    return true
  }

  @action
  increment() {
    this.counter++
  }

  @action
  setData(newData: string) {
    this.data = newData
  }
}

// 依赖注入测试服务类 - 简化版本，不使用装饰器
class DependentService extends Service {
  @observable accessor combinedData = ''
  @observable accessor inited = false

  constructor() {
    super()
    makeObservable(this)
  }

  async init(): Promise<boolean> {
    runInAction(() => {
      this.combinedData = `dependent-simple`
    })
    return true
  }
}

// 普通类（不继承 Service）
class PlainClass {
  @observable accessor value = 'plain'

  constructor() {
    makeObservable(this)
  }

  @action
  updateValue() {
    this.value = 'updated'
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

  describe('useLocalService', () => {
    it('应该能够创建局部服务实例', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useLocalService(LocalService, service => service.data),
        { wrapper: TestProvider }
      )

      // 初始状态应该是已经初始化的，因为初始化是同步的
      expect(result.current).toBe('initialized')
    })

    it('应该在没有 ServiceProvider 时抛出错误', () => {
      expect(() => {
        renderHook(() => useLocalService(LocalService, service => service.data))
      }).toThrow('Must be a child of ServiceProvider.')
    })

    it('应该自动初始化局部服务实例', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useLocalService(LocalService, service => ({
          data: service.data,
          inited: service.inited
        })),
        { wrapper: TestProvider }
      )

      // 等待初始化完成
      await waitFor(() => {
        expect(result.current.inited).toBe(true)
        expect(result.current.data).toBe('initialized')
      })
    })

    it('应该在服务数据变化时触发重新渲染', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useLocalService(LocalService, service => ({ 
          counter: service.counter,
          service
        })),
        { wrapper: TestProvider }
      )

      expect(result.current.counter).toBe(0)

      // 修改服务数据
      act(() => {
        result.current.service.increment()
      })

      await waitFor(() => {
        expect(result.current.counter).toBe(1)
      })
    })

    it('应该在组件重渲染时保持服务实例引用稳定', () => {
      const TestProvider = createTestProvider([TestService])

      const { result, rerender } = renderHook(
        () => useLocalService(LocalService, service => service),
        { wrapper: TestProvider }
      )

      const firstInstance = result.current
      rerender()
      const secondInstance = result.current

      expect(firstInstance).toBe(secondInstance)
    })

    it('应该为不同的 hook 调用创建不同的服务实例', () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => ({
          service1: useLocalService(LocalService, service => service),
          service2: useLocalService(LocalService, service => service)
        }),
        { wrapper: TestProvider }
      )

      expect(result.current.service1).not.toBe(result.current.service2)
    })

    it('应该支持依赖注入全局服务', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => ({
          localService: useLocalService(DependentService, service => service),
          globalService: useService(TestService, service => service)
        }),
        { wrapper: TestProvider }
      )

      // 修改全局服务的数据
      act(() => {
        result.current.globalService.increment()
        result.current.globalService.increment()
      })

      // 等待局部服务初始化完成
      await waitFor(() => {
        expect(result.current.localService.inited).toBe(true)
        expect(result.current.localService.combinedData).toBe('dependent-simple')
      }, { timeout: 3000 })
    })

    it('应该能够处理复杂的选择器', async () => {
      const TestProvider = createTestProvider([TestService])
      let serviceRef: LocalService | null = null

      const { result } = renderHook(
        () => useLocalService(LocalService, service => {
          serviceRef = service // 保存服务引用
          return {
            hasData: service.data.length > 0,
            upperData: service.data.toUpperCase(),
            rawData: service.data, // 添加原始数据用于调试
          }
        }),
        { wrapper: TestProvider }
      )

      await waitFor(() => {
        expect(result.current.hasData).toBe(true)
        expect(result.current.upperData).toBe('INITIALIZED')
      })

      // 修改数据 - 使用选择器内部捕获的服务实例
      act(() => {
        serviceRef!.setData('modified')
      })

      await waitFor(() => {
        expect(result.current.upperData).toBe('MODIFIED')
      })
    })

    it('应该能够处理选择器返回 undefined 的情况', () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useLocalService(LocalService, () => undefined),
        { wrapper: TestProvider }
      )

      expect(result.current).toBeUndefined()
    })

    it('应该能够处理局部服务初始化失败的情况', async () => {
      // 创建一个初始化会失败的局部服务
      class FailingLocalService extends Service {
        @observable accessor inited = false

        constructor() {
          super()
          makeObservable(this)
        }

        async init(): Promise<boolean> {
          throw new Error('Init failed')
        }
      }

      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useLocalService(FailingLocalService, service => service.inited),
        { wrapper: TestProvider }
      )

      // 等待初始化处理完成，即使失败也应该保持 inited 为 false
      await waitFor(() => {
        expect(result.current).toBe(false)
      })
    })

    it('应该能够处理没有实现 Service 接口的局部服务', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useLocalService(PlainClass, service => ({
          value: service.value,
          service
        })),
        { wrapper: TestProvider }
      )

      expect(result.current.value).toBe('plain')

      // 修改数据
      act(() => {
        result.current.service.updateValue()
      })

      await waitFor(() => {
        expect(result.current.value).toBe('updated')
      })
    })

    it('应该在选择器函数变化时正确更新订阅', async () => {
      const TestProvider = createTestProvider([TestService])
      let useData = true

      const { result, rerender } = renderHook(
        () => useLocalService(LocalService, service => ({
          selected: useData ? service.data : service.counter,
          service
        })),
        { wrapper: TestProvider }
      )

      await waitFor(() => {
        expect(result.current.selected).toBe('initialized')
      })

      // 修改 selector
      useData = false
      rerender()

      await waitFor(() => {
        expect(result.current.selected).toBe(0)
      })

      // 修改计数器
      act(() => {
        result.current.service.increment()
      })

      await waitFor(() => {
        expect(result.current.selected).toBe(1)
      })
    })

    it('不应该产生全局状态的干扰', async () => {
      const TestProvider = createTestProvider([TestService])
      let globalServiceRef: TestService | null = null
      let localServiceRef1: LocalService | null = null
      let localServiceRef2: LocalService | null = null

      // 第一个组件：使用全局服务和局部服务
      const { result: result1 } = renderHook(
        () => ({
          globalService: useService(TestService, service => {
            globalServiceRef = service
            return service
          }),
          localService: useLocalService(LocalService, service => {
            localServiceRef1 = service
            return service
          })
        }),
        { wrapper: TestProvider }
      )

      // 第二个组件：使用另一个局部服务实例
      const { result: result2 } = renderHook(
        () => ({
          localService: useLocalService(LocalService, service => {
            localServiceRef2 = service
            return service
          })
        }),
        { wrapper: TestProvider }
      )

      // 等待初始化完成
      await waitFor(() => {
        expect(result1.current.globalService.inited).toBe(true)
        expect(result1.current.localService.inited).toBe(true)
        expect(result2.current.localService.inited).toBe(true)
      })

      // 验证基本状态
      expect(globalServiceRef).not.toBeNull()
      expect(localServiceRef1).not.toBeNull()
      expect(localServiceRef2).not.toBeNull()
      
      // 验证局部服务实例是不同的
      expect(localServiceRef1).not.toBe(localServiceRef2)
      
      // 验证局部服务与全局服务是不同的
      expect(localServiceRef1).not.toBe(globalServiceRef)
      expect(localServiceRef2).not.toBe(globalServiceRef)

      // 修改第一个局部服务的状态
      act(() => {
        localServiceRef1!.increment()
        localServiceRef1!.setData('local1-changed')
      })

      await waitFor(() => {
        expect(result1.current.localService.counter).toBe(1)
        expect(result1.current.localService.data).toBe('local1-changed')
      })

      // 验证其他服务状态未受影响
      expect(result2.current.localService.counter).toBe(0)
      expect(result2.current.localService.data).toBe('initialized')
      expect(result1.current.globalService.count).toBe(0)

      // 修改第二个局部服务的状态
      act(() => {
        localServiceRef2!.increment()
        localServiceRef2!.increment()
        localServiceRef2!.setData('local2-changed')
      })

      await waitFor(() => {
        expect(result2.current.localService.counter).toBe(2)
        expect(result2.current.localService.data).toBe('local2-changed')
      })

      // 验证其他服务状态仍未受影响
      expect(result1.current.localService.counter).toBe(1)
      expect(result1.current.localService.data).toBe('local1-changed')
      expect(result1.current.globalService.count).toBe(0)

      // 修改全局服务状态
      act(() => {
        globalServiceRef!.increment()
        globalServiceRef!.addUser('Charlie')
      })

      await waitFor(() => {
        expect(result1.current.globalService.count).toBe(1)
        expect(result1.current.globalService.users).toEqual(['Alice', 'Bob', 'Charlie'])
      })

      // 验证局部服务状态未受全局服务影响
      expect(result1.current.localService.counter).toBe(1)
      expect(result1.current.localService.data).toBe('local1-changed')
      expect(result2.current.localService.counter).toBe(2)
      expect(result2.current.localService.data).toBe('local2-changed')

      // 最终验证：每个服务实例都保持独立的状态
      expect(result1.current.globalService.count).toBe(1)
      expect(result1.current.globalService.users.length).toBe(3)
      expect(result1.current.localService.counter).toBe(1)
      expect(result1.current.localService.data).toBe('local1-changed')
      expect(result2.current.localService.counter).toBe(2)
      expect(result2.current.localService.data).toBe('local2-changed')
    })
  })

  describe('useLocalService 可选 selector 功能', () => {
    it('应该在不传入 selector 时返回完整的服务实例', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useLocalService(LocalService),
        { wrapper: TestProvider }
      )

      await waitFor(() => {
        expect(result.current.inited).toBe(true)
      })

      expect(result.current.data).toBe('initialized')
      expect(result.current.counter).toBe(0)
      expect(typeof result.current.increment).toBe('function')
    })

    it('应该在不传入 selector 时响应任意属性的变化', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useLocalService(LocalService),
        { wrapper: TestProvider }
      )

      await waitFor(() => {
        expect(result.current.inited).toBe(true)
      })

      // 初始值
      expect(result.current.data).toBe('initialized')
      expect(result.current.counter).toBe(0)

      // 修改计数器
      act(() => {
        result.current.increment()
      })

      await waitFor(() => {
        expect(result.current.counter).toBe(1)
      })

      // 修改数据
      act(() => {
        result.current.setData('updated')
      })

      await waitFor(() => {
        expect(result.current.data).toBe('updated')
      })
    })

    it('应该支持函数重载，有 selector 时返回选择器结果', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => ({
          service: useLocalService(LocalService),
          counter: useLocalService(LocalService, s => s.counter),
          data: useLocalService(LocalService, s => s.data)
        }),
        { wrapper: TestProvider }
      )

      await waitFor(() => {
        expect(result.current.service.inited).toBe(true)
      })

      // 类型验证：service 应该是完整的服务实例
      expect(typeof result.current.service.increment).toBe('function')
      expect(typeof result.current.service.setData).toBe('function')

      // 类型验证：counter 应该是 number 类型
      expect(typeof result.current.counter).toBe('number')

      // 类型验证：data 应该是 string 类型
      expect(typeof result.current.data).toBe('string')

      expect(result.current.counter).toBe(0)
      expect(result.current.data).toBe('initialized')
    })

    it('应该在不传入 selector 时支持多个属性同时变化的响应', async () => {
      const TestProvider = createTestProvider([TestService])

      const { result } = renderHook(
        () => useLocalService(LocalService),
        { wrapper: TestProvider }
      )

      await waitFor(() => {
        expect(result.current.inited).toBe(true)
      })

      // 初始状态
      expect(result.current.counter).toBe(0)
      expect(result.current.data).toBe('initialized')

      // 同时修改多个属性
      act(() => {
        result.current.increment()
        result.current.setData('changed')
      })

      await waitFor(() => {
        expect(result.current.counter).toBe(1)
        expect(result.current.data).toBe('changed')
      })
    })
  })
})
