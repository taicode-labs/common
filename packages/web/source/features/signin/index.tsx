import React, { useCallback, useEffect, useMemo, useState } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import {
  CheckCircleIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  ArrowTopRightOnSquareIcon,
  ArrowPathIcon,
  ShieldCheckIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline'

import { SigninService } from './service.js'
import type { SigninDialogStatus, SigninState } from './service.js'
import type { SigninApi } from './types.js'
import { SigninContext } from './context.js'
import { Button } from '../../ui/button.js'
import { openExternal } from '../../core/host.js'
import { useServiceState } from '../../core/use-service-state.js'
import type { StateSource } from '../../core/service-store.js'

export { useSignin } from './context.js'

// 导出类型定义
export type {
  SigninApi,
  SigninStatus,
  SigninApiError,
  ApplySigninResult,
  CheckStatusResult,
} from './types.js'

/**
 * 登录弹窗文案配置
 */
export interface SigninDialogTexts {
  /** 打开登录页标题 */
  openingTitle?: string
  /** 等待登录标题 */
  waitingTitle?: string
  /** 登录成功标题 */
  successTitle?: string
  /** 登录失败标题 */
  errorTitle?: string
  /** 登录已取消标题 */
  cancelledTitle?: string
  /** 票据已过期标题 */
  expiredTitle?: string
  /** 正在打开登录窗口描述 */
  openingDescription?: string
  /** 请在新窗口中完成登录描述 */
  waitingDescription?: string
  /** 登录成功描述 */
  successDescription?: string
  /** 登录成功后此窗口将自动关闭提示 */
  waitingHint?: string
  /** 登录过程中出现错误描述 */
  errorDescription?: string
  /** 登录已被取消描述 */
  cancelledDescription?: string
  /** 票据已过期描述 */
  expiredDescription?: string
  /** 重新打开登录窗口按钮文字 */
  reopenButton?: string
  /** 重新登录按钮文字 */
  retryButton?: string
  /** 取消按钮文字 */
  cancelButton?: string
  /** 关闭按钮文字 */
  closeButton?: string
}

/**
 * 默认文案
 */
const defaultTexts: Required<SigninDialogTexts> = {
  openingTitle: '正在打开登录页',
  waitingTitle: '等待登录',
  successTitle: '登录成功',
  errorTitle: '登录失败',
  cancelledTitle: '登录已取消',
  expiredTitle: '登录已过期',
  openingDescription: '正在为您打开登录窗口...',
  waitingDescription: '请在新窗口中完成登录',
  successDescription: '登录成功！正在跳转...',
  waitingHint: '登录成功后此窗口将自动关闭',
  errorDescription: '登录过程中出现错误',
  cancelledDescription: '您已取消本次登录',
  expiredDescription: '登录票据已过期，请重新登录',
  reopenButton: '重新打开登录窗口',
  retryButton: '重新登录',
  cancelButton: '取消',
  closeButton: '关闭'
}

/**
 * 登录弹窗需要的服务契约。
 *
 * 组件只依赖这个接口；业务可以用自己的实现（适配已有认证系统），
 * 不必使用内置的 `SigninService`，直接结构满足即可。
 */
export interface SigninDialogService extends StateSource<SigninState> {
  /** 弹窗是否打开（`dialogStatus !== 'idle'`） */
  readonly isDialogOpen: boolean
  /** 当前登录页地址；没有票据时为 null */
  readonly signinUrl: string | null
  /** 发起登录，返回需要打开的登录页地址；失败返回 null */
  start(): Promise<string | null>
  /** 关闭弹窗（保留票据状态） */
  closeDialog(): Promise<void>
  /** 取消登录流程并清空票据 */
  cancel(): Promise<void>
}

/**
 * 登录状态弹窗组件
 */
export interface SigninDialogProps {
  service: SigninDialogService
  /** 覆盖默认文案；未传的字段使用内置中文文案 */
  texts?: Partial<SigninDialogTexts>
}

function SigninStateIcon({ status }: { status: SigninDialogStatus }): React.ReactElement {
  const styles: Record<SigninDialogStatus, string> = {
    idle: 'bg-muted text-muted-foreground',
    opening: 'bg-brand-soft text-brand',
    waiting: 'bg-brand-soft text-brand',
    success: 'bg-success-soft text-success',
    error: 'bg-danger-soft text-danger',
    cancelled: 'bg-warning-soft text-warning',
    expired: 'bg-warning-soft text-warning',
  }

  const icon = (() => {
    switch (status) {
      case 'opening':
        return <ArrowPathIcon className="size-5 animate-spin" aria-hidden="true" />
      case 'waiting':
        return <ShieldCheckIcon className="size-5" aria-hidden="true" />
      case 'success':
        return <CheckCircleIcon className="size-5" aria-hidden="true" />
      case 'error':
        return <XCircleIcon className="size-5" aria-hidden="true" />
      case 'expired':
        return <ClockIcon className="size-5" aria-hidden="true" />
      case 'cancelled':
        return <ExclamationTriangleIcon className="size-5" aria-hidden="true" />
      default:
        return <ShieldCheckIcon className="size-5" aria-hidden="true" />
    }
  })()

  return (
    <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${styles[status]}`}>
      {icon}
    </span>
  )
}

export const SigninDialog = (props: SigninDialogProps): React.ReactElement => {
  const { service } = props
  const texts = useMemo<Required<SigninDialogTexts>>(
    () => ({ ...defaultTexts, ...props.texts }),
    [props.texts],
  )
  const state = useServiceState(service)
  const status = state.dialogStatus === 'idle' ? 'waiting' : state.dialogStatus
  const title = texts[`${status}Title` as keyof SigninDialogTexts] ?? texts.waitingTitle
  const isWaiting = status === 'opening' || status === 'waiting'

  const description = (() => {
    switch (status) {
      case 'opening':
        return texts.openingDescription
      case 'waiting':
        return texts.waitingDescription
      case 'success':
        return texts.successDescription
      case 'error':
        return state.errorMessage || texts.errorDescription
      case 'cancelled':
        return texts.cancelledDescription
      case 'expired':
        return texts.expiredDescription
      default:
        return texts.waitingDescription
    }
  })()

  const handleReopenWindow = () => {
    if (service.signinUrl) openExternal(service.signinUrl)
  }

  const handleRetry = async () => {
    const url = await service.start()
    if (url) openExternal(url)
  }

  const preventClose = () => {
    // 票据等待期间由取消或关闭按钮显式结束，避免误触遮罩中断轮询。
  }

  return (
    <DialogPrimitive.Root open={service.isDialogOpen} onOpenChange={(open: boolean) => !open && preventClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-(--dialog-width-signin) -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-(--radius-ui-lg) border border-border bg-card text-foreground shadow-(--shadow-overlay) duration-(--motion-base) data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
        >
          {status === 'waiting' && (
            <span
              key={state.pollCount}
              className="ui-poll-track absolute inset-x-0 top-0 h-0.5 bg-brand-soft"
              aria-hidden="true"
            />
          )}
          <div className="flex gap-4 p-5">
            <SigninStateIcon status={status} />
            <div className="min-w-0 flex-1 pt-0.5">
              <DialogPrimitive.Title className="text-ui-lg font-semibold tracking-[-0.01em]">
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1.5 text-ui-sm leading-5 text-muted-foreground">
                {description}
              </DialogPrimitive.Description>
              {status === 'waiting' && (
                <>
                  <div className="mt-2.5 flex items-center gap-2 text-ui-xs font-medium text-muted-foreground">
                    <span className="relative flex size-2 shrink-0" aria-hidden="true">
                      <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand/45 motion-reduce:animate-none" />
                      <span className="relative inline-flex size-2 rounded-full bg-brand" />
                    </span>
                    <span role="status">正在自动检查登录状态</span>
                    <span className="ml-auto whitespace-nowrap text-ui-2xs font-normal tabular-nums text-muted-foreground/70" aria-hidden="true">
                      {state.pollCount > 0 ? `已检查 ${state.pollCount} 次` : '准备检查'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-ui-xs text-muted-foreground">{texts.waitingHint}</p>
                </>
              )}
            </div>
          </div>

          {status !== 'success' && (
            <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/35 px-5 py-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={isWaiting ? () => void service.cancel() : () => void service.closeDialog()}
              >
                {isWaiting ? texts.cancelButton : texts.closeButton}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={isWaiting ? handleReopenWindow : () => void handleRetry()}
                disabled={isWaiting && !service.signinUrl}
              >
                {isWaiting ? (
                  <>
                    <ArrowTopRightOnSquareIcon aria-hidden="true" />
                    {texts.reopenButton}
                  </>
                ) : (
                  texts.retryButton
                )}
              </Button>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/**
 * 登录弹窗 Provider
 * 提供登录方法给子组件使用
 */
export interface SigninDialogProviderProps {
  children: React.ReactNode
  /** API 配置，用于适配不同的认证系统 */
  apis: SigninApi
  /** 文案配置，用于 i18n */
  texts?: SigninDialogTexts
}

export const SigninDialogProvider = (props: SigninDialogProviderProps): React.ReactElement => {
  const { children, apis: apiConfig, texts: customTexts } = props

  // 组件内部实例：随 Provider 存在、卸载时 dispose，不注册进任何容器
  const [signinService, setSigninService] = useState(() => new SigninService(apiConfig))

  useEffect(() => {
    // StrictMode 会 mount → cleanup → mount 重放 effect。清理时实例已经 dispose，
    // 如果重放继续用它，整棵子树订阅的就是死 store（弹窗永远不再更新）；这里换一个新实例，
    // 下一次 effect 再在它上面 init。真实卸载时 effect 不会重放，实例按原计划释放。
    if (signinService.isDisposed()) {
      setSigninService(new SigninService(apiConfig))
      return
    }
    void signinService.init()
    return () => { signinService.dispose() }
  }, [signinService])

  // 合并默认文案和自定义文案
  const texts = useMemo(() => ({
    ...defaultTexts,
    ...customTexts
  }), [customTexts])

  const handleSignin = useCallback(async () => {
    const url = await signinService.start()
    if (url) {
      openExternal(url)
    }
  }, [signinService])

  const contextValue = useMemo(() => ({
    signin: handleSignin
  }), [handleSignin])

  return (
    <SigninContext.Provider value={contextValue}>
      {children}
      <SigninDialog service={signinService} texts={texts} />
    </SigninContext.Provider>
  )
}
