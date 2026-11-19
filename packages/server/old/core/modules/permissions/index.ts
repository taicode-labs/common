import type { PermissionRoleDefinition } from '../../types.js'

/**
 * 服务级角色声明在 `app` 上的存放键（Symbol，**不进公共契约**）。
 *
 * ## 为什么用一个 Symbol，而不是往 Context 上再加一个槽位
 *
 * 角色声明是**装配期元数据**，不是运行期依赖：`resources` / `config` / `clients` / `services` /
 * `middlewares` / `routers` 没有一个该读它——读它只能是「想按角色集合分支」，而那正是权限
 * 目录要避免的（目录是上报给中心的静态契约，不是业务逻辑的开关）。
 *
 * 唯一需要它的是框架内置的 `auth` 单元（权限自注册）。可见性按需收窄，和身份块
 * （`core/modules/identity`）的处理保持同一形状：值为 Symbol 键，不参与 `Object.keys`、
 * 不进类型增强、也不暴露给业务 ctx。
 *
 * ## 为什么和 `server` 放在一起、由 core 装配挂载
 *
 * `defineServer({ permissions })` 是**定义产物**，`attachServerPermissions` 在 core 的
 * `registerSchemaContract()` 里与 `attachServerIdentity()` 同处调用：两个入口
 * （`startServer` / `generateOpenApi`）都经过那里，所以「挂在 app 上」只有一处，不会出现
 * 「运行期有、出文档没有」的分叉。
 */
const SERVER_PERMISSIONS = Symbol.for('taicode.server/permissions')

/**
 * 把服务级角色声明挂到 `app` 上（装配期调用一次，由 core 固定完成）。
 *
 * 未声明 `permissions` 时传空数组——`undefined` 和 `[]` 在语义上没有区别（都表示「本服务
 * 不声明角色」），统一成数组可以让读取方不必再判空。
 */
export function attachServerPermissions(app: unknown, roles: readonly PermissionRoleDefinition[]): void {
  Object.defineProperty(app, SERVER_PERMISSIONS, { value: roles, enumerable: false, configurable: true })
}

/**
 * 读取服务级角色声明；没有挂载时返回空数组。
 *
 * 与 `readServerIdentity()` 的差别在于**缺省不是错误**：身份块缺失说明装配坏了（`auth` 会抛），
 * 而「没有角色声明」是合法状态（服务把角色都放权限中心管，或一条路由都不需要自动绑定）。
 */
export function readServerPermissions(app: unknown): readonly PermissionRoleDefinition[] {
  const roles = (app as Record<symbol, readonly PermissionRoleDefinition[] | undefined> | undefined)?.[SERVER_PERMISSIONS]
  return roles ?? []
}
