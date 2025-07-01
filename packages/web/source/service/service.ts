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
import { catchIt, Service } from '@taicode/common-base'
import { Token, Container, Provider } from '@needle-di/core'
import React, { useContext, useEffect, useMemo, useState, useRef } from 'react'

/**
 * React Context 用于传递 DI 容器实例
 * 通过上下文在组件树中共享依赖注入容器
 */
const ctx = React.createContext<Container | undefined>(undefined)

/**
 * 使用全局注册的服务 Hook
 * 
 * 该 Hook 从 DI 容器中获取指定的服务实例，并通过 selector 函数选择需要的数据。
 * 当选择的数据发生变化时，组件会自动重新渲染。
 * 
 * @template T 服务类型
 * @template U 选择器返回的数据类型
 * @param target 服务的 Token，用于从容器中获取服务实例
 * @param selector 选择器函数，从服务实例中选择需要的数据
 * @returns 选择器函数的返回值
 * 
 * @throws {Error} 当组件不在 ServiceProvider 内部时抛出错误
 * 
 * @example
 * ```tsx
 * // 获取用户列表
 * const users = useService(UserService, service => service.users)
 * 
 * // 获取当前用户信息
 * const currentUser = useService(UserService, service => service.currentUser)
 * 
 * // 获取用户数量
 * const userCount = useService(UserService, service => service.users.length)
 * ```
 */
// DI + Mobx 自动
export function useService<T, U>(target: Token<T>, selector: (v: T) => U): U {
  const container = useContext(ctx)
  // 使用 useState 强制组件重新渲染
  const [, refresh] = useState({})

  React.useEffect(() => {
    if (container == null) return

    // 从容器中获取服务实例
    const service = container.get(target)

    // 设置 Mobx reaction，当 selector 返回的数据变化时触发重新渲染
    return reaction(
      () => selector(service),
      () => refresh({}) // 触发组件重新渲染
    )
  }, [container, selector, target])

  if (container == null) {
    throw new Error('Must be a child of ServiceProvider.')
  }

  return selector(container.get(target))
}

/**
 * ServiceProvider 组件的属性接口
 */
interface ServiceProviderProps {
  /** 要注册到容器中的服务提供者数组 */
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
 * - 自动初始化实现了 Service 接口的服务
 * 
 * @param props 组件属性
 * 
 * @example
 * ```tsx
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
 * // 嵌套服务提供者
 * function UserPage() {
 *   return (
 *     <ServiceProvider services={[LocalUserService]}>
 *       <UserList />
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
    const typed = services as [Provider<unknown>]
    currentContainer.bindAll(...typed) // 批量绑定服务到容器
    // bindAll 要求参数必须是元组类型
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
 * 1. 从容器中获取服务实例
 * 2. 检查服务是否实现了 Service 接口（有 init 方法）
 * 3. 检查服务是否已经初始化（inited 属性）
 * 4. 如果未初始化，则调用 init 方法并更新状态
 * 
 * @param props 组件属性，与 ServiceProviderProps 相同
 */
function InitService(props: ServiceProviderProps) {
  const { services, children } = props
  const container = useContext(ctx)

  useEffect(() => {
    if (container == null) return
    if (services.length == 0) return

    // 异步初始化所有服务
    (async () => {
      const initPromises = services.map(async (service) => {
        // 尝试从容器中获取服务实例（可选的，避免未注册时报错）
        const instance = container.get(service as Token<Service>, { optional: true })

        if (instance != null && typeof instance === 'object') {
          // 检查实例是否实现了 Service 接口
          if ('init' in instance && typeof instance.init === 'function') {
            // 检查是否已经初始化
            if (instance.inited == false) {
              // 安全地调用 init 方法，捕获可能的异常
              const result = await catchIt(() => instance.init())
              // 使用 runInAction 确保状态更新被 Mobx 正确跟踪
              runInAction(() => instance.inited = !result.isError())
            }
          }
        }
      })

      // 等待所有服务初始化完成
      await Promise.all(initPromises)
    })()
  }, [container, services])

  return children
}
