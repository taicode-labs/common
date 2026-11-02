import type { ResourceLifecycle, ResourceUnit } from './types.js'

/**
 * 构造资源单元（唯一的正当方式）。
 *
 * ## 为什么需要外壳
 *
 * 资源多是**第三方对象**：`PrismaClient`、Redis client、HTTP 连接池⋯⋯它们的形状改不了。
 * service 可以直接在对象上挂 `init()`（因为 service 是本仓自己写的），资源不行——
 * `prisma.setup = …` 是在改别人的类型，运行期也未必允许。
 *
 * 所以 `setup()` 挂在**框架私有外壳**上，`value` 原样保留：
 *
 * ```ts
 * resources: (ctx) => ({
 *   database: defineResource(createPrisma(ctx.env.DATABASE_URL), {
 *     async setup() { await pushSchema(ctx.env.DATABASE_URL) },
 *   }),
 * })
 * ```
 *
 * 消费方读 `ctx.resources.database` 拿到的是 `PrismaClient` 本身
 * （`ResourcesView` 会解包），不是 `ResourceUnit<PrismaClient>`。
 *
 * ## 单元是可选的
 *
 * 裸对象照旧可用（无 `setup`、无解包开销）：`resources: () => ({ database: prisma })`。
 * 只有需要「装配期准备」的资源才包一层。
 *
 * ## `setup` 何时跑、谁跑
 *
 * - **何时**：`resources` 槽位构造完成后、`config` 槽位之前；按**对象声明序**逐项 `await`。
 *   排在 `config` 前是硬要求——`config` 常从数据库读（如 `SystemConfig` 表），库没准备好
 *   它就连不上。
 * - **谁**：框架。`startServer` / `createTestServer` 都调；`generateOpenApi` 不调
 *   （出 spec 不构造资源）。应用**永不手调**。
 * - **失败**：立即中断装配并把错误抛给入口（已构造的资源照常释放）。资源准备失败后
 *   `config` / `services` 都没有意义，所以不吞。
 *
 * ## 不要在里面写 `if (ENV === 'test')`
 *
 * 准备动作本身应当是**状态驱动**的：`prisma db push` / `migrate deploy` 都会自己比对现状、
 * 只补差量，生产与测试跑同一份代码。需要区分环境的细节应当从 `ctx.env` 取，而不是让
 * 「跑不跑这个函数」变成环境分支。
 *
 * ## 用例间重置不在本文件
 *
 * 「清表 / 清缓存 / 重新插入样本数据」不适合挂在资源上：资源只知道有哪些表、哪些 key，
 * 不知道**谁往里写了什么**。写在资源上就变成了「新增一个 model 就得回去改一次清库清单」，
 * 漏改只会安静地变脏。
 *
 * 所以它单独成机制：**`packages/server/testdata/*.ts|js`，每个脚本自带 `load()` / `cleanup()`**，
 * 由框架在 `development` / `test` 下自动装载并执行（见 `core/test-support/testdata.ts`）。
 * 数据脚本自己知道要插入什么，也就自己知道怎么删干净。
 */
export function defineResource<Value>(value: Value, lifecycle?: ResourceLifecycle): ResourceUnit<Value> {
  return lifecycle ? { value, ...lifecycle } : { value }
}
