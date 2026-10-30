import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'

import type { FastifyInstance } from 'fastify'

/**
 * core `schema`（设计 §5.1）——**框架内置、锁定、不可替换/修改**。
 *
 * 两部分：
 * 1. `registerSchema`：装配 `fastify-type-provider-zod` 的 validator / serializer compiler；
 * 2. `builders`：业务侧构造路由 schema 的约定工厂（`responseSchema` / `routerSchema` / 分页等）。
 */
export function registerSchema(app: FastifyInstance): void {
  type ValidatorCompiler = Parameters<FastifyInstance['setValidatorCompiler']>[0]
  type SerializerCompiler = Parameters<FastifyInstance['setSerializerCompiler']>[0]

  app.setValidatorCompiler(validatorCompiler as unknown as ValidatorCompiler)
  app.setSerializerCompiler(serializerCompiler as unknown as SerializerCompiler)
}

export * from './builders.js'
