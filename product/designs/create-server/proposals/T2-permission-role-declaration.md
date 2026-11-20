# 提案：权限操作的角色归属随路由声明（历史）

> 状态：**已被取代（2026-11-05 晚）**，只作历史。`permission: { roles, grants }` 的对象形状在 `4.0.0-beta.14` 改成**角色 key 字符串数组**，角色元数据由 `defineServer({ roles })` 声明一次（见 [`../design.md`](../design.md) §5.3 与 `packages/server/source/core/types.ts` 的 `PermissionRoleDefinition`）。
>
> 原提案：路由 schema 里用 `permission: { roles, grants }` 声明权限归属，由 core 改成 OpenAPI vendor 扩展 `x-permission`，再由权限中心读取并 upsert 角色与绑定。
>
> 取代原因：同一角色的元数据会被复制到每条引用它的路由上；UUID 是权限中心分配的身份，不该出现在声明方的代码里。现行做法是路由只写角色 key，角色元数据集中声明一次。
>
> 正文已按 `../design.md` §11 的维护约定删除，避免旧的对象形状被当成规格。
