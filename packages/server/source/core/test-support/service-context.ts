import { Disposer } from '@taicode/common-base'

import type { ClientsView, LoggerLike, ResourcesView, ServiceContext } from '../types.js'

/**
 * `createTestServiceContext()` —— **单元级**测试构造 `services` 槽位入参的唯一方式。
 *
 * ## 为什么框架要给这个出口
 *
 * `createTestServer()` 是**集成**测试的唯一入口：它跑全量装配（resources → config →
 * clients → services → routers），代价是「每条用例都要连真库、装全部路由」。只想验一个
 * service 函数的判断逻辑时，这个代价与收益不成比例——于是各仓各自写了一份
 * `createServiceContext(fakeDb, { ... })`，还都带着同一句
 * `as unknown as AccountServiceContext`：**同一个绕过动作被抄了四遍**，说明缺的是
 * 框架能力，不是各仓的疏忽。
 *
 * 这里的取舍是明确的：**不伪造能力，只允许缺省能力**。
 * - 传进来的 `resources` / `clients` 是**真实对象**（真 reader、真 db 客户端、注入式
 *   替身），不是 mock 框架的代理——本函数不生成任何行为，只做装配。
 * - 没传的能力被访问时**抛错**（错误信息点名是哪个键），而不是返回 `undefined` 让调用方
 *   的 `undefined.xxx` 在更远处炸开。这区分了「这个单元不该碰数据库」与「忘了给数据库」
 *   两种完全不同的失败。
 *
 * ## 为什么不干脆把 `ctx` 收窄成「这个服务用到的字段」
 *
 * 那会让「服务工厂第一参数恒为 ctx」这条约定退化：每个工厂的入参类型各不相同，装配层
 * 就无法把一份 ctx 原样传下去（`createServices` 得为每个服务裁一次类型）。约定要留，
 * 代价就由本函数承担——它给出**形状完整、能力可缺省**的 ctx。
 *
 * ## `resources.<key>` 为什么用 Proxy 而不是浅合并空对象
 *
 * 浅合并只能发现问题的一半：`resources.database` 变成了 `undefined`，错误发生在
 * `undefined.user.findMany()` 上，栈里全都是业务代码，看不出根因是「这份 ctx 没给
 * database」。Proxy 让错误在**取字段的那一行**抛出并点名，测试写错时的定位成本从
 * 「翻业务代码」降到「看一行错误」。
 */
export interface TestServiceContextOptions<Resources, Config, Clients> {
  /**
   * 提供被测单元**实际读到**的资源能力（其余键访问即抛错）。
   *
   * 传真实实例：真 `PrismaClient`、`createSystemConfigReader(db)`，或对**外部 I/O
   * 边界**（第三方 HTTP、邮件网关）注入的替身。不要替身框架自己的装配。
   */
  resources?: Partial<ResourcesView<Resources>>
  /** 提供被测单元**实际读到**的客户端（其余键访问即抛错） */
  clients?: Partial<ClientsView<Clients>>
  /** `config` 产物；被测单元按契约不读它时省略（读取会抛错，不会拿到 `undefined`） */
  config?: Awaited<Config>
  /** 日志出口覆盖（缺省为静默 no-op；断言日志时传 `vi.fn()` 组成的实现） */
  log?: Partial<LoggerLike>
}

/** 缺省日志：静默。测试不该因为「服务打了一行 info」而需要准备 logger。 */
const SILENT_LOG: LoggerLike = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
}

/**
 * 构造 `services` 槽位的测试入参（`ServiceContext`）。
 *
 * ```ts
 * const ctx = createTestServiceContext<AccountResources, AccountConfig>({
 *   resources: { systemConfig: fakeReader },
 *   log: { warn: warnSpy },
 * })
 * const service = createRuntimeConfigService(ctx)
 * ```
 *
 * 返回的 `disposer` 是**真实** `Disposer`：被测单元登记的释放函数会真的被收集，
 * 测试可以用 `await ctx.disposer.dispose()` 验证「服务自己登记了释放」这条契约。
 */
export function createTestServiceContext<Resources, Config, Clients = unknown>(
  options: TestServiceContextOptions<Resources, Config, Clients> = {},
): ServiceContext<Resources, Config, Clients> {
  // 释放器是真实的：登记 / 逆序执行都是被测契约的一部分，不能替身掉
  const disposer = new Disposer({ label: 'test-service-context', log: SILENT_LOG })

  return {
    log: { ...SILENT_LOG, ...options.log },
    disposer,
    resources: requireProvided<ResourcesView<Resources>>(options.resources, 'resources'),
    clients: requireProvided<ClientsView<Clients>>(options.clients, 'clients'),
    get config(): Awaited<Config> {
      if (options.config === undefined) {
        throw new Error(
          '[test-service-context] 这份 ctx 没有提供 config：' +
            '被测单元按契约不读 config（运行期配置一律经 resources.systemConfig）。' +
            '若确实要读，请通过 createTestServiceContext({ config }) 显式给出。',
        )
      }
      return options.config
    },
  }
}

/**
 * 把「部分提供」包装成「形状完整、缺省即抛错」的视图。
 *
 * 只在**读取被缺省的键**时抛错：传了的键行为与真实视图完全一致（同一个对象、同一份
 * 引用），所以注入式替身与真实例都照常工作。
 */
function requireProvided<View extends object>(
  provided: Partial<View> | undefined,
  label: string,
): View {
  const source = provided ?? {}

  return new Proxy(source, {
    get(target, key, receiver) {
      // Symbol（`Symbol.toStringTag`、`then` 探测等）与 `in` 都按普通对象处理
      if (typeof key === 'symbol') {
        return Reflect.get(target, key, receiver)
      }

      if (!(key in target)) {
        throw new Error(
          `[test-service-context] 这份 ctx 没有提供 ${label}.${key}：` +
            `被测单元读到了它，说明它确实依赖这项能力——请通过 createTestServiceContext({ ${label}: { ${key}: … } }) 给出` +
            `（真实实例或对外部 I/O 边界的替身，不要替身框架自身的装配）。`,
        )
      }

      return Reflect.get(target, key, receiver)
    },
  }) as View
}
