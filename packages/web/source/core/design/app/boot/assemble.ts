import { planModules } from '@taicode/common-base/module'

import { createErrorRuntime, isErrorHandled } from '../../../builtin/errors/index.js'
import { subscribeGlobalErrors } from '../../../builtin/platform/host.js'
import { logger } from '../../../builtin/logger/index.js'
import { StatefulService } from '../../../builtin/state/index.js'
import { getWebModuleDefinition } from '../../unit/define.js'
import { webLayers } from '../../unit/layers.js'
import { routePlanOf } from '../define.js'
import { assertCompositionRoots, buildNodes, collectModules, entriesOf, prepareContext } from './graph.js'
import { createRootModule } from './root.js'

import type { ErrorSource } from '../../../builtin/errors/index.js'
import type { AnyWebApp, WebShellFactory } from '../define.js'
import type { WebModule } from '../../unit/define.js'
import type { WebLayer } from '../../unit/layers.js'
import type { WebRequestContext } from '../../router/guard.js'
import type {
  WebRouterRuntime,
  WebShell,
} from '../../router/define.js'
import type { ModulePlan } from '@taicode/common-base/module'
import type { ReactElement } from 'react'
import type { GraphNode } from './graph.js'
import type { RuntimeState, ShellState } from './root.js'

export interface StartWebAppOptions<Env extends object = object> {
  readonly env: Env
  /**
   * SSR / SSG：从该 URL 开始匹配（内存 history），不读浏览器地址栏。
   *
   * 浏览器启动时省略；`renderWeb` 就是带上它调用 `startWebApp`。
   */
  readonly url?: string
  /**
   * SSR / SSG：请求上下文，透传给守卫与 loader 的 `request`；同时表示本次是服务端渲染，
   * 声明 `server: 'skip'` 的守卫不执行。
   */
  readonly request?: WebRequestContext
  /**
   * 上一次装配的 handle：模块身份相同的直接沿用实例，不重新 create / init（HMR 用）。
   *
   * 被沿用的实例会转交给本次装配，旧 handle 释放时跳过它们；因此 `mountWebApp.update`
   * 是先切换 React 树、再释放旧 handle。上一次装配失败或已释放时不复用。
   */
  readonly previous?: WebAppHandle
}

/** 按模块身份取值；模块不在本次装配里时抛错。只用于装配器与测试，页面不经过它取 service */
export type WebModuleGetter = <Value>(module: WebModule<WebLayer, string, Value>) => Value

export interface WebAppHandle {
  /** 按模块身份取值；模块不在本次装配里时抛错 */
  get: WebModuleGetter
  /** common 内置根应用产出的元素；没有声明 routes 时为 undefined */
  readonly root?: ReactElement
  /**
   * 首屏加载时被路由错误边界接管的错误（loader 抛错等）。
   *
   * 首屏照常渲染，不会阻塞启动；宿主可据此上报，测试可直接断言。
   */
  readonly startupErrors: readonly unknown[]
  /**
   * 首次 React 提交后执行 `ready` 阶段；全部任务结算（含失败）后 resolve，永不 reject。
   *
   * 没有声明 routes（没有 React 树）时装配完成即执行；直接 `startWebApp` 但没有挂载
   * 根元素时不会执行，`dispose()` 会把尚未执行的 ready 结算掉。
   */
  readonly ready: Promise<void>
  /**
   * `ready` 阶段的失败，按模块包装后收集；失败不中断其余模块，也不砸应用。
   *
   * 与 `startupErrors` 分开：首屏错误已经由错误边界呈现，ready 的失败需要宿主自行决定
   * 是否提示。
   */
  readonly readyErrors: readonly unknown[]
  /**
   * 错误策略返回的 HTTP 状态码（`status` 动作），最后一次决定生效。
   *
   * 浏览器里通常没有；SSR 宿主用它设置响应状态。
   */
  readonly errorStatus?: number
  /** 逆拓扑序释放全部模块；重复调用无副作用 */
  dispose(): Promise<void>
}

/** handle 的内部状态：复用上一次装配时需要原值，以及判断旧 handle 是否已释放 */
interface HandleState {
  readonly values: Map<WebModule, unknown>
  readonly shell?: WebShell
  readonly shellFactory?: WebShellFactory
  readonly runtime?: WebRouterRuntime
  readonly isDisposed: () => boolean
}

const handleStates = new WeakMap<WebAppHandle, HandleState>()

/**
 * 装配器的核心：把模块图变成一份可运行的实例。
 *
 * 调度按依赖边逐节点推进：`create` 只等依赖的 `create`，`init` 只等依赖的 `init`，互不相关
 * 的模块各自并行，不再有「整批 await」的屏障——某个慢 `init` 不会拖住其它分支的 `create`。
 * 失败后不再启动新节点，等在飞任务全部结算后按逆拓扑序释放。
 *
 * 路由组件不是模块：它们随路由树渲染，通过 props 与 `useCore()` 拿数据，不参与这里的
 * 构造与释放。
 */
export async function startWebApp<Env extends object = object>(app: AnyWebApp<Env>, options: StartWebAppOptions<Env>): Promise<WebAppHandle> {
  if (app == null || app.definition == null) {
    throw new Error('[web] startWebApp 需要 defineWeb 的产物')
  }

  const routePlan = routePlanOf(app.definition.routes)
  const platform = app.platform
  const startupErrors: unknown[] = []
  const readyErrors: unknown[] = []
  const values = new Map<WebModule, unknown>()
  const layerValues: Record<WebLayer, Record<string, unknown>> = { store: {}, client: {}, service: {}, 'react:router': {}, 'react:app': {} }
  let disposed = false

  // ready 的完成信号：永不 reject；未触发就被释放时直接结算，避免宿主永远等下去。
  let readySettled = false
  let resolveReady: () => void = () => {}
  const ready = new Promise<void>((resolve) => { resolveReady = resolve })
  const settleReady = (): void => {
    if (readySettled) return
    readySettled = true
    resolveReady()
  }

  // 根应用首次提交（或没有根应用时装配完成）触发一次；StrictMode 重放由这个开关兜住。
  let readyStarted = false
  let runReady: () => void = settleReady
  const onFirstCommit = (): void => {
    if (readyStarted) return
    readyStarted = true
    runReady()
  }

  const getValue: WebModuleGetter = <Value>(module: WebModule<WebLayer, string, Value>): Value => {
    if (!values.has(module)) {
      throw new Error(`[web] "${module.name}" 不在本次装配里：只有组合根及其依赖闭包会被构造`)
    }
    return values.get(module) as Value
  }

  const previousState = options.previous === undefined ? undefined : handleStates.get(options.previous)
  const reusable = previousState === undefined || previousState.isDisposed() ? undefined : previousState

  // shell 与它依赖的 service 都没变时沿用旧组件，React 才能保住 shell / layout 的实例与状态。
  const shell = app.definition.shell
  let reuseShell: WebShell | undefined
  if (
    shell !== undefined
    && reusable?.shell !== undefined
    && reusable.shellFactory === shell
    && shell.uses.every((module) => reusable.values.has(module))
  ) {
    reuseShell = reusable.shell
  }
  const shellState: ShellState = {}
  const runtimeState: RuntimeState = {}

  /** 错误策略返回的状态码；`renderWeb` 用它设置 SSR 响应 */
  let errorStatus: number | undefined
  const errorRuntime = createErrorRuntime({
    ...(app.definition.errors?.catalog === undefined ? {} : { catalog: app.definition.errors.catalog }),
    ...(app.definition.errors?.policy === undefined
      ? {}
      : { policy: app.definition.errors.policy }),
    ...(app.definition.i18n?.defaultLocale === undefined
      ? {}
      : { defaultLocale: app.definition.i18n.defaultLocale }),
    ...(app.definition.i18n?.fallbackLocale === undefined
      ? {}
      : { fallbackLocale: app.definition.i18n.fallbackLocale }),
    getRouter: () => runtimeState.runtime?.router,
    onStatus: (status) => { errorStatus = status },
  })
  const reportError = (source: ErrorSource, error: unknown): void => {
    errorRuntime.report(error, {
      source,
      presentation: source === 'route' ? 'route' : source === 'async' ? 'global' : 'silent',
    })
  }

  const rootModule = createRootModule({
    definition: app.definition,
    plan: routePlan,
    env: options.env,
    platform,
    reuseShell,
    shellState,
    runtimeState,
    ...(options.url === undefined ? {} : { url: options.url }),
    ...(options.request === undefined ? {} : { request: options.request }),
    startupErrors,
    reportError,
    errors: errorRuntime,
    onFirstCommit,
  })
  const entries = rootModule === undefined ? entriesOf(app.definition) : [...entriesOf(app.definition), rootModule]
  const modules = collectModules(entries)
  assertCompositionRoots(app.definition, modules)

  const nodes = buildNodes(modules)
  const byModule = new Map(nodes.map((node) => [node.module, node]))
  const plan: ModulePlan<WebLayer, GraphNode> = planModules(webLayers, nodes, (reference: WebModule) => byModule.get(reference))

  const created = new Set<WebModule>()
  const initialized = new Set<WebModule>()
  const reused = new Set<WebModule>()

  // 身份相同的模块沿用旧实例：不重新 create / init，所有权也转给本次装配。
  if (reusable !== undefined) {
    for (const node of nodes) {
      if (!reusable.values.has(node.module)) continue
      const value = reusable.values.get(node.module)
      values.set(node.module, value)
      layerValues[node.layer][node.name] = value
      created.add(node.module)
      initialized.add(node.module)
      reused.add(node.module)
    }
    for (const module of reused) reusable.values.delete(module)
  }
  const dependenciesOf = (node: GraphNode): readonly GraphNode[] => plan.dependencies.get(node) ?? []
  let failure: unknown

  // 每个节点的两个阶段各是一个记忆化的 promise：谁先就绪谁先跑，不再整批等待。
  const createTasks = new Map<GraphNode, Promise<void>>()
  const initTasks = new Map<GraphNode, Promise<void>>()

  const createOf = (node: GraphNode): Promise<void> => {
    const existing = createTasks.get(node)
    if (existing !== undefined) return existing
    const task = (async (): Promise<void> => {
      if (created.has(node.module)) return
      await Promise.all(dependenciesOf(node).map(createOf))
      // 依赖链上有失败就不再构造本节点；任务本身必须结算，释放才能按序进行
      if (failure !== undefined) return
      const definition = getWebModuleDefinition(node.module)
      try {
        const value = await runStage(node.module, 'create', () => definition.create(prepareContext(node, options.env, layerValues, platform)))
        values.set(node.module, value)
        layerValues[definition.layer][node.name] = value
        created.add(node.module)
        if (definition.init === undefined) initialized.add(node.module)
      } catch (error) {
        if (failure === undefined) {
          failure = error
          reportError('startup', errorCause(error))
        }
      }
    })()
    createTasks.set(node, task)
    return task
  }

  const initOf = (node: GraphNode): Promise<void> => {
    const existing = initTasks.get(node)
    if (existing !== undefined) return existing
    const task = (async (): Promise<void> => {
      if (initialized.has(node.module)) return
      await createOf(node)
      if (failure !== undefined || !created.has(node.module)) return
      await Promise.all(dependenciesOf(node).map(initOf))
      if (failure !== undefined) return
      const definition = getWebModuleDefinition(node.module)
      try {
        await runStage(node.module, 'init', () => definition.init?.(values.get(node.module)))
        initialized.add(node.module)
      } catch (error) {
        if (failure === undefined) {
          failure = error
          reportError('startup', errorCause(error))
        }
      }
    })()
    initTasks.set(node, task)
    return task
  }

  await Promise.all([...nodes.map(createOf), ...nodes.map(initOf)])
  if (failure === undefined && (created.size < nodes.length || initialized.size < nodes.length)) {
    failure = new Error('[web] 模块调度无法继续：依赖关系未就绪')
  }

  const staticDisposeOrder = plan.order
    .slice()
    .reverse()
    .flatMap((layer) => [...plan.layers[layer]].reverse().map((node) => node.module))

  if (failure !== undefined) {
    // 沿用的实例属于上一次装配，失败时不能释放，所有权也要还回去。
    await disposeBuilt(staticDisposeOrder.filter((module) => !reused.has(module)), values).catch(() => {})
    for (const module of reused) reusable?.values.set(module, values.get(module))
    throw failure
  }

  const root = rootModule === undefined ? undefined : values.get(rootModule) as ReactElement | undefined

  // ready 按依赖边推进：依赖的 ready 完成后才跑本节点；失败只记录，不阻断后续节点。
  const readyTasks = new Map<GraphNode, Promise<void>>()
  const readyOf = (node: GraphNode): Promise<void> => {
    const existing = readyTasks.get(node)
    if (existing !== undefined) return existing
    const task = (async (): Promise<void> => {
      await Promise.all(dependenciesOf(node).map(readyOf))
      // 释放后不再启动新的 ready；已经在飞的任务无法取消
      if (disposed) return
      // 沿用的模块在上一次装配里已经 ready 过
      if (reused.has(node.module)) return
      const definition = getWebModuleDefinition(node.module)
      if (definition.ready === undefined) return
      try {
        await runStage(node.module, 'ready', () => definition.ready?.(values.get(node.module)))
      } catch (error) {
        readyErrors.push(error)
        reportError('ready', errorCause(error))
      }
    })()
    readyTasks.set(node, task)
    return task
  }
  runReady = (): void => {
    if (disposed) {
      settleReady()
      return
    }
    void Promise.all(nodes.map(readyOf)).then(settleReady, settleReady)
  }

  // 运行期未处理的 Promise 拒绝统一进入错误运行时；浏览器之外是空操作。
  const stopGlobalErrors = subscribeGlobalErrors((error, kind) => {
    // React 渲染错误由错误边界独占消费；window.error 同时包含渲染错误与事件回调错误，
    // 浏览器无法可靠区分，因此全局兜底只接收边界之外明确的 unhandledrejection。
    if (kind !== 'rejection') return
    const report = (): void => {
      // 拒绝事件可能早于 React 错误边界提交；延后到边界完成后再判断。
      if (isErrorHandled(error)) return
      reportError('async', error)
    }
    globalThis.setTimeout(report, 0)
  })

  const handle: WebAppHandle = {
    root,
    get: getValue,
    startupErrors: Object.freeze([...startupErrors]),
    get ready() { return ready },
    get readyErrors() { return Object.freeze([...readyErrors]) },
    get errorStatus() { return errorStatus },
    async dispose(): Promise<void> {
      if (disposed) return
      disposed = true
      stopGlobalErrors?.()
      settleReady()
      await disposeBuilt(staticDisposeOrder, values)
    },
  }

  handleStates.set(handle, {
    values,
    shell: shellState.shell,
    shellFactory: app.definition.shell,
    runtime: runtimeState.runtime,
    isDisposed: () => disposed,
  })

  // 没有路由就没有 React 树，不存在「首次提交」；装配完成即可执行 ready。
  if (root === undefined) onFirstCommit()

  return handle
}

/**
 * 内核内部入口：取根应用的 router 运行时。
 *
 * `renderWeb` 用它读首屏 `head`；不从公共入口导出——业务侧通过 `useCore().router` 与
 * 挂载结果拿需要的东西。
 */
export function routerRuntimeOf(handle: WebAppHandle): WebRouterRuntime | undefined {
  return handleStates.get(handle)?.runtime
}

/** 给 create / init / ready 的失败补上模块与阶段，原始错误留在 `cause` 里 */
async function runStage<Value>(module: WebModule, stage: 'create' | 'init' | 'ready', run: () => Value | Promise<Value>): Promise<Value> {
  try {
    return await run()
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    const wrapped = Object.assign(new Error(`[web] ${module.layer}:${module.name} 的 ${stage} 失败：${detail}`), { cause: error })
    logger.error(`[web] 模块 ${stage} 失败`, wrapped)
    throw wrapped
  }
}

/** 策略消费业务抛出的原始错误；包装层只留在启动结果与日志里。 */
function errorCause(error: unknown): unknown {
  return isRecord(error) && 'cause' in error ? error.cause : error
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * 按逆拓扑序释放已构造的模块；失败全部收集后一次性抛出，不打断其余释放。
 *
 * `StatefulService` 的订阅关系由内核统一收尾：先跑模块自己的 `dispose`，再释放 store。
 * 应用只写业务清理，不需要记住调用基类的 `dispose()`。
 */
async function disposeBuilt(order: readonly WebModule[], values: ReadonlyMap<WebModule, unknown>): Promise<void> {
  const failures: Error[] = []
  for (const module of order) {
    if (!values.has(module)) continue
    const definition = getWebModuleDefinition(module)
    const value = values.get(module)
    if (definition.dispose !== undefined) {
      try {
        await definition.dispose(value)
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        const wrapped = Object.assign(new Error(`[web] ${module.layer}:${module.name} 的 dispose 失败：${detail}`), { cause: error })
        logger.error('[web] 模块 dispose 失败', wrapped)
        failures.push(wrapped)
      }
    }
    if (value instanceof StatefulService) {
      try {
        value.dispose()
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        const wrapped = Object.assign(new Error(`[web] ${module.layer}:${module.name} 的状态释放失败：${detail}`), { cause: error })
        logger.error('[web] 模块状态释放失败', wrapped)
        failures.push(wrapped)
      }
    }
  }
  if (failures.length > 0) {
    throw Object.assign(new Error(`[web] ${failures.length} 个模块释放失败`), { errors: failures })
  }
}
