import { toast as sonner } from 'sonner'

import type { ExternalToast } from 'sonner'
import type { ReactElement, ReactNode } from 'react'

/** `toaster` 的选项：与内置 Toaster 的实现一致，应用不需要直接依赖 sonner */
export type WebToastOptions = ExternalToast

export interface WebToast {
  /** 普通消息 */
  message(message: ReactNode, options?: WebToastOptions): string | number
  info(message: ReactNode, options?: WebToastOptions): string | number
  success(message: ReactNode, options?: WebToastOptions): string | number
  warning(message: ReactNode, options?: WebToastOptions): string | number
  error(message: ReactNode, options?: WebToastOptions): string | number
  loading(message: ReactNode, options?: WebToastOptions): string | number
  /** 自定义渲染，`id` 可用于后续 `dismiss` */
  custom(jsx: (id: string | number) => ReactElement, options?: WebToastOptions): string | number
  /** 按 promise 的三个阶段自动切换文案，返回的 id 在 resolve 前保持 loading */
  promise: typeof sonner.promise
  /** 关闭指定 toast；不传 id 时关闭全部 */
  dismiss(id?: string | number): string | number
}

/**
 * 标准应用的统一 toast 能力。
 *
 * 内核在根上挂一次 Toaster（`defineWeb({ ui: { toaster } })` 可替换或关闭），业务只调用
 * 这一份实例，不直接依赖 sonner；以后换实现也只改内核。
 *
 * 组件里通过 `useCore().toaster` 拿（不需要 hooks，也不需要订阅）；service / client
 * 模块的 `create` 从 ctx 直接拿 `toaster`——它是层策略里的输入，不是需要 `uses` 的模块。
 */
export const toaster: WebToast = Object.freeze({
  message: (message: ReactNode, options?: WebToastOptions) => sonner.message(message, options),
  info: (message: ReactNode, options?: WebToastOptions) => sonner.info(message, options),
  success: (message: ReactNode, options?: WebToastOptions) => sonner.success(message, options),
  warning: (message: ReactNode, options?: WebToastOptions) => sonner.warning(message, options),
  error: (message: ReactNode, options?: WebToastOptions) => sonner.error(message, options),
  loading: (message: ReactNode, options?: WebToastOptions) => sonner.loading(message, options),
  custom: (jsx: (id: string | number) => ReactElement, options?: WebToastOptions) => sonner.custom(jsx, options),
  promise: sonner.promise,
  dismiss: (id?: string | number) => sonner.dismiss(id),
})

