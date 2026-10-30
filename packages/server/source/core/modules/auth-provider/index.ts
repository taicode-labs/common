/**
 * `core/modules/auth-provider` 的出口：**只有类型，没有实现、没有地址**。
 *
 * 实现由业务服务提供（`createAuthMiddleware({ client })`）：框架不建 HTTP 客户端、
 * 不认任何地址、不做签名、不管超时——见 `types.ts` 文件头与设计 §5.2.2。
 *
 * 提供方是**可替换**的：account 只是当前的主要实现，不是框架的预设。
 */

export type {
  AuthClient,
  AuthVerifyMetadata,
  AuthVerifyPayload,
  AuthVerifyResult,
  RegisterPermissionOperationsPayload,
} from './types.js'
