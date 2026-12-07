/**
 * 兼容入口：auth service、登录流程、权限 hooks 与组件都实现在 core/builtin/auth。
 *
 * 新代码可以直接从 `@taicode/common-web/core` 导入；保留本入口是为了不让已有业务
 * 因目录重组和 auth 域收口同时改两遍 import。
 */
export * from '../../core/builtin/auth/index.js'
export { createAuthGuard } from '../../core/design/app/auth.js'
export type {
  AuthGuardOptions,
  WebAppAuthOptions,
  WebAuthDeniedHandler,
} from '../../core/design/app/auth.js'
