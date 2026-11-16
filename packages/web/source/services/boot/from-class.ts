import { defineModule } from '@taicode/common-base/boot'
import { runInAction } from 'mobx'

import type { BootModule } from '@taicode/common-base/boot'

/**
 * web 现有服务的兼容契约：`init(): Promise<boolean>` + 可选的 `dispose()`。
 *
 * 新代码建议直接实现 `ModuleLifecycle`；这两个 helper 只服务于「类 + `init()`」的存量写法。
 */
export interface InitializableService {
  inited?: boolean
  init?(): unknown
  dispose?(): unknown
}

export class ServiceInitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ServiceInitError'
  }
}

function withLifecycle<T extends InitializableService>(token: unknown, create: () => T): BootModule<T> {
  let instance: T | undefined

  return defineModule(
    token,
    () => {
      instance = create()
      return instance
    },
    {
      init: async () => {
        const result = await instance?.init?.()

        // 旧契约：必须返回 boolean；新契约：返回 void / undefined 也可
        if (result !== undefined && typeof result !== 'boolean') {
          throw new ServiceInitError('Service init must return a boolean value.')
        }
        if (result === false) {
          throw new ServiceInitError('Service init returned false.')
        }

        if (instance !== undefined) {
          runInAction(() => {
            instance!.inited = true
          })
        }
      },
      dispose: async () => {
        await instance?.dispose?.()
      },
    },
  )
}

/** 无参类：`new ServiceClass()` */
export function fromClass<T extends InitializableService>(token: unknown, ServiceClass: new () => T): BootModule<T> {
  return withLifecycle(token, () => new ServiceClass())
}

/** 需要构造参数的类 / 已有实例：由调用方提供 factory */
export function fromFactory<T extends InitializableService>(token: unknown, factory: () => T): BootModule<T> {
  return withLifecycle(token, factory)
}
