import { UNIT_BRAND } from './runtime/types.js'
import type { Unit, UnitLifecycle } from './runtime/types.js'

/**
 * 槽位单元的三种构造入口：`defineStore` / `defineClient` / `defineService`。
 *
 * ## 为什么每个槽位一个函数
 *
 * 三个函数产出的都是**同一个单元外壳**（品牌键 + `value` + 生命周期），行为完全相同；
 * 区别只在**调用点能不能自解释**。槽位是分层的（`stores` → `config` → `clients` → `services`），
 * 读代码的人第一眼要能看出「这个生命周期属于哪一层」，所以不带槽位信息的通用 `defineUnit`
 * 不再提供：`defineStore(prisma, { … })` / `defineClient(http, { … })` /
 * `defineService(cache, { … })` 一对一直给。
 *
 * ## 为什么需要外壳
 *
 * 槽位里常放**第三方对象**：`PrismaClient`、Redis client、HTTP 连接池⋯⋯它们的形状改不了。
 * service 可以直接在对象上挂 `init()` / `clean()` / `dispose()`（因为 service 是本仓自己写的），
 * 第三方对象不行——`prisma.init = …` 是在改别人的类型，运行期也未必允许。
 *
 * 所以生命周期挂在**框架私有外壳**上，`value` 原样保留：
 *
 * ```ts
 * stores: ({ env }) => ({
 *   database: defineStore(new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) }), {
 *     init: () => database.$connect(),
 *     clean: () => truncateAll(database),          // 测试期：恢复 init 之后的基线
 *     dispose: () => database.$disconnect(),
 *     classifyError: (error) => (isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null),
 *   }),
 * })
 * ```
 *
 * 消费方读 `ctx.stores.database` 拿到的是 `PrismaClient` 本身（`SlotView` 会解包），
 * 不是 `Unit<PrismaClient>`。
 *
 * ## 单元是可选的
 *
 * 裸对象照旧可用（无生命周期、无解包开销）：`stores: () => ({ database: prisma })`。
 * 只有需要生命周期 / 错误分类的槽位项才包一层。**`false` 表示静态关闭**（键存在、值为 `false`）：
 * 视图里保留 `false`，单元表里剔除。
 *
 * `services` 额外识别裸对象上的 `init` / `clean` / `dispose`（自家对象直接挂方法就行），
 * `defineService` 只用于「放进 `services` 的第三方对象」。
 *
 * ## 三个阶段何时跑、谁跑
 *
 * - **`init`**：本阶段构造完成后、下一阶段工厂之前；按**对象声明序**逐项 `await`。排在
 *   `config` 前是硬要求——`config` 常从数据库读（如 `SystemConfig` 表），库没准备好它就连不上。
 * - **`clean`**：**只给测试**（`TestServer.reset()`）。契约是「恢复到 `init` 之后的基线」，
 *   不是「清空一切」；生产关闭流程不调它。
 * - **`dispose`**：关闭时**逆序**执行（与 `init` 相反），失败只记日志、不打断后续释放。
 *
 * 应用**永不手调**这三个方法。
 *
 * ## 不要在里面写 `if (ENV === 'test')`
 *
 * 准备动作本身应当是**状态驱动**的：`prisma db push` / `migrate deploy` 都会自己比对现状、
 * 只补差量，生产与测试跑同一份代码。需要区分环境的细节应当从 `ctx.env` 取，而不是让
 * 「跑不跑这个函数」变成环境分支。
 *
 * ## 用例间重置不在本文件
 *
 * 「清表 / 清缓存 / 重新插入样本数据」不适合挂在存储上：存储只知道有哪些表、哪些 key，
 * 不知道**谁往里写了什么**。写在存储上就变成了「新增一个 model 就得回去改一次清库清单」，
 * 漏改只会安静地变脏。单元的 `clean()` 只负责「把本单元自身恢复到基线」；**样本数据**
 * 单独成机制：**`packages/server/testdata/*.ts|js`，每个脚本自带 `load()` / `cleanup()`**
 * （见 `core/test-support/testdata.ts`）。
 */

function createUnit<Value>(value: Value, lifecycle?: UnitLifecycle): Unit<Value> {
  return { [UNIT_BRAND]: true, value, ...lifecycle }
}

/** `stores` 槽位的单元：我们**拥有**的有状态设施（数据库 / Redis / cache⋯⋯）。 */
export function defineStore<Value>(value: Value, lifecycle?: UnitLifecycle): Unit<Value> {
  return createUnit(value, lifecycle)
}

/** `clients` 槽位的单元：我们**调用**的外部服务客户端。 */
export function defineClient<Value>(value: Value, lifecycle?: UnitLifecycle): Unit<Value> {
  return createUnit(value, lifecycle)
}

/** `services` 槽位的单元：只用于放进 `services` 的第三方对象（自家对象直接挂生命周期方法即可）。 */
export function defineService<Value>(value: Value, lifecycle?: UnitLifecycle): Unit<Value> {
  return createUnit(value, lifecycle)
}