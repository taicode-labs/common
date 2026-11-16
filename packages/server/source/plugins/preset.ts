import { SystemError } from '@taicode/common-base'

import { readConfigKey, registerFrameworkCleanup } from '../core/runtime/context.js'
import { authPlugin } from './auth/index.js'
import { corsPlugin } from './cors/index.js'
import { createRateLimitService, rateLimitPlugin } from './request-limit/index.js'

import type { AuthClient } from '../core/modules/auth-provider/index.js'
import type { AppInstance, LoggerLike } from '../core/types.js'

/**
 * 标准插件预设：**框架自己装，业务不用装**。
 *
 * 三条内置项各有不同的「用户供给」：
 *
 * - `cors`：**零供给、零配置**。一律放行任意源（`credentials: true`），没有配置键也没有
 *   options——CORS 不是访问控制，访问控制是 `auth`。
 * - `auth`：**业务供给校验能力**，即 `services.auth`（契约 `AuthClient`：`verify` +
 *   `registerPermissionOperations`）。这是唯一一处业务必然要碰的地方——框架定义语义
 *   （跳过判定 / 取凭证 / 错误归类 / 权限目录自注册），但不认识任何鉴权地址。
 * - `requestLimit`：**零供给**。规则来自 config 的 `rateLimit` 键（全局默认）+ 路由声明
 *   `config.rateLimit`（整条覆盖默认），状态由框架自持（见下面「为什么状态也归框架」）。
 *
 * ## 为什么在 core 的装配流程里调用
 *
 * 注册顺序有硬约束：`preValidation` 钩子要在业务路由判定之前挂上，`auth` 又要在
 * `attachServerContext()` 之后才读得到 `ServerContext`。这个时机只有 `runAssemble` 有，
 * 因此 `core/api/steps.ts` 单向依赖本文件——内核**不知道**有哪些插件，只知道「装配前调用一次预设」。
 * 替掉某个内置插件（例如把 `auth` 换成 OIDC 实现）仍然是换 `services.auth` 的实现，
 * 而不是把插件从预设里摘出来。
 *
 * ## 为什么限流状态也归框架
 *
 * 计数要能被 `TestServer.reset()` 归零、要在 `app.close()` 时停掉 GC 定时器。上一版把这两件事
 * 推给业务（「把 `createRateLimitService()` 放进 `services` 槽位」），结果是**为了用一条路由级
 * 声明，业务得在三个地方各写一行**：服务槽位、插件注册、测试夹具。默认注册意味着状态必须由
 * 创建者管理——所以预设创建 service、登记复位清理（`registerFrameworkCleanup`）、挂 `onClose`
 * 释放，业务侧一行都不写。
 */

/**
 * 预设需要的装配上下文（结构最小集：不看槽位类型，只看「有没有 auth 能力」与「配置读得到吗」）。
 *
 * `config` 是 `ServerContext` 上的**活视图**（Proxy），因此这里只声明成 `unknown`：预设不
 * 关心配置形状，只把它原样交给需要「请求期现读」的插件（`readConfigKey`）。
 */
export interface PresetContext {
  readonly log: LoggerLike
  readonly services: Record<string, unknown>
  readonly config: unknown
}

/**
 * 从 `services` 槽位取鉴权能力。
 *
 * **缺席不致命**：不是每个服务都对外提供需要鉴权的接口，测试里的轻量装配（纯文档、纯路由）
 * 也不该被迫造一个 `AuthClient`。缺的时候告警一次并跳过 `auth`——**但不会静默放行**：
 * 告警文本明确写出「带凭证的请求不会被校验」，让「忘配」在日志里可见。
 *
 * **形状不对致命**：`services.auth` 存在却不像 `AuthClient`，是装配错误（多半是拼错字段或
 * 把别的服务命名成 `auth`）。这时抛错而不是降级——装了一个坏掉的鉴权实现比没装更危险。
 */
function resolveAuthClient(preset: PresetContext): AuthClient | undefined {
  const auth = preset.services.auth

  if (auth === undefined || auth === null || auth === false) {
    preset.log.warn('[auth] 未提供 services.auth：跳过鉴权插件，带凭证的请求不会被校验（公开接口不受影响）')
    return undefined
  }

  const candidate = auth as Partial<AuthClient>
  if (typeof candidate !== 'object' || typeof candidate.verify !== 'function') {
    throw new SystemError(
      'INTERNAL_SERVER_ERROR',
      undefined,
      '[auth] services.auth 必须实现 AuthClient（verify + registerPermissionOperations）；请检查 services 槽位里的 auth',
    )
  }

  // `registerPermissionOperations` 缺失只在权限目录自注册时才会暴露；放在启动期检查，
  // 免得服务启动成功、日志里却每轮一条「自注册失败」
  if (typeof candidate.registerPermissionOperations !== 'function') {
    throw new SystemError(
      'INTERNAL_SERVER_ERROR',
      undefined,
      '[auth] services.auth 缺少 registerPermissionOperations：权限目录无法自注册（契约见 core/modules/auth-provider）',
    )
  }

  return candidate as AuthClient
}

/**
 * 安装标准插件。**只由 `runAssemble` 调用**（出文档路径不调用：那里没有 `services`、也没有
 * `config`，预设装上去只会读到「用法即抛」的占位）。
 *
 * `runtime` 是本次装配的运行时上下文：框架自有状态（限流计数）的测试复位清理以它为键登记，
 * 而不是以 `app` 为键——这样 layer 1 的 `reset()` 不需要 Fastify 实例。
 *
 * 顺序固定 `cors → auth → requestLimit`：
 *
 * - `cors` 先挂，失败的 CORS 预检不必再花一次鉴权 / 计数；
 * - `auth` 在 `requestLimit` 之前，是因为限流键 `user` / `userId` / `username` 读 `request.user`
 *   ——计数必须看到**已解析的身份**，否则同一用户会被拆成 `anonymous` 桶。
 */
export async function installStandardPlugins(app: AppInstance, preset: PresetContext, runtime: object): Promise<void> {
  await app.register(corsPlugin)

  const auth = resolveAuthClient(preset)
  if (auth !== undefined) {
    await app.register(authPlugin, { client: auth })
  }

  // 全局默认规则：传**读取器**而不是值——配置会在运行期整体替换（节拍刷新 / 测试复位），
  // 传值等于把默认规则冻结在装配那一刻
  const rateLimit = createRateLimitService({
    readDefaultRule: () => readConfigKey(preset.config, 'rateLimit'),
    log: preset.log,
  })
  // 复位：计数归零（定时器保留，下一次用例还要用）。
  // 键是 runtime 而不是 app：旁表归 layer 1 的测试复位使用，不依赖 Fastify 实例。
  registerFrameworkCleanup(runtime, () => rateLimit.clean())
  // 关闭：释放 store 的 GC 定时器（否则进程留着一条 unref'd 之外的常驻定时器）
  app.addHook('onClose', () => rateLimit.dispose())
  await app.register(rateLimitPlugin, { service: rateLimit })
}