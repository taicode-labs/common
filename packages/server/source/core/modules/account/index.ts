/**
 * `core/modules/account` 的出口：**只有类型，没有实现、没有地址**。
 *
 * 实现由业务服务提供（`createAuthMiddleware({ account })`）：框架不建 HTTP 客户端、
 * 不认任何 account 路径、不做签名、不管超时——见 `types.ts` 文件头与设计 §5.2.2。
 */

export type {
  AccountClient,
  AccountVerifyPayload,
  AccountVerifyResult,
  AuthVerifyMetadata,
  RegisterPermissionOperationsPayload,
} from './types.js'
