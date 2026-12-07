/**
 * auth service 的权限快照实现与消费接口。
 *
 * 应用可以复用 `AuthService` 承载接口能力，也可以让自己的 auth service 实现
 * `WebAuthService` 契约后交给 `defineWeb({ auth })`。
 */
export * from '../access-control/index.js'
