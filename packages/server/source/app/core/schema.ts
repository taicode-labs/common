import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'

import type { FastifyInstance } from 'fastify'

/**
 * core `schema`（设计 §5.1）——**框架内置、锁定、不可替换/修改**。
 *
 * 装配 `fastify-type-provider-zod` 的 validator / serializer compiler；响应 schema 由框架统一
 * 生成（业务侧用 `../schema/index.js` 的 `responseSchema`）。
 */
export function registerSchema(app: FastifyInstance): void {
  type ValidatorCompiler = Parameters<FastifyInstance['setValidatorCompiler']>[0]
  type SerializerCompiler = Parameters<FastifyInstance['setSerializerCompiler']>[0]

  app.setValidatorCompiler(validatorCompiler as unknown as ValidatorCompiler)
  app.setSerializerCompiler(serializerCompiler as unknown as SerializerCompiler)
}
