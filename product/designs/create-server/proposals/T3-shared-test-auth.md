# T3：共享测试认证（`testServer.auth`）与鉴权替身（`testAuth`）

> 前置：`design.md` §5.2.2 / §7.4 / §7.5 / §10-23 / §10-24 / §10-32、`T1-test-support-gaps.md` §6 / §11、`T2-layered-test-toolkit.md`。
> 来源：2026-11-15 account / expense 测试重复清点（本文 §2.4）。
> 状态：**设计定稿，本轮只写文档**。代码按 §9 分阶段落地；本文不含任何需要立即改动的代码。
>
> **2026-11-15 修订（`defineServer` 落定后）**：`design.md` §10-35 把 `defineServer` 收口为「四个工厂槽位 + `assemble`」，**没有 `middlewares` 数组、没有按名字定位的单元**。替身注入的公开写法是 **`services` 槽位的 `auth` 键组合定义**（换掉生产定义里的那一项，§0 D2 / `design.md` §7.5.6）。内置插件由框架预设默认安装（`design.md` §10-38）：业务不写 `ctx.app.register(authPlugin, ...)`，插件句柄也不在包出口；预设从 `services.auth` 取出 client，插件侧把它记入按 `app` 索引的注册表（§3.2）。本文其余部分（`AuthSessionIssuer` / `testServer.auth` / `testAuth` 替身）不受影响。

---

## 0. 结论先行

三件事，边界各不相同：

| # | 结论 | 落点 | 谁实现 |
| --- | --- | --- | --- |
| **D1** | **服务端只有 auth，没有「sign-in」这个概念**：`AuthClient`（校验 + 目录注册）不变，同模块新增可选伴生接口 `AuthSessionIssuer`（`issueSession` / `revoke`）。`TestServer.auth.issueSession(credentials)` **进程内调用 auth 插件注册的那个提供方**，不经过路由、不写 cookie | `common`：`auth-provider/types.ts` 四个类型 + `TestServer.auth` + 插件侧的注册表 | 签发逻辑由提供方实现：account 用真实 `Secret` + `signToken`；消费方可选实现为 HTTP 调 account 的登录端点 |
| **D2** | 消费方仓（expense / release / notice / observai）的提供方是远程网关，测试用**框架提供的 `AuthClient` 替身**；替身同样实现 `issueSession`，所以 `testServer.auth` 在五仓同形 | `common`：`export * as testAuth`（`createStubAuthClient` / `createRejectingAuthClient` / `createTestSession`）；注入方式是 **`services` 槽位的 `auth` 键组合定义** | 替身由框架提供；生产客户端仍是各仓自己的实现 |
| **D3** | 领域夹具（用户 / 管理员 / 角色授权 / 安全码 / 账单科目……）**留在仓内** | `account/packages/server/testing/`、`expense/packages/server/testing/` | 各仓自己 |

一句话：**测试认证 = 用凭据向 auth 提供方换一份会话，把返回的 token 放进 `Authorization` 头。** 框架不认登录路径、不认 cookie 名、不认 `Secret` 表——这些要么属于提供方，要么属于登录端点自己的测试。

### 0.1 为什么叫 `auth`，不叫 `signIn` / `signOut`

- **`sign-in` 是端点 / 业务流程的名字，不是服务端能力**。框架只认识两件事：`auth` 中间件（每条请求校验凭证）与 auth 提供方（校验 + 目录注册）。测试要的是「一个能过 `verify` 的会话」，不是「跑一遍某个 URL」。
- **不同提供方的「登录」形态根本不同**：account 是用户名密码 + `Secret` 行；OIDC 网关可能是授权码换 token；内部 IAM 可能是直接签发。把它们统一叫 `signIn` 等于把某一种实现的名字写进契约；`issueSession(credentials)` 描述的是能力本身。
- **换提供方是组合，不是登录**：把 `services` 槽位的 `auth` 键换掉、再喂回 `defineServer`，不触发任何请求。测试写 `createTestServer({ ...server, services })`，语义是「这台服务器的 auth 用这个提供方」，而不是「先登录一次」。`defineServer` 没有 `middlewares` 数组可供按名字替换（`design.md` §10-35）——组合定义本身就是公开写法，不需要额外的助手。

命名对照：

| 旧（同日早稿） | 定稿 | 理由 |
| --- | --- | --- |
| `TestServer.signIn()` / `signOut()` | `TestServer.auth.issueSession()` / `revoke()` | 方法挂在 `auth` 命名空间下，语义是「认证能力」，不是某个端点 |
| `AuthSessionIssuer.signIn()` / `signOut?()` | `AuthSessionIssuer.issueSession()` / `revoke?()` | 提供方能力：签发 / 撤销会话 |
| `AuthSignInPayload` / `AuthSignInResult` | `AuthCredentials` / `AuthSession` | 入参是凭据，出参是会话 |
| `defineServer({ authRoutes })` + `app.inject()` | **删除**（同日早稿已作废） | 不声明路径、不注入路由 |
| 手写 `defineServer({ ...server, middlewares })` 换替身 | `defineServer({ ...server, services })` 换 `auth` 键 | 替身是 `services` 槽位里的 `auth` 项，组合定义即公开写法 |

### 0.2 与同日早稿的差别（`authRoutes` → provider 契约）

本文件早稿让 `defineServer({ authRoutes })` 声明 `POST /sign-in`，`TestServer.signIn()` 用 `app.inject()` 打真实路由。现改为 **provider 契约**，理由三条：

1. **认证要的是一份能过 `verify` 的会话，不是「跑一遍端点」。** 端点测试有自己的文件；把每条用例的前置都变成一次 HTTP 往返，等于给所有测试加了一个它们并不验证的依赖。
2. **provider 本来就已被插件持有。** `authPlugin` 从 options 收到的 client 就是应用选的提供方；测试要签发，直接用它即可。不需要新槽位、不需要声明路径、不需要从响应里解析 `Set-Cookie`。
3. **消费方仓根本到不了真实端点。** 它们的 `/sign-in` 在 account 上，进程内 `inject` 不会命中；它们的测试身份本来就只能来自替身。让替身实现同一个 `issueSession`，五个仓的写法才真正同形。

代价：`auth.issueSession()` 不再顺带证明登录端点可用（由端点测试负责），也不产出 cookie（需要 cookie 的用例直接 `inject` 登录端点，自己读 `Set-Cookie`）。

### 0.3 为什么签发必须由提供方完成

token 不是自解释的字符串。account 的 `verify` 链路是：

```text
parseToken(token)                               // 解出 JWT 里的 secretKey
secretService.getSecret(secretKey)              // 查 Secret 行
verifyToken(token, { secretKey, secretValue })  // 用行里的 key/value 验签
```

见 `account/packages/server/source/helpers/gateway/gateway.ts:262-286`。所以一个能被**真** provider 接受的 token，只能由持有签发材料的一方产生。分工因此是：

| 要素 | 归属 | 理由 |
| --- | --- | --- |
| 签发算法（`Secret` 行、`signToken`、密码与状态校验） | 提供方（account） | 是签发方的领域逻辑；框架只声明「调用什么」，不复制「怎么签」 |
| 凭据（用户名 / 明文密码） | 应用的 `testdata/` | 基线脚本插的是真实用户（真实哈希）；框架不认识密码规则 |
| 会话形状（`token` / `headers` / `user`） | 框架 | 契约级、提供方中性：任何签发方返回的都是「一个 token + 一个用户」 |
| 登录**端点**（路径、限流、`Set-Cookie`、响应信封） | 应用的路由 | 端点测试归 `auth/basic/router.test.ts` 这类文件；认证能力不需要为此付路径依赖 |

---

## 1. 判据复核（C1–C4）

| 判据 | `testServer.auth`（+ `services` 槽位组合） | `testAuth` 替身 |
| --- | --- | --- |
| **C1 重复次数** | 满足：account 内本地登录助手 2 份 + 5 份 `givenUser` 内联 + 2 处 `beforeEach` 内联 + 10 文件 15 处 `signToken`；expense / release / notice / observai 各仓还会再抄一份 | 满足：expense 23 处、release 4 处、observai 3 处伪造 `request.user`，全部是同一个「伪造提供方」动作 |
| **C2 领域无关** | 满足：入参是 `{ username, password, extra? }`——凭据的通用形状；不含 `Secret` 表、cookie 名、角色等 account 概念 | 满足：实现的是 `AuthClient` 的两个方法，外加可选的会话伴生接口，不引用任何仓的类型 |
| **C3 边界可注入** | 满足：签发是提供方的**可选实现**，框架只按接口调用 | 满足：`AuthClient` 本身就是 §5.2.2 定义的**可替换提供方**，测试替身落在同一个接缝上 |
| **C4 框架自己也需要** | 满足：`createTestServer` 的验收用例本身就要「带身份的请求」 | 满足：`authPlugin` 的错误语义、跳过判定、`request.user` 赋值，都只能靠替身做表驱动验证 |

> T1 §0 的 C2 行曾把 `signInAs` 列为反例。反例仍然成立：**`issueSessionAs(user)`（按领域用户造会话、依赖该仓的 `Secret` 表）不进框架**。`issueSession(credentials)` 不同——它不知道也不关心「这个 username 在业务里意味着谁」，只负责把凭据交给提供方。

---

## 2. 现状代码

### 2.1 框架：`TestServer` 没有任何 auth / request 辅助

`common/packages/server/source/core/test-support/test-server.ts:84`（节选）：

```ts
export interface TestServer<Stores, Config, Clients, Services, Env> {
  readonly app: FastifyInstance
  readonly env: AppEnv<Env>
  readonly stores: StoresView<Stores>
  readonly config: Awaited<Config>
  readonly clients: ClientsView<Clients>
  readonly services: Awaited<Services>
  readonly log: LoggerLike
  reset(): Promise<void>
  reprovision(): Promise<TestServer<Stores, Config, Clients, Services, Env>>
  [Symbol.asyncDispose](): Promise<void>
}
```

auth 提供方契约（`core/modules/auth-provider/types.ts`）只有两个能力：

```ts
export interface AuthClient {
  verify(payload: AuthVerifyPayload): Promise<AuthVerifyResult>
  registerPermissionOperations(payload: RegisterPermissionOperationsPayload): Promise<void>
}
```

`ServerDefinition`（`core/types.ts`）只有 `app` / `permissions?` / `stores` / `config` / `clients?` / `services`，外加第二个入参 `assemble`——**没有「登录路由在哪」的声明，也没有「谁能签发会话」的出口**。所以每个仓的测试都自己写：

### 2.2 account：同一段登录逻辑的五种形态

**形态 A —— 本地登录助手（2 份近拷贝）**，`source/modules/permission/router.test.ts:158`：

```ts
async function signIn(username: string, password: string): Promise<string> {
  const response = await testServer.app.inject({
    method: 'POST',
    url: '/sign-in',
    payload: { username, password },
  })

  expect(response.statusCode, response.body).toBe(200)
  return response.json().data.token
}
```

`source/modules/user/router.test.ts:113` 与它逐字节相同（只差注释）。

**形态 B —— `givenUser` 内联登录**，`source/modules/user/router.test.ts:74`：

```ts
async function givenUser(
  username?: string,
  { admin = true, password = 'password123' }: { admin?: boolean; password?: string } = {},
) {
  const name = username ?? `user-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
  const user = await db.user.create({ data: { username: name, password: hashUserPassword(password) } })

  if (admin) {
    await testServer.services.permissionService.createPermissionUserRoleBinding(
      { log: testServer.log }, user.id, ACCOUNT_SUPER_ADMIN_ROLE.id,
    )
    await db.securityCode.create({ /* 一条 Verified 的安全码 */ })
  }

  const token = await signIn(name, password)
  return { id: user.id, username: name, password, token }
}
```

其余 4 份 `givenUser` 变体（`cross` / `email` / `security-binding` / `security-code`）结构相同、参数不同。

**形态 C —— 手工签 token 的 admin `beforeEach`（7 份近拷贝）**，`source/modules/user/api-key/router.test.ts:74`：

```ts
beforeEach(async () => {
  await testServer.reset()
  db = testServer.stores.database

  await db.user.update({ where: { id: USER_ID }, data: { username: 'admin' } })
  await testServer.services.permissionService.createPermissionUserRoleBinding(
    { log: testServer.log }, USER_ID, ACCOUNT_SUPER_ADMIN_ROLE.id,
  )

  const secret = await testServer.services.secretService.createSecret(
    USER_ID,
    { type: 'SignIn' },
    { userAgent: 'vitest', referer: '', ipAddress: '127.0.0.1', requestId: 'test-request' },
  )
  authToken = signToken(
    { secretKey: secret.key, secretValue: secret.value },
    { createdTime: secret.createdTime, expiredTime: secret.deletedTime!, data: { userId: USER_ID, username: 'admin' } },
  )
})
```

形态 C 的问题不只是重复：它**手抄了签发实现**（`Secret` 行 + `signToken` + payload 字段），于是签发逻辑一变，10 个文件的 15 处副本就一起过期。它要表达的动作，正是提供方 `issueSession` 应当封装的东西。

**形态 D —— 固定 token 的 `inject` 包装（5 份逐字节相同）/ 带 token 参数的同义变体（3 份）**：

```ts
function inject(url: string, payload: Record<string, unknown> = {}) {
  return testServer.app.inject({ method: 'POST', url, payload, cookies: { token: authToken } })
}
```

**形态 E —— 临时角色授权（5 份近拷贝，每份都必须记得 `clearAll()`）**，`source/modules/permission/router.test.ts:170`：

```ts
async function grantOperations(operations: string[], { userId = TEST_USER_ID, effect = 'Allow' } = {}) {
  const role = await db.permissionRole.create({ data: { name: `test-permission-${Date.now()}-${Math.random()}`, global: false } })
  for (const operation of operations) {
    await db.permissionRoleOperationBinding.create({ data: { roleId: role.id, service: 'account', operation, effect } })
  }
  await db.permissionRoleUserBinding.create({ data: { roleId: role.id, userId } })

  // 判定结果有缓存：授权发生在 reset 之后，必须自己打掉旧结论
  await testServer.stores.cache.clearAll()
  return { roleId: role.id }
}
```

### 2.3 expense：把 `request.user` 直接钉死的假 app

`expense/packages/server/source/test/app.ts:27`：

```ts
function createTestRequestContextPlugin(options: TestRequestContextOptions) {
  const { user, token } = options

  return fastifyPlugin(async (app: FastifyInstance) => {
    app.decorateRequest('user')
    app.decorateRequest('token')

    app.addHook('onRequest', async (request) => {
      // 启用伪造时（现状由一个布尔选项控制，此处略去）
      request.user = user
      request.token = token
    })
  })
}
```

`source/plugins/auth.ts:219` 的生产中间件则完全不同：它 `import { gatewayVerify }`，在 `preValidation` 里直接请求 account 网关，并自带一份错误码映射表。**测试与生产在「身份从哪来」这一点上没有任何交集**——这正是「绿了也证明不了接线」的典型形态。

### 2.4 重复清点

| 动作 | account | expense | release / notice / observai |
| --- | --- | --- | --- |
| 真实登录（本地助手 / 内联） | 2 + 5 + 2 | 0 | 0 |
| 手工 `signToken` | 10 文件 / 15 处 | 0 | 0 |
| 「改基线用户名 + 绑超管 + 签 token」`beforeEach` | 7 | 0 | 0 |
| 伪造 `request.user` / `request.token` | 0 | 23 处 / 22 文件 | 4 + 3 |
| 固定 token 的 `inject` 包装 | 5 + 3 | 351 处裸 `inject` | — |
| 临时角色授权 + `clearAll()` | 5 | 0 | 0 |
| 基线 UUID 字面量 `789e4567…-002` | 10 文件 | — | — |

> 注：expense 现有的 `createTestApp` 伪造用户选项与本节的「`services` 槽位组合定义」**不是一回事**：前者直接把对象塞进 `request.user`（要删），后者换的是真实的 auth 提供方。

---

## 3. 改后：框架 API

### 3.1 契约：`AuthClient` 不变，会话能力是同一模块的可选伴生接口

```ts
// core/modules/auth-provider/types.ts —— 与 `AuthClient` 同文件、同出口

/** 认证的入参：凭据的通用形状；额外字段由提供方自己解释 */
export interface AuthCredentials {
  username: string
  password: string
  /** 透传给提供方的额外字段（如 account 的 `expiryDays`） */
  extra?: Readonly<Record<string, unknown>>
}

/** 认证的结果：`token` 是可直接放进 `Authorization` 头的原始令牌 */
export interface AuthSession {
  token: string
  /** 提供方视角的用户对象，原样进请求上下文 */
  user?: unknown
}

/**
 * **可选的会话能力**：能签发 / 撤销会话的提供方实现它（account 是签发方）。
 *
 * `auth` 中间件**不调用**本接口——它只做 `verify` / `registerPermissionOperations`；
 * `TestServer.auth` 从中间件注册的同一个 client 上取用。纯校验网关（OIDC / 只为
 * `verify` 服务的远程客户端）可以不实现，测试改用 `testAuth.createStubAuthClient()`。
 */
export interface AuthSessionIssuer {
  issueSession(credentials: AuthCredentials): Promise<AuthSession>
  /** 可选：销毁会话（删除 Secret / 调提供方的登出端点） */
  revoke?(token: string): Promise<void>
}

/** 插件与测试共用的提供方形状：校验必有，会话可选 */
export type AuthProvider = AuthClient & Partial<AuthSessionIssuer>
```

> 为什么不是直接给 `AuthClient` 加方法：那条契约对**框架插件**是冻结的（只消费两个能力），会话能力只有测试与内部工具在用。拆成 `Partial<AuthSessionIssuer>` 让「不能签发的网关」继续合法，也让「能签发」变成显式选择，而不是所有实现都被迫写一个抛错的 `issueSession`。

### 3.2 注册：插件把 client 交给测试侧

`authPlugin` 的 options（`AuthPluginOptions.client`）类型从 `AuthClient` 放宽为 `AuthProvider`，并在插件体执行时记入一个按 `app` 实例索引的 WeakMap：

```ts
// plugins/auth/registry.ts（插件层内部，不进包根导出）
const providers = new WeakMap<FastifyInstance, AuthProvider>()

export function attachAuthProvider(app: FastifyInstance, provider: AuthProvider): void {
  providers.set(app, provider)
}

export function getAuthProvider(app: FastifyInstance): AuthProvider | undefined {
  return providers.get(app)
}
```

```ts
// plugins/auth/index.ts —— authPlugin 的插件体开头
attachAuthProvider(ctx.app, options.client)
```

约束与理由：

- **一个 app 只应注册一个 `auth` 插件**。重复注册时最后一个生效（WeakMap 覆盖）；这与「两条 auth 链同时跑」本来就是病态配置一致，文档写明即可。
- **WeakMap 不持有强引用**：`app.close()` 后条目可回收；`reprovision()` 换新 app 自然换新条目；`reset()` 不换 app，因此 provider 与会话语义都保持同一实例。
- 生产入口不读这个注册表；它只是「插件实际使用的那个 client」的可达引用，不引入第二份实例。

### 3.3 组合定义：换 `services` 槽位里的 `auth` 项

> **结构约束**：`defineServer` 没有 `middlewares` 数组、没有按名字定位的单元（`design.md` §10-35）。所以换提供方只能是「换定义里的叶子」，不存在「按名字替换数组某一项」的助手。

替换提供方不需要框架助手：把生产定义 `services` 里产出 `auth` 的那一项换掉，其余槽位与 `assemble` 原样保留。

```ts
const serverWithStub = defineServer(
  { ...server, services: (ctx) => ({ ...server.services(ctx), auth: testAuth.createStubAuthClient() }) },
  server.assemble,
)
```

约束与理由：

- **只换提供方，不换行为**：跳过判定、错误归类、权限目录自注册仍由框架固定；`cookieNames` 仍是 `authPlugin` 的内部透传参数（预设不传，走身份块 / 默认值）。
- **只能换生产定义里真实存在的项**：`services` 工厂产出什么，预设就交给插件什么；测试改的是生产代码本来就有的 `auth` 键，不是按名字改数组。
- **`AuthGate` 在定义处校验**：替身必须实现 `verify` + `registerPermissionOperations`（`StubAuthClient` 天然满足），否则组合定义处就编译失败，不会拖到运行期。
- **返回克隆而非改原对象**：`server` 是不可变定义，组合只产生新定义；`SlotGate` 与泛型随展开保留，可再次喂给 `createTestServer` / `startServer`。
- **生产也可用**：组合定义没有任何测试专属逻辑；只是实际只有测试会换那一项。

### 3.4 测试对象：`TestServer.auth` / `TestSession`

```ts
// core/test-support/test-server.ts
export interface TestSession {
  /** 提供方返回的原始令牌（可直接放进 `Authorization`） */
  readonly token: string
  /** 提供方返回的用户对象（原样；account 是 `User`，替身默认 `{ id: 'test-user' }`） */
  readonly user?: unknown
  /** `user.id` 的便捷投影（`user` 不是带 `id` 的对象时为 `undefined`） */
  readonly userId?: string
  /** `{ authorization: 'Bearer <token>' }`，可直接展开进 `inject` / `fetch` */
  readonly headers: Readonly<Record<string, string>>
}

/** 测试视角的认证面：服务端只有 auth，没有 sign-in */
export interface TestAuth {
  /**
   * 调**中间件注册的 auth 提供方**的 `issueSession`（`AuthSessionIssuer`），返回可直接使用的会话。
   *
   * - 没有提供方 / 提供方没实现 `issueSession` → `TEST_AUTH_UNAVAILABLE`；
   * - 提供方抛出的错误**原样透出**（`INCORRECT_PASSWORD` / `USER_SUSPENDED` / 网关不可用……），
   *   与 `verify` 的失败语义一致；
   * - 返回了但没有字符串 `token` → `TEST_AUTH_SESSION_FAILED`（提供方违反契约）；
   * - **不缓存会话**：每次调用都真签发；`reset()` 会清掉 Secret 行，旧会话随之失效。
   */
  issueSession(credentials: AuthCredentials): Promise<TestSession>

  /**
   * 调提供方的 `revoke(token)`（可选能力）。未注册提供方 / 未实现 `revoke`
   * → `TEST_AUTH_UNAVAILABLE`。撤销本身幂等，不校验结果。
   */
  revoke(session: TestSession): Promise<void>
}

export interface TestServer<Stores, Config, Clients, Services, Env> {
  // …既有字段不变

  /** 认证面：`issueSession` / `revoke`（见上） */
  readonly auth: TestAuth
}
```

实现骨架（框架内部，落地时照此写）：

```ts
const auth: TestAuth = {
  issueSession: async (credentials) => {
    const provider = getAuthProvider(app)
    if (!provider?.issueSession) {
      throw new SystemError(
        'TEST_AUTH_UNAVAILABLE',
        undefined,
        '尚未注册可签发会话的 auth 提供方：在 services 槽位提供 auth（实现 AuthClient），且 client 实现 AuthSessionIssuer.issueSession',
      )
    }

    // 提供方自己的拒绝（密码错 / 用户暂停 / 网关失败）不包装：与 verify 同一条错误语义
    const result = await provider.issueSession(credentials)
    if (typeof result?.token !== 'string' || result.token.length === 0) {
      throw new SystemError(
        'TEST_AUTH_SESSION_FAILED',
        { result },
        'auth 提供方的 issueSession 没有返回非空 token',
      )
    }

    const user = result.user
    const userId = user != null && typeof user === 'object' && 'id' in user && typeof user.id === 'string'
      ? user.id
      : undefined

    return {
      token: result.token,
      user,
      userId,
      headers: { authorization: `Bearer ${result.token}` },
    }
  },

  revoke: async (session) => {
    const provider = getAuthProvider(app)
    if (!provider?.revoke) {
      throw new SystemError('TEST_AUTH_UNAVAILABLE', undefined, 'auth 提供方没有实现 revoke')
    }
    await provider.revoke(session.token)
  },
}
```

三个**必须写进 docblock** 的实现约束：

1. **不注入路由、不解析 `Set-Cookie`**：会话只有值（token / user），来源是提供方返回值。需要 cookie 的用例直接 `app.inject()` 登录端点，自己读 `response.cookies`——cookie 名与 domain 变体由写它的那一方决定，框架不复制 `resolveCookieNames`。
2. **会话是值不是句柄**：`TestSession` 不持有 Secret / service 引用，因此可以跨 `reset()` 存在（只是失效），也可以由 `testAuth.createTestSession()` 在没有服务端的情况下造出来。
3. **不自动重试、不补认证**：签发失败就是失败，错误原样透出——测试要能区分「密码错了」和「根本没注册提供方」。

### 3.5 提供方实现：account 侧面

account 的 `createAccountAuthClient`（`source/auth.ts:51`）从 `AuthClient` 扩为 `AuthProvider`，新增两个方法；签发逻辑与 `POST /sign-in` **共用同一段生产代码**：

```diff
// account/packages/server/source/auth.ts
-function createAccountAuthClient<C>(ctx: MiddlewareContext<C, AccountServices>): AuthClient {
+function createAccountAuthClient<C>(ctx: MiddlewareContext<C, AccountServices>): AuthProvider {
   return {
     verify: async (input) => { /* 不变：委托 gatewayService.verify */ },
     registerPermissionOperations: async payload => { /* 不变 */ },
+
+    // 测试认证走这里：与 POST /sign-in 共用同一段签发逻辑
+    issueSession: async ({ username, password, extra }) => {
+      const user = await ctx.services.userService.getUserByUsernameOrThrow(username)
+      if (!(await ctx.services.userService.isCorrectUserPassword(user.id, password))) {
+        throw new UserError('INCORRECT_PASSWORD')
+      }
+      if (await ctx.services.userStatusService.checkUserStatus(user.id, 'Suspended')) {
+        throw new UserError('USER_SUSPENDED', { userId: user.id }, '账户已被暂停，无法登录')
+      }
+      if (await ctx.services.userStatusService.checkUserStatus(user.id, 'WaitingForSignUpEmailVerify')) {
+        throw new UserError('USER_EMAIL_PENDING_VERIFICATION', { userId: user.id }, '账户待验证')
+      }
+
+      // 与 /sign-in 路由共用：createSecret + signToken + expiredTime
+      const { token } = await ctx.services.authSessionService.createSession(user.id, {
+        expiryDays: extra?.expiryDays as number | undefined,
+        metadata: { userAgent: 'vitest', referer: '', ipAddress: '127.0.0.1', requestId: 'test-request' },
+      })
+      return { token, user }
+    },
+
+    revoke: async token => {
+      await ctx.services.authSessionService.revoke(token)
+    },
   }
 }
```

配套的生产侧抽取（不是测试专用代码，路由同时受益）：

| 抽取项 | 现在 | 改后 |
| --- | --- | --- |
| `createSession` | `/sign-in` handler 内联 `secretService.createSecret` + `signToken` | `authSessionService.createSession(userId, options)`，路由与 client 共用 |
| `revoke` | `/sign-out` handler 内联「解析 token → 删除 Secret」 | `authSessionService.revoke(token)`，路由与 client 共用 |

**`server.ts` 只需要在 `services` 工厂里产出 `auth: createAccountAuthClient(ctx)`**（这不是新增声明，而是 auth 客户端的唯一契约位置）：预设取出它交给内置 `auth` 插件，插件的注册表自动拿到它。`/sign-in` 与 `/sign-out` 路由本身完全不变（限流、cookie、响应信封都留在端点里，由端点测试覆盖）。

### 3.6 `testAuth` 命名空间：替身也实现会话能力

```ts
// core/modules/auth-provider/test-helpers.ts —— 与契约同目录、同出口（redis-queue 的 `test` 是范本）
export interface StubAuthClient extends Required<AuthProvider> {
  /** 每次 verify 的入参：可断言 operation / store / metadata 是否被中间件正确组装 */
  readonly verifyCalls: readonly AuthVerifyPayload[]
  /** 每次权限目录注册的 payload：`onReady` 每次启动 / `reset()` 重放都会追加一条 */
  readonly registeredCatalogs: readonly RegisterPermissionOperationsPayload[]
}

export function createStubAuthClient(options?: {
  user?: unknown                        // 默认 { id: 'test-user' }
  token?: string                        // 默认 'test-token'
  verify?: AuthClient['verify']         // 设了则完全接管（构造拒绝 / 异常）
  issueSession?: AuthSessionIssuer['issueSession'] // 设了则完全接管（构造签发失败）
}): StubAuthClient

/** 一律抛指定错误（默认 `UserError('INVALID_TOKEN')`），用于鉴权失败用例 */
export function createRejectingAuthClient(error?: unknown): StubAuthClient

/** 手工会话：不需要服务端（纯函数测试 / 过期或篡改 token 的负向用例） */
export function createTestSession(overrides?: Partial<TestSession>): TestSession
```

`createStubAuthClient` 的实现要点：

- `issueSession` **忽略凭据**，返回 `{ token: options.token ?? 'test-token', user: options.user ?? { id: 'test-user' } }`。替身证明的是「中间件 → `request.user` → handler」的接线，不是密码规则；要测凭据规则用真 provider 或传 `issueSession` 覆盖。
- `revoke` resolve（no-op）；`registerPermissionOperations` **记录后 resolve**，不能抛——`onReady` 无条件调用它，抛错会让每次启动都刷错误日志。
- `verifyCalls` / `registeredCatalogs` 是**只读视图**，内部数组不外露。
- `createRejectingAuthClient` 的 `registerPermissionOperations` 同样 resolve（否则启动期刷错），只让 `verify` / `issueSession` 抛。

```ts
// plugins/index.ts —— 新增一行命名空间导出（根入口再 star 转出）
// 不叫 `test`：包根已有一个 `test` 命名空间（redis-queue），两个同名 star-export
// 会在包根互相抵消成「不可见」，且 TypeScript 不会报错。
export * as testAuth from './modules/auth-provider/test-helpers.js'
```

### 3.7 同一条用例：改前 / 改后

**改前**（account，路由测试）：

```ts
beforeEach(async () => {
  await testServer.reset()
  db = testServer.stores.database
  authToken = await signIn('testuser', TEST_USER_PASSWORD)
})

async function signIn(username: string, password: string): Promise<string> {
  const response = await testServer.app.inject({ method: 'POST', url: '/sign-in', payload: { username, password } })
  expect(response.statusCode, response.body).toBe(200)
  return response.json().data.token
}

function inject(url: string, payload?: unknown) {
  return testServer.app.inject({ method: 'POST', url, cookies: { token: authToken }, payload: payload ?? {} })
}

it('应返回当前用户权限清单', async () => {
  const response = await inject('/permission/user/operation/list', {})
  expect(response.statusCode).toBe(200)
})
```

**改后**（account —— 生产提供方自己签发）：

```ts
beforeEach(async () => {
  await testServer.reset()
  session = await testServer.auth.issueSession(TEST_USER)   // 调 account 的 AuthProvider.issueSession
})

it('应返回当前用户权限清单', async () => {
  const response = await kit.request(session).post('/permission/user/operation/list', {})
  kit.expectOk(response)
})
```

**改后**（expense，消费方 —— 提供方是替身）：

```ts
const serverWithStub = defineServer(
  { ...server, clients: (ctx) => ({ ...server.clients!(ctx), auth: testAuth.createStubAuthClient({ user: TEST_USER }) }) },
  server.assemble,
)
const testServer = await createTestServer(serverWithStub)

// 同一个 auth 面：替身的 issueSession 直接返回配置的用户与 token
const session = await testServer.auth.issueSession({ username: 'anyone', password: 'anything' })
const response = await testServer.app.inject({
  method: 'POST',
  url: '/invoice/list',
  headers: session.headers,
  payload: {},
})
```

---

## 4. account 仓内 kit（`packages/server/testing/`）

认证已在框架（经提供方），kit 只装 account 领域的东西。**它不接管生命周期**：`createTestServer` / `reset()` / `app.close()` 仍由测试自己写——kit 是纯绑定，不是第二个构造入口。认证直接走 `testServer.auth`，kit **不再转发同名方法**。

```ts
// testing/index.ts
const kit = createTestKit(testServer)          // 只是一份引用，不建服务器、不管 reset
const session = await testServer.auth.issueSession(TEST_USER)
const asUser = kit.request(session)            // { get, post, inject }，自带 session.headers
const admin = await kit.given.admin()          // 新用户 + account.super-admin + 已验证安全码

await asUser.post('/user/list', {})
kit.expectOk(response)                         // 断言 200 + status 'SUCCESS'，返回 data
kit.expectError(response, 400, 'INVALID_TOKEN')
```

```ts
export interface TestKit {
  request(session?: TestSession | null): {
    get(url: string): Promise<LightMyRequestResponse>
    post(url: string, payload?: unknown): Promise<LightMyRequestResponse>
    inject(options: InjectOptions): Promise<LightMyRequestResponse>
  }
  given: Given
  expectOk<T>(response: LightMyRequestResponse): T
  expectError(response: LightMyRequestResponse, statusCode: number, code: string): void
  readonly constants: typeof import('./constants')
}
```

`given` 首批（每项对应 §2.4 里清点出的重复）：

| 助手 | 替代 |
| --- | --- |
| `given.user({ username?, password?, admin?, securityCode? })` | 5 份 `givenUser` 变体 + 28 处直写 `User` |
| `given.admin()` | 7 份「改基线用户名 + 绑超管 + 手工签 token」 |
| `given.roleWithPermissions(operations, { userId?, effect? })` | 5 份 `grantOperations`（含 `cache.clearAll()`） |
| `given.securityCode(userId, options)` | security-binding / user / security-code 里的 `Verified` 行 |
| `given.emailBinding` / `given.totpBinding` | 2 组各 2 份变体 |
| `given.config(key, value)` / `given.deleteConfig(key)` | 6 处配置直写 |
| `given.apiKey` / `given.secret` / `given.setting` / `given.userStatus` / `given.ticket` | 6 个 5–30 行的行构造器 |

两条纪律：

- `given.user` 走真实 `userService.createUser(ctx, ...)`（哈希、唯一性、缓存失效都是生产逻辑）；只有需要**固定字节**（固定 UUID / 固定时间戳）的行才直写，且 docblock 写清「service 为何到不了」。
- `given.admin()` **不再手工 `signToken`**：它就是 `given.user({ admin: true })`，会话由 `testServer.auth.issueSession` 经 account 的 `AuthProvider.issueSession` 签发（同一段生产逻辑）。手工签 token 只剩一种合法用途——构造**过期 / 篡改 token** 的负向用例，且只出现在需要的那个文件里。

常量出口统一：`TEST_USER` / `TEST_USER_2`（转发 `testdata/01-database.ts`）、`ADMIN_ROLE`（`ACCOUNT_SUPER_ADMIN_ROLE`），消掉 10 处 UUID 字面量。

---

## 5. expense 迁移映射（本轮不落地）

### 5.1 前置依赖（缺一不可）

1. 升级到带 `AuthSessionIssuer` / `testAuth` 的 common 版本；
2. 生产装配迁到 `defineServer`（expense 当前仍是旧形态）；
3. `source/plugins/auth.ts` 的 `createAuth()` 改为构造 `AuthProvider`，并把实例作为 **`services` 槽位的 `auth` 键**产出（内置插件由预设安装，业务不注册）：
   - 客户端实现 `verify`（`gatewayVerify` + 端点路径 + 服务凭证）；
   - `issueSession` **可选**：若要支持集成测试里的真实认证，就实现为 `POST account/sign-in`；纯单测不需要，替身会提供；
   - 自带的那张错误码映射表（`INVALID_TOKEN` / `AUTH_FAILED` / `SECURITY_CODE_REQUIRED` / `PROHIBITED_BY_PERMISSION` → `UserError`）**删除**：错误归类归框架（§10-24），客户端实现只负责把提供方的拒绝抛成 `UserError`；
4. `source/test/prisma.ts` 的清理 / 基线并入 `testdata/` + 存储 `clean()`；`source/test/app.ts` 删除。

### 5.2 迁移对照

| 现在 | 改后 |
| --- | --- |
| `createTestApp`（伪造用户 + 路由注入） | `createTestServer(server)`；路由由生产 `assemble` 注册 |
| `request.user = TEST_USER`（23 处） | `const session = await testServer.auth.issueSession(...)` → `session.headers`（替身的 `issueSession` 返回同一个 user） |
| `token: {} as Token` | `session.token`（替身默认 `'test-token'`） |
| 手写 `createResponseHandler()` 副本 | 框架 core 的信封（同一份实现） |
| 45 份手写 `createTestDb + cleanupTestData` | `createTestServer` + `reset()` |
| 23 条手排 `deleteMany` | 存储 `clean()`（`database` 存储一处声明） |

替身注入只写一段组合定义：

```ts
const serverWithStub = defineServer(
  { ...server, clients: (ctx) => ({ ...server.clients!(ctx), auth: testAuth.createStubAuthClient({ user: TEST_USER }) }) },
  server.assemble,
)
const testServer = await createTestServer(serverWithStub)
```

它换的是**提供方一个叶子**；`services` / `assemble` 里的全部插件与路由仍来自生产定义。

领域夹具（`BillingItemGroup` / `product` / `unit` / `wallet` / `invoice`）留在 `expense/packages/server/testing/given.ts`，**不进制框架**（C2 不满足）。

---

## 6. 与既有决定的关系

| 既有口径 | 本条处理 |
| --- | --- |
| `T1 §6`：`TestServer.signIn()`，`defineServer({ authRoutes: { signIn: 'POST /sign-in' } })` | **采纳会话能力、修正落点与名字**：不声明路由、不加适配槽位；能力是 `AuthSessionIssuer.issueSession`，挂在现有 `AuthClient` 提供方上（§3.1） |
| `T1 §6.3`：会话 cookie 名走 `resolveCookieNames(config, declared)` | **作废**：测试认证不产出 cookie。需要 cookie 的用例直接 `inject` 登录端点读 `Set-Cookie`（§3.4 约束 1） |
| `T1 §6.3`：否决 `defineTestAuth` 适配层 | **维持**：本文没有新增适配层，会话能力是提供方自身能力的暴露 |
| `T1 §11`：「不提供 `createTestAuthClient`——让测试绕开整条鉴权链路」 | **由 D2 取代**。当时的反例是「在有真实登录链路的仓里替换整个 `AuthClient`」；现行替身只用于**提供方本身就是外部叶子**的仓，框架中间件照常运行，且替身连 `issueSession` 一起实现 |
| `T1 §10.3`：「T5 落地后 17 份 `signToken` 收口成 `testdata` 真实用户 + `server.signIn(...)`」 | 结论不变、名字更新为 `testServer.auth.issueSession(...)`；「17」按本轮清点为「15 处 / 10 文件」 |
| `design.md §7.5.6`：测试文件内本地 `signIn()` 助手 | **退休**：改为 `testServer.auth.issueSession()`（§3.4） |
| `design.md §7.5.8`：不做 `requestUser` / `requestToken` | **不变**。「需要身份就认证一次」的指向现在真实存在了 |
| `design.md §10-32`：登录走真实 `signIn()` | 结论不变、名字更新：`auth.issueSession()` 从「计划」变为「本文定义」。**不经过路由**不等于假鉴权：每次请求仍走真实 `verify` |
| `T2-layered-test-toolkit.md` | T3 **不是**分层工具：不提供阶段句柄、不提供 core-only app、不恢复任何已撤销方案 |
| `account/product/server-test-hygiene-audit.md §6.2` 的 `createTestContext()` | **否决**（见 §7）：kit 不持有生命周期 |
| `account/product/server-framework-migration.md §10.3` 的 `source/test/auth-client.ts` | 改由 `testAuth.createStubAuthClient` + `services` 槽位 `auth` 键组合定义提供；account 自己的测试走真实提供方，不用替身 |

---

## 7. 明确不做

| 项 | 判据 | 结论 |
| --- | --- | --- |
| **`signIn()` / `signOut()` 作为框架 API** | `sign-in` 是端点 / 业务流程的名字；服务端只有 auth。不同提供方的登录形态也不同 | **不提供**；能力叫 `auth.issueSession` / `auth.revoke`（§0.1） |
| 框架给 `AuthClient` 加强制的会话方法 | 纯校验网关（OIDC / 远程 verify 客户端）没有签发能力；强制实现等于逼它们写抛错桩 | 可选伴生接口 `AuthSessionIssuer` |
| 登录路径声明（旧稿的 `authRoutes`） | `issueSession()` 不需要路径；路径属于端点测试与提供方的实现 | 不提供 |
| 在 `issueSession()` 里写 cookie / 解析 `Set-Cookie` | cookie 是端点的 HTTP 关注点；会话只承诺「能过 verify 的 token」 | 不提供 |
| 框架代注册登录路由 | 路由属应用；且消费方仓根本没有可打的本进程登录端点 | 不提供 |
| `issueSessionAs(user)`（按领域用户造会话） | C2 不满足；测试用凭据调提供方的 `issueSession`，或让替身按配置返回用户 | 不提供 |
| 「按名字替换插件 / 中间件某一项」的助手 | `defineServer` 没有 `middlewares` 数组；能换的只有 `services` 槽位里的 `auth` 项，而组合定义本来就是公开写法 | 不提供（`design.md` §10-35） |
| `createTestSession()` 返回可反查服务端 Secret 的句柄 | 会话是值不是句柄；反查需求属于「造过期 token」的个例，显式调 `auth-sdk` | 不提供 |
| 会话缓存 / 跨用例复用 | `reset()` 清 Secret 行，缓存的会话只会变成伪绿 | 不提供 |
| `createTestContext()` / 第二个装配入口 | 生命周期只有一个所有者：测试文件自己 | 不提供（沿用 T1/T2） |

---

## 8. 风险与边界

| 风险 | 处理 |
| --- | --- |
| **一个 app 只有一个 provider** | 注册表按 app 索引、后注册覆盖。组合定义只换叶子、不会追加第二条链；手写两条 auth 链本来就是病态配置，文档写明 |
| **`reset()` 之后会话失效** | Secret 行被清空 / 提供方会话被清；测试必须在 `beforeEach` 之后拿会话。文档与示例统一 `beforeEach` 内认证 |
| **`reprovision()` 之后 auth 面重新绑定** | 注册表按 app 索引，新 app 需要重新注册 `authPlugin`；组合定义的 `clients` 工厂在重装配时自然重跑，替身照常注入 |
| **替身不校验凭据** | `createStubAuthClient().issueSession` 忽略用户名密码。密码规则、用户状态、限流这些**端点语义**由 account 的真实 provider 与登录端点测试覆盖；消费方仓只负责「接线」 |
| **登录端点不再被 `auth.issueSession()` 覆盖** | `/sign-in` 的限流、`Set-Cookie`、错误码映射只在端点测试里被证明。这是 §0.2 的显式取舍；端点测试必须存在（account 已有） |
| **`revoke` 是可选能力** | 未实现 → `TEST_AUTH_UNAVAILABLE`。account 实现它（删除 `SignIn` Secret），替身实现为 no-op |
| **会话里的 `user` 形状由提供方决定** | `TestSession.user` 是 `unknown`；`userId` 只是 `user.id` 的投影。需要强类型时在仓内 `as` / 解析，框架不猜 |

---

## 9. 落地顺序（本轮不做）

1. **框架**：`AuthCredentials` / `AuthSession` / `AuthSessionIssuer` / `AuthProvider`；`authPlugin` 的 `client` 放宽 + 注册表；`TestSession` / `TestAuth` / `TestServer.auth`；`core/modules/auth-provider/test-helpers.ts` + `core/index.ts` 的 `testAuth` 导出；各自的行为测试（含 `TEST_AUTH_UNAVAILABLE` / `TEST_AUTH_SESSION_FAILED` / 提供方抛错透出 / `reset()` 后失效）。
2. **account**：抽出 `authSessionService.createSession` / `revoke`（路由与 client 共用，路由行为不变）；`createAccountAuthClient` 增加 `issueSession` / `revoke`；**`server.ts` 无改动**；20 个左右测试文件从本地 `signIn` / `givenUser` / admin token / `inject` 包装迁到 `testServer.auth.issueSession` + `testing/` kit；`signToken` 只保留在「过期 / 篡改 token」用例。
3. **expense / release / notice / observai**：先完成生产装配迁到 `defineServer`（含 `createAuth` 改为构造 `AuthProvider` 并作为 `services.auth` 产出），再建各自 `testing/given.ts`，身份统一用 `services` 槽位的 `auth` 键组合定义 + `testAuth` 替身 + `testServer.auth.issueSession`。
