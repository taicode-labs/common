/**
 * React 服务层集成工具
 * 
 * 本模块提供了在 React 应用中集成依赖注入（DI）和状态管理（Mobx）的工具函数和组件。
 * 主要功能包括：
 * - 通过 useService Hook 使用全局注册的服务，并自动响应状态变化
 * - 通过 useLocalService Hook 创建局部服务实例，避免全局状态污染
 * - 通过 ServiceProvider 组件提供服务容器上下文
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
import { type Token, Container, type Provider } from '@needle-di/core'
import React, { useContext, useEffect, useMemo, useState, useRef } from 'react'

/**
 * React Context 用于传递 DI 容器实例
 * 通过上下文在组件树中共享依赖注入容器
 */
const ctx = React.createContext<Container | undefined>(undefined)

const INIT_RETURN_ERROR_MESSAGE = 'Service init must return a boolean value.'

class InvalidInitReturnError extends Error {
  constructor() {
    super(INIT_RETURN_ERROR_MESSAGE)
    this.name = 'InvalidInitReturnError'
  }
}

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
 * 该 Hook 从 DI 容器中获取指定的服务实例，支持可选的 selector 函数来选择需要的数据。
 * 当选择的数据发生变化时，组件会自动重新渲染。
 * 
 * 该 Hook 可以获取三种类型的服务：
 * 1. 全局服务：通过 ServiceProvider 类注入的服务
 * 2. 值注入服务：通过 ServiceProvider 值注入（{ provide, useValue }）的服务实例
 * 3. 父级容器中的任何服务：支持多层嵌套的 ServiceProvider
 * 
 * 特性：
 * - 从容器获取服务实例
 * - 支持 Mobx 响应式更新
 * - 支持可选 selector，不传时监听整个服务的所有变化
 * - 智能检测 selector 返回值，优化响应式监听策略
 * 
 * @template T 服务类型
 * @template U 选择器返回的数据类型
 * @param target 服务的 Token，用于从容器中获取服务实例
 * @param selector 可选的选择器函数。如果不传入，返回服务实例并监听所有 observable 属性变化
 * @returns 如果传入了 selector，返回选择器的结果；否则返回服务实例
 * 
 * @throws {Error} 当组件不在 ServiceProvider 内部时抛出错误
 * 
 * @example
 * ```tsx
 * // 场景 1: 使用全局服务（类注入）
 * // App.tsx
 * <ServiceProvider services={[UserService]}>
 *   <UserList />
 * </ServiceProvider>
 * 
 * // UserList.tsx
 * const users = useService(UserService, service => service.users)
 * const userService = useService(UserService) // 监听整个服务的所有变化
 * 
 * // 场景 2: 使用值注入的共享服务实例
 * // UserPage.tsx
 * function UserPage() {
 *   const localService = useMemo(() => {
 *     const service = new LocalUserService()
 *     service.init()
 *     return service
 *   }, [])
 *   
 *   return (
 *     <ServiceProvider services={[
 *       { provide: LocalUserService, useValue: localService }
 *     ]}>
 *       <UserList />
 *       <UserDetail />
 *     </ServiceProvider>
 *   )
 * }
 * 
 * // UserList.tsx 和 UserDetail.tsx 共享同一个 localService 实例
 * function UserList() {
 *   const users = useService(LocalUserService, s => s.users)
 *   return <div>{users.length} users</div>
 * }
 * 
 * function UserDetail() {
 *   const service = useService(LocalUserService)
 *   return <div>{service.currentUser?.name}</div>
 * }
 * 
 * // 场景 3: 其他 selector 使用方式
 * const service = useService(UserService, s => s) // 智能检测，自动优化响应式监听
 * const currentUser = useService(UserService, service => service.currentUser)
 * const userCount = useService(UserService, service => service.users.length)
 * ```
 */
// DI + Mobx 自动
export function useService<T>(target: Token<T>): T
export function useService<T, U>(target: Token<T>, selector: (service: T) => U): U
export function useService<T, U = T>(target: Token<T>, selector?: (service: T) => U): T | U {
  const container = useContext(ctx)
  // 使用 useState 强制组件重新渲染
  const [, refresh] = useState({})

  React.useEffect(() => {
    if (container == null) return

    // 从容器中获取服务实例
    const service = container.get(target)

    // 设置 Mobx reaction，当 selector 返回的数据变化时触发重新渲染
    const dispose = reaction(
      () => {
        // 如果没有提供 selector，使用默认策略监听整个服务的变化
        if (!selector) {
          // 直接访问服务实例，让 Mobx 自动收集依赖
          return service
        }
        
        // 执行 selector 获取结果
        const result = selector(service)
        
        // 智能检测：如果 selector 返回的就是服务实例本身，
        // 则切换到监听所有属性变化的模式
        if ((result as any) === service) {
          // 通过访问服务实例让 Mobx 收集所有 observable 属性的依赖
          return service
        }
        
        return result
      },
      () => refresh({}) // 触发组件重新渲染
    )

    return dispose
  }, [container, selector, target])

  if (container == null) {
    throw new Error('Must be a child of ServiceProvider.')
  }

  // 返回选择器结果或服务实例
  const service = container.get(target)
  return selector ? selector(service) : service as T
}

/**
 * 使用局部服务实例 Hook
 * 
 * 该 Hook 创建指定服务的局部实例，既能注入全局依赖，又不会污染全局上下文。
 * 局部实例在 Hook 的整个生命周期内保持引用稳定，支持自动初始化和响应式更新。
 * 
 * 特性：
 * - 创建局部服务实例，避免全局状态污染
 * - 继承全局容器的所有依赖，支持依赖注入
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
 * 
 * @example
 * ```tsx
 * // 使用选择器，只监听特定属性
 * const localUsers = useLocalService(LocalUserService, service => service.users)
 * 
 * // 不使用选择器，监听整个服务的所有变化
 * const service = useLocalService(LocalUserService)
 * 
 * // 局部服务可以注入全局服务
 * class LocalUserService extends Service {
 *   constructor(
 *     @inject(ApiService) private apiService: ApiService,
 *     @inject(ConfigService) private configService: ConfigService
 *   ) {
 *     super()
 *   }
 *   
 *   @observable users: User[] = []
 *   
 *   async init() {
 *     this.users = await this.apiService.getUsers()
 *     return true
 *   }
 * }
 * 
 * // 使用局部服务
 * function UserComponent() {
 *   const users = useLocalService(LocalUserService, s => s.users)
 *   const userCount = useLocalService(LocalUserService, s => s.users.length)
 *   
 *   return (
 *     <div>
 *       <p>用户数量: {userCount}</p>
 *       {users.map(user => <div key={user.id}>{user.name}</div>)}
 *     </div>
 *   )
 * }
 * 
 * // 不使用选择器的例子
 * function SimpleUserComponent() {
 *   const service = useLocalService(LocalUserService)
 *   
 *   return (
 *     <div>
 *       <p>用户数量: {service.users.length}</p>
 *       {service.users.map(user => <div key={user.id}>{user.name}</div>)}
 *     </div>
 *   )
 * }
 * ```
 */
export function useLocalService<T>(ServiceClass: new (...args: any[]) => T): T
export function useLocalService<T, U>(ServiceClass: new (...args: any[]) => T, selector: (service: T) => U): U
export function useLocalService<T, U = T>(ServiceClass: new (...args: any[]) => T, selector?: (service: T) => U): T | U {
  const parentContainer = useContext(ctx)

  // 使用 useRef 保持局部容器和服务实例的引用稳定
  const localContainerRef = useRef<Container | null>(null)
  const serviceInstanceRef = useRef<T | null>(null)

  // 使用 useState 强制组件重新渲染，完全模仿 useService
  const [, refresh] = useState({})
  const [initError, setInitError] = useState<Error | null>(null)

  if (parentContainer == null) {
    throw new Error('Must be a child of ServiceProvider.')
  }

  // 确保服务实例已创建
  if (serviceInstanceRef.current == null) {
    // 创建继承父容器的子容器
    localContainerRef.current = new Container(parentContainer)

    // 将服务类绑定到局部容器
    localContainerRef.current.bindAll(ServiceClass)

    // 获取服务实例
    serviceInstanceRef.current = localContainerRef.current.get(ServiceClass)
  }

  // 模仿 useService 的结构：在 useEffect 中设置 reaction 和初始化
  React.useEffect(() => {
    if (parentContainer == null) return

    const service = serviceInstanceRef.current!

    // 设置 Mobx reaction，当 selector 返回的数据变化时触发重新渲染
    const dispose = reaction(
      () => {
        // 如果没有提供 selector，使用默认策略监听整个服务的变化
        if (!selector) {
          // 直接访问服务实例，让 Mobx 自动收集依赖
          return service
        }
        
        // 执行 selector 获取结果
        const result = selector(service)
        
        // 智能检测：如果 selector 返回的就是服务实例本身，
        // 则切换到监听所有属性变化的模式
        if ((result as any) === service) {
          // 通过访问服务实例让 Mobx 收集所有 observable 属性的依赖
          return service
        }
        
        return result
      },
      () => refresh({}) // 触发组件重新渲染
    )

    return dispose
  }, [parentContainer, selector, ServiceClass])

  // 单独的 useEffect 处理服务初始化，避免与 selector 变化的冲突
  React.useEffect(() => {
    if (parentContainer == null) return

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
  }, [parentContainer, ServiceClass]) // 注意：这里不依赖 selector

  if (initError) {
    throw initError
  }

  // 返回选择器结果或服务实例
  return selector ? selector(serviceInstanceRef.current!) : serviceInstanceRef.current! as T
}

/**
 * ServiceProvider 组件的属性接口
 */
interface ServiceProviderProps {
  /** 
   * 要注册到容器中的服务提供者数组
   * 支持两种注入方式：
   * 1. 类注入：直接传入服务类，ServiceProvider 会自动实例化并初始化
   * 2. 值注入：传入 { provide: Token, useValue: instance }，直接注入已有实例
   */
  services: Provider<unknown>[]
  /** 子组件 */
  children: React.ReactNode
}

/**
 * 服务提供者组件
 * 
 * 该组件为其子组件树提供依赖注入容器上下文。
 * 它会自动复用父级容器（如果存在），并创建子容器来管理新的服务实例。
 * 
 * 特性：
 * - 自动复用父级容器，避免重复创建
 * - 支持容器层级结构，子容器可以覆盖父容器的服务
 * - 支持两种注入方式：类注入和值注入
 * - 自动初始化实现了 Service 接口的服务（仅限类注入）
 * 
 * @param props 组件属性
 * 
 * @example
 * ```tsx
 * // 方式 1: 类注入 - 自动实例化和初始化
 * function App() {
 *   return (
 *     <ServiceProvider services={[UserService, ProductService]}>
 *       <Router>
 *         <Routes>
 *           <Route path="/users" element={<UserPage />} />
 *           <Route path="/products" element={<ProductPage />} />
 *         </Routes>
 *       </Router>
 *     </ServiceProvider>
 *   )
 * }
 * 
 * // 方式 2: 值注入 - 在多个组件间共享局部服务实例
 * function UserPage() {
 *   // 创建局部服务实例
 *   const localUserService = useMemo(() => {
 *     const service = new LocalUserService()
 *     service.init() // 手动初始化
 *     return service
 *   }, [])
 *   
 *   return (
 *     <ServiceProvider 
 *       services={[
 *         { provide: LocalUserService, useValue: localUserService }
 *       ]}
 *     >
 *       <UserList />
 *       <UserDetail />
 *     </ServiceProvider>
 *   )
 * }
 * 
 * // UserList 和 UserDetail 共享同一个 localUserService 实例
 * function UserList() {
 *   const users = useService(LocalUserService, s => s.users)
 *   return <div>{users.length} users</div>
 * }
 * 
 * function UserDetail() {
 *   const service = useService(LocalUserService)
 *   return <div>{service.currentUser?.name}</div>
 * }
 * 
 * // 方式 3: 混合使用类注入和值注入
 * function App() {
 *   const configService = useMemo(() => {
 *     const config = new ConfigService()
 *     config.loadConfig() // 预配置
 *     return config
 *   }, [])
 *   
 *   return (
 *     <ServiceProvider services={[
 *       UserService,  // 类注入 - 自动实例化和初始化
 *       ApiService,   // 类注入
 *       { provide: ConfigService, useValue: configService }  // 值注入 - 使用预配置的实例
 *     ]}>
 *       <Router />
 *     </ServiceProvider>
 *   )
 * }
 * ```
 */
/** 自动复用 Container，除非没有，否则不会重新创建 Container */
// di 实现也有限制 https://needle-di.io/advanced/child-containers.html
export function ServiceProvider(props: ServiceProviderProps) {
  const parentContainer = useContext(ctx)
  const { children, services } = props

  // 创建子容器，复用父容器的服务配置
  const container = useMemo(() => {
    const currentContainer = new Container(parentContainer)
    
    // 直接绑定所有服务（包括类注入和值注入）
    // needle-di 的 bind 方法可以处理所有类型的 Provider
    services.forEach(service => {
      currentContainer.bind(service)
    })
    
    return currentContainer
  }, [parentContainer, services])

  // 使用 React.createElement 避免将文件改为 .tsx
  const init = React.createElement(
    InitService,
    { services, children }
  )

  return React.createElement(
    ctx.Provider,
    { value: container, children: container ? init : null }
  )
}

/**
 * 服务初始化组件
 * 
 * 该组件负责自动初始化实现了 Service 接口的服务实例。
 * 它会在组件挂载时检查每个服务是否需要初始化，并调用其 init 方法。
 * 
 * 初始化流程：
 * 1. 跳过值注入的服务（它们应该在传入前已经初始化）
 * 2. 从容器中获取服务实例（仅类注入的服务）
 * 3. 检查服务是否实现了 Service 接口（有 init 方法）
 * 4. 检查服务是否已经初始化（inited 属性）
 * 5. 如果未初始化，则调用 init 方法并更新状态
 * 
 * 注意：
 * - 值注入的服务需要在传入前手动初始化
 * - 只有类注入的服务会自动调用 init 方法
 * 
 * @param props 组件属性，与 ServiceProviderProps 相同
 */
function InitService(props: ServiceProviderProps) {
  const { services, children } = props
  const container = useContext(ctx)
  const [initError, setInitError] = React.useState<Error | null>(null)

  useEffect(() => {
    if (container == null) return
    if (services.length == 0) return

    let disposed = false
    setInitError(prev => (prev === null ? prev : null))

    // 异步初始化所有服务
    const initPromises = services.map(async (service) => {
      // 跳过值注入的服务（它们应该在传入前已经初始化）
      if (service != null && typeof service === 'object' && 'provide' in service && 'useValue' in service) {
        return
      }
      
      // 尝试从容器中获取服务实例（可选的，避免未注册时报错）
      const instance = container.get(service as Token<Service>, { optional: true })

      if (instance != null && typeof instance === 'object') {
        // 检查实例是否实现了 Service 接口
        if ('init' in instance && typeof instance.init === 'function') {
          if (instance.inited !== true) {
            await initializeServiceInstance(instance).catch((error) => {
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
  }, [container, services])

  if (initError) {
    throw initError
  }

  return children
}
