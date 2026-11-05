# 提案：权限操作的角色归属随路由声明（`x-permission`）

> 状态：**已被取代（2026-11-05 晚）**。本文保留为历史：`permission: { roles, grants }`
> 的对象形状在 `4.0.0-beta.14` 改成**角色 key 字符串数组**，角色元数据改由
> `defineServer({ permissions: { roles } })` 声明一次（见 `packages/server/source/core/types.ts`
> 的 `PermissionRoleDefinition`）。取代理由：同一角色的元数据会被复制到每条引用它的路由上；
> UUID 是权限中心分配的身份，不该出现在声明方的代码里。
>
> 以下为**旧方案**原文。
>
> 动机：权限目录（operation）已经「唯一来源 = OpenAPI 文档」，但**「这条操作属于哪个角色」**
> 没有任何声明位置——它散落在权限中心的手写 SQL（account 的 `permission-baseline.ts` 里
> 甚至有 release / expense / notice / aiperf 的 operationId），新服务上线要人工去权限中心建
> 角色、绑操作，改了 operationId 也没有任何机制发现漂移。

## 1. 设计

一条链路、一份真源：

```
routerSchema({ permission: { roles, grants } })
        │  core 的 schema builder 把它改名成 OpenAPI vendor 扩展 `x-permission`
        ▼
OpenAPI 文档（权限目录唯一真源）
        │  extractPermissionCatalog() 顺带读出 roles/grants
        ▼
AuthClient.registerPermissionOperations({ service, version, operations, roles })
        ▼
权限中心（account）：upsert 操作目录 + 按 id upsert 角色 + 按 grants 写绑定
```

### 1.1 声明面

```ts
routerSchema({
  operationId: 'getRelease',
  summary: '获取版本',
  description: '……',
  tags: ['版本'],
  permission: {
    // 服务级角色声明：roleId 固定 UUID，元数据随代码走
    roles: [{ id: RELEASE_BASE_ROLE.id, name: '版本基本权限', description: '获取和下载软件版本信息', global: true }],
    // 操作级引用：这条操作授予哪些角色
    grants: [RELEASE_BASE_ROLE.id],
  },
})
```

- `roles` 是**服务级**，每服务一份（重复声明无害，按 id 去重、后者覆盖前者）；
- `grants` 是**操作级**，空/缺省 = 不自动绑定（只有管理员能调），不做兜底——
  「忘了声明」应该是显式的无权限，而不是被静默塞进某个默认角色。

### 1.2 为什么映射成 `x-permission`

`@fastify/swagger` 只把 schema 里 `x-` 前缀字段原样带进 operation（已核对
`node_modules/@fastify/swagger/lib/spec/openapi/utils.js` 的 `CUSTOM_HEADER` 分支），所以
`routerSchema` 在返回前把 `permission` 改名成 `x-permission`：业务不需要知道这个细节，
文档里也不引入非标准字段。

反过来（放路由 `config` 里）就得再加一条「从 `app.routes` 收集、与文档合并」的路径——
两份来源必然漂移，正是框架一直在避免的。

### 1.3 对外导出

- `extractPermissionCatalog(spec)` / `extractPermissionOperations(spec)`（`/app` 入口）；
- 类型 `PermissionCatalog` / `PermissionDeclaration` / `PermissionOperation` / `PermissionRoleDeclaration`。

导出不只是给 account：**权限中心自己**既是提供方又是消费方，需要在「不启动 HTTP 服务」的
场合（CLI、迁移脚本、测试夹具）把同一份目录同步进自己的库；自建鉴权客户端也可以直接拿
结构化数据拼请求，不必自己解析文档。

## 2. 契约变化

```ts
// before
interface PermissionOperation { operation, summary, description, tags }
interface RegisterPermissionOperationsPayload { service, version, operations }

// after
interface PermissionOperation { operation, summary, description, tags, roles: string[] }  // roles = grants
interface RegisterPermissionOperationsPayload { service, version, operations, roles: PermissionRoleDeclaration[] }
```

`roles` 字段是**新增**：老客户端不读它、老服务端不认它都会自然退化（目录照常注册、
不产生绑定）。account 侧当前实现对缺字段的 payload 做了归一化，升级顺序不敏感。

## 3. 测试

- `core/modules/permission-operations/index.test.ts`：`x-permission` 提取、缺省归一、
  roleId 去重（后者覆盖）、结构不成立的声明丢弃；
- `core/modules/schema/index.test.ts`：`permission` → `x-permission` 映射、无声明不产生字段；
- `core/entries.test.ts`：运行期 `startServer` 上报的 payload 同时带操作与角色声明。

## 4. 不做

- 不引入第二套权限词汇（没有「operation → 角色名」映射表，roleId 是唯一标识）；
- 不做「未声明角色的操作自动兜底到服务基础角色」；
- 不在框架里内置角色表：角色元数据属于业务（account / 各服务），框架只负责透传；
- 不改变「权限目录只从 OpenAPI 文档派生」的原则——本次只是给文档增加一个 vendor 扩展。
