import type { PermissionRoleDefinition } from '../../design/unit/types.js'

/**
 * 服务级角色声明在 `app` 上的存放键（Symbol，**不进公共契约**）。
 *
 * 角色声明是**装配期元数据**，不是运行期依赖：没有任何单元应该按角色集合分支。
 * 唯一需要它的是内置 `modules.auth`（权限目录自注册），与身份块同一形状：
 * Symbol 键、不参与 `Object.keys`、不进类型增强、也不暴露给业务 ctx。
 */
const SERVER_PERMISSIONS = Symbol.for('taicode.server/permissions')

/** 挂载服务级角色声明；未声明时传空数组（`undefined` 与 `[]` 语义相同） */
export function attachServerPermissions(app: unknown, roles: readonly PermissionRoleDefinition[]): void {
  Object.defineProperty(app, SERVER_PERMISSIONS, { value: roles, enumerable: false, configurable: true })
}

/** 读取服务级角色声明；没有挂载时返回空数组（缺省是合法状态，不是装配错误） */
export function readServerPermissions(app: unknown): readonly PermissionRoleDefinition[] {
  const roles = (app as Record<symbol, readonly PermissionRoleDefinition[] | undefined> | undefined)?.[SERVER_PERMISSIONS]
  return roles ?? []
}
