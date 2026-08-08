/**
 * React 服务层集成工具
 *
 * 本模块提供了在 React 应用中集成服务和状态管理（Mobx）的工具函数和组件。
 * 主要功能包括：
 * - 通过 useService Hook 使用全局注册的服务，并自动响应状态变化
 * - 通过 useLocalService Hook 创建局部服务实例，避免全局状态污染
 * - 通过 ServiceProvider 组件提供服务注册表上下文
 * - 自动初始化服务实例
 *
 * @example
 * ```tsx
 * // 1. 定义服务
 * class UserService extends Service {
 *   @observable users: User[] = []
 *   async init() { return true }
 * }
 *
 * // 2. 在根组件提供服务
 * function App() {
 *   return (
 *     <ServiceProvider services={[UserService]}>
 *       <UserList />
 *     </ServiceProvider>
 *   )
 * }
 *
 * // 3. 在组件中使用服务
 * function UserList() {
 *   const users = useService(UserService, s => s.users)
 *   return <div>{users.map(user => <div key={user.id}>{user.name}</div>)}</div>
 * }
 * ```
 */

import { reaction, runInAction } from 'mobx'
import { Service } from '@taicode/common-base'
import React, { useContext, useEffect, useMemo, useState, useRef, createElement } from 'react'

/**
 * 服务类构造函数类型
 */
type ServiceClass<T = unknown> = new (...args: any[]) => T

/**
 * 服务提供者条目：
 * - 服务类：由 ServiceProvider 惰性实例化为单例
 * - 值注入：{ provide, useValue } 直接复用已有实例
 */
type ServiceEntry<T = unknown> = ServiceClass<T> | { provide: ServiceClass<T>; useValue: T }

const INIT_RETURN_ERROR_MESSAGE = 'Service init must return a boolean value.'

class InvalidInitReturnError extends Error {
  constructor() {
    super(INIT_RETURN_ERROR_MESSAGE)
    this.name = 'InvalidInitReturnError'
  }
}

/**
 * 轻量级服务注册表，替代 DI 容器。
 * 以服务类为键，按需创建并缓存单例实例，支持父子级联查找。
 */
class ServiceRegistry {
  private readonly values = new Map<ServiceClass, unknown>()
  private readonly singletons = new Map<ServiceClass, unknown>()
  private readonly parent?: ServiceRegistry

  constructor(parent?: ServiceRegistry) {
    this.parent = parent
  }

  /** 注册值注入的服务实例 */
  setValue(provide: ServiceClass, value: unknown) {
    this.values.set(provide, value)
  }

  /** 在当前及父级注册表中查找已存在的实例 */
  private find(provide: ServiceClass): unknown | undefined {
    const value = this.values.get(provide)
    if (value !== undefined) return value
    const singleton = this.singletons.get(provide)
    if (singleton !== undefined) return singleton
    return this.parent?.find(provide)
  }

  /** 获取服务实例；若不存在则惰性创建并缓存单例 */
  get<T>(ServiceClass: ServiceClass<T>): T {
    const found = this.find(ServiceClass)
    if (found !== undefined) return found as T
    const instance = new ServiceClass()
    this.singletons.set(ServiceClass, instance)
    return instance as T
  }

  /** 创建全新的局部实例（不受父级影响），并缓存到当前注册表 */
  createLocal<T>(ServiceClass: ServiceClass<T>): T {
    const instance = new ServiceClass()
    this.singletons.set(ServiceClass, instance)
    return instance as T
  }
}

/**
 * React Context 用于传递服务注册表实例
 * 通过上下文在组件树中共享服务实例
 */
const ctx = React.createContext<ServiceRegistry | undefined>(undefined)

function setServiceInited(target: unknown, value: boolean) {
  runInAction(() => {
    if (target != null && typeof target === 'object') {
      (target as { inited?: boolean }).inited = value
    }
  })
}

function applyInitResult(target: unknown, result: unknown) {
  if (typeof result === 'boolean') {
    setServiceInited(target, result)
    return
  }

  setServiceInited(target, false)
  throw new InvalidInitReturnError()
}

async function initializeServiceInstance(target: unknown) {
  if (
    target == null ||
    typeof target !== 'object' ||
    !('init' in target) ||
    typeof (target as { init?: unknown }).init !== 'function'
  ) {
    return
  }

  const service = target as { init: () => unknown; inited?: boolean }

  if (service.inited === true) {
    return
  }

  try {
    const result = await service.init()
    applyInitResult(service, result)
  } catch (error) {
    if (error instanceof InvalidInitReturnError) {
      throw error
    }

    setServiceInited(service, false)
  }
}

/**
 * 使用服务 Hook
 *
 * 从服务注册表中获取指定的服务实例，支持可选的 selector 函数来选择需要的数据。
 * 当选择的数据发生变化时，组件会自动重新渲染。
 *
 * 特性：
 * - 从注册表获取单例服务实例
 * - 支持 Mobx 响应式更新
 * - 支持可选 selector，不传时监听整个服务的所有变化
 *
 * @template T 服务类型
 * @template U 选择器返回的数据类型
 * @param target 服务类，用于从注册表中获取服务实例
 * @param selector 可选的选择器函数。如果不传入，返回服务实例并监听所有 observable 属性变化
 * @returns 如果传入了 selector，返回选择器的结果；否则返回服务实例
 *
 * @throws {Error} 当组件不在 ServiceProvider 内部时抛出错误
 */
export function useService<T>(target: ServiceClass<T>): T
export function useService<T, U>(target: ServiceClass<T>, selector: (service: T) => U): U
export function useService<T, U = T>(target: ServiceClass<T>, selector?: (service: T) => U): T | U {
  const registry = useContext(ctx)
  const [, refresh] = useState({})

  useEffect(() => {
    if (registry == null) return

    const service = registry.get(target)

    const dispose = reaction(
      () => {
        if (!selector) {
          return service
        }

        const result = selector(service)

        if ((result as any) === service) {
          return service
        }

        return result
      },
      () => refresh({})
    )

    return dispose
  }, [registry, selector, target])

  if (registry == null) {
    throw new Error('Must be a child of ServiceProvider.')
  }

  const service = registry.get(target)
  return selector ? selector(service) : service as T
}

/**
 * 使用局部服务实例 Hook
 *
 * 创建指定服务的局部实例，避免全局状态污染。
 * 局部实例在 Hook 的整个生命周期内保持引用稳定，支持自动初始化和响应式更新。
 *
 * 特性：
 * - 创建局部服务实例，避免全局状态污染
 * - 在组件重渲染时保持实例引用稳定
 * - 自动初始化实现了 Service 接口的服务
 * - 支持 Mobx 响应式更新
 * - 支持可选 selector，不传时监听整个服务的所有变化
 *
 * @template T 服务类型
 * @template U 选择器返回的数据类型
 * @param ServiceClass 服务构造函数/类
 * @param selector 可选的选择器函数。如果不传入，返回服务实例并监听所有 observable 属性变化
 * @returns 如果传入了 selector，返回选择器的结果；否则返回服务实例
 *
 * @throws {Error} 当组件不在 ServiceProvider 内部时抛出错误
 */
export function useLocalService<T>(ServiceClass: ServiceClass<T>): T
export function useLocalService<T, U>(ServiceClass: ServiceClass<T>, selector: (service: T) => U): U
export function useLocalService<T, U = T>(ServiceClass: ServiceClass<T>, selector?: (service: T) => U): T | U {
  const parentRegistry = useContext(ctx)

  const serviceInstanceRef = useRef<T | null>(null)

  const [, refresh] = useState({})
  const [initError, setInitError] = useState<Error | null>(null)

  if (parentRegistry == null) {
    throw new Error('Must be a child of ServiceProvider.')
  }

  if (serviceInstanceRef.current == null) {
    const localRegistry = new ServiceRegistry(parentRegistry)
    serviceInstanceRef.current = localRegistry.createLocal(ServiceClass)
  }

  useEffect(() => {
    if (parentRegistry == null) return

    const service = serviceInstanceRef.current!

    const dispose = reaction(
      () => {
        if (!selector) {
          return service
        }

        const result = selector(service)

        if ((result as any) === service) {
          return service
        }

        return result
      },
      () => refresh({})
    )

    return dispose
  }, [parentRegistry, selector, ServiceClass])

  useEffect(() => {
    if (parentRegistry == null) return

    let disposed = false
    setInitError(prev => (prev === null ? prev : null))

    const service = serviceInstanceRef.current!

    initializeServiceInstance(service).catch((error) => {
      if (error instanceof InvalidInitReturnError && !disposed) {
        setInitError(error)
      }
    })

    return () => {
      disposed = true
    }
  }, [parentRegistry, ServiceClass])

  if (initError) {
    throw initError
  }

  return selector ? selector(serviceInstanceRef.current!) : serviceInstanceRef.current! as T
}

/**
 * ServiceProvider 组件的属性接口
 */
interface ServiceProviderProps {
  /**
   * 要注册到注册表中的服务条目
   * 支持两种方式：
   * 1. 类注入：直接传入服务类，ServiceProvider 会惰性实例化并自动初始化
   * 2. 值注入：传入 { provide, useValue }，直接复用已有实例
   */
  services: ServiceEntry[]
  /** 子组件 */
  children: React.ReactNode
}

/**
 * 服务提供者组件
 *
 * 为其子组件树提供服务注册表上下文，自动复用父级注册表并创建子注册表。
 * 支持容器层级结构，子注册表可以覆盖父级的服务。
 *
 * @param props 组件属性
 */
export function ServiceProvider(props: ServiceProviderProps) {
  const parentRegistry = useContext(ctx)
  const { children, services } = props

  const registry = useMemo(() => {
    const currentRegistry = new ServiceRegistry(parentRegistry)

    services.forEach(service => {
      if (service != null && typeof service === 'object' && 'provide' in service && 'useValue' in service) {
        currentRegistry.setValue(service.provide, service.useValue)
      }
    })

    return currentRegistry
  }, [parentRegistry, services])

  const init = createElement(
    InitService,
    { services, children }
  )

  return createElement(
    ctx.Provider,
    { value: registry, children: registry ? init : null }
  )
}

/**
 * 服务初始化组件
 *
 * 在组件挂载时自动初始化实现了 Service 接口的类注入服务实例。
 *
 * 初始化流程：
 * 1. 跳过值注入的服务（它们应该在传入前已经初始化）
 * 2. 从注册表获取服务实例（仅类注入的服务）
 * 3. 检查服务是否实现了 Service 接口（有 init 方法）
 * 4. 检查服务是否已经初始化（inited 属性）
 * 5. 如果未初始化，则调用 init 方法并更新状态
 *
 * @param props 组件属性，与 ServiceProviderProps 相同
 */
function InitService(props: ServiceProviderProps) {
  const { services, children } = props
  const registry = useContext(ctx)
  const [initError, setInitError] = useState<Error | null>(null)

  useEffect(() => {
    if (registry == null) return
    if (services.length == 0) return

    let disposed = false
    setInitError(prev => (prev === null ? prev : null))

    const initPromises = services.map(async (service) => {
      if (service != null && typeof service === 'object' && 'provide' in service && 'useValue' in service) {
        return
      }

      const instance = registry.get(service as ServiceClass)

      if (instance != null && typeof instance === 'object') {
        const serviceInstance = instance as { init?: () => unknown; inited?: boolean }
        if (typeof serviceInstance.init === 'function') {
          if (serviceInstance.inited !== true) {
            await initializeServiceInstance(serviceInstance).catch((error) => {
              if (error instanceof InvalidInitReturnError && !disposed) {
                setInitError(error)
              }
            })
          }
        }
      }
    })

    void Promise.all(initPromises)

    return () => {
      disposed = true
    }
  }, [registry, services])

  if (initError) {
    throw initError
  }

  return children
}
