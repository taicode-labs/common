/**
 * 服务身份与角色声明。
 *
 * 两者都在 `startServer(app, { identity })` 里由业务提供一次：身份不是模块值，
 * 不参与依赖图——它在任何 layer 的 setup 里都应该是同一个常量。
 */

/**
 * 身份块：非 env 派生。
 *
 * `version` **必填、无默认值**（缺它就是编译错误，杜绝「悄悄兜底成 1.0.0」）。
 */
export interface AppIdentity {
  /** 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签 */
  readonly title: string
  readonly service: string
  /** openapi `info.version` + 权限操作自注册；建议从 package.json 读入 */
  readonly version: string
}

/**
 * 一条**服务级**角色声明。
 *
 * 角色的名称 / 描述 / 是否全局（对所有用户自动生效）是**服务级**事实：同一个角色会被多条
 * 路由引用，而路由只该回答「这条操作要求哪些角色」。把元数据挂在路由上，同一个 key 会在
 * N 条路由上出现 N 份副本——改一次名字要改 N 处，漏改一处就出现「同名角色两个描述」，
 * 而权限中心是按 key 幂等写入的，最后谁覆盖谁取决于路由注册顺序。
 *
 * 所以声明拆成两半：角色元数据在服务定义里写一次，路由上只写 `key` 引用
 * （`routerSchema({ permissions: ['account.basic'] })`）。
 */
export interface PermissionRoleDefinition {
  /** 稳定标识（权限中心按它幂等 upsert）；建议 `服务名.角色名` */
  readonly key: string
  readonly name: string
  readonly description?: string
  /** 是否对所有用户自动生效（不进用户-角色绑定表） */
  readonly global?: boolean
}

/** `startServer` 的 `identity` 输入：身份块 + 可选的本次装配一起上报的角色声明 */
export interface ServerIdentity extends AppIdentity {
  readonly roles?: readonly PermissionRoleDefinition[]
}
