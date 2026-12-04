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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../ui/tooltip.js'
import { openExternal } from '../../core/host.js'
import { useServiceState } from '../../core/use-service-state.js'
import type { StateSource } from '../../core/service-store.js'
import { useTranslate, type Translate } from '../../core/use-translate.js'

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
  /** 检查接口连续失败时的描述 */
  waitingRetryingDescription?: string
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
  /** 已检查次数的提示，`{count}` 为次数 */
  pollCheckedLabel?: string
  /** 下次检查倒计时，`{seconds}` 为秒数 */
  pollNextCheckLabel?: string
  /** 正在发起下一次检查 */
  pollRunningLabel?: string
}

const messages = {
  'zh-CN': {
    opening_title: '正在打开登录页',
    waiting_title: '等待登录',
    success_title: '登录成功',
    error_title: '登录失败',
    cancelled_title: '登录已取消',
    expired_title: '登录已过期',
    opening_description: '正在为您打开登录窗口...',
    waiting_description: '请在新窗口中完成登录',
    waiting_retrying_description: '暂时无法连接认证服务，正在自动重试…',
    success_description: '登录成功！正在跳转...',
    waiting_hint: '登录成功后此窗口将自动关闭',
    error_description: '登录过程中出现错误',
    cancelled_description: '您已取消本次登录',
    expired_description: '登录票据已过期，请重新登录',
    reopen_button: '重新打开登录窗口',
    retry_button: '重新登录',
    cancel_button: '取消',
    close_button: '关闭',
    poll_checked_label: '已检查 {count} 次',
    poll_next_check_label: '下次检查 {seconds} 秒后',
    poll_running_label: '正在检查…',
  },
  'en-US': {
    opening_title: 'Opening Login Page',
    waiting_title: 'Waiting for Login',
    success_title: 'Signed in',
    error_title: 'Login Failed',
    cancelled_title: 'Login Cancelled',
    expired_title: 'Login Expired',
    opening_description: 'Opening the login window...',
    waiting_description: 'Please complete login in the new window',
    waiting_retrying_description: 'Unable to reach the authentication service. Retrying automatically…',
    success_description: 'Signed in. Redirecting...',
    waiting_hint: 'This window will close automatically after successful login',
    error_description: 'An error occurred during login',
    cancelled_description: 'You cancelled this login',
    expired_description: 'The login ticket has expired. Please sign in again',
    reopen_button: 'Reopen Login Window',
    retry_button: 'Sign in again',
    cancel_button: 'Cancel',
    close_button: 'Close',
    poll_checked_label: 'Checked {count} times',
    poll_next_check_label: 'Next check in {seconds}s',
    poll_running_label: 'Checking…',
  },
} as const

type SigninMessageKey = keyof typeof messages['zh-CN']
type SigninTranslate = Translate<SigninMessageKey>

function createDefaultTexts(t: SigninTranslate): Required<SigninDialogTexts> {
  return {
    openingTitle: t('opening_title'),
    waitingTitle: t('waiting_title'),
    successTitle: t('success_title'),
    errorTitle: t('error_title'),
    cancelledTitle: t('cancelled_title'),
    expiredTitle: t('expired_title'),
    openingDescription: t('opening_description'),
    waitingDescription: t('waiting_description'),
    waitingRetryingDescription: t('waiting_retrying_description'),
    successDescription: t('success_description'),
    waitingHint: t('waiting_hint'),
    errorDescription: t('error_description'),
    cancelledDescription: t('cancelled_description'),
    expiredDescription: t('expired_description'),
    reopenButton: t('reopen_button'),
    retryButton: t('retry_button'),
    cancelButton: t('cancel_button'),
    closeButton: t('close_button'),
    pollCheckedLabel: t('poll_checked_label'),
    pollNextCheckLabel: t('poll_next_check_label'),
    pollRunningLabel: t('poll_running_label'),
  }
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
  /** 覆盖默认文案；未传的字段使用当前语言的内置文案 */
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
  const t = useTranslate(messages)
  const texts = useMemo<Required<SigninDialogTexts>>(
    () => ({ ...createDefaultTexts(t), ...props.texts }),
    [props.texts, t],
  )
  const state = useServiceState(service)
  const status = state.dialogStatus === 'idle' ? 'waiting' : state.dialogStatus
  const title = texts[`${status}Title` as keyof SigninDialogTexts] ?? texts.waitingTitle
  const isWaiting = status === 'opening' || status === 'waiting'
  const [clock, setClock] = useState(() => Date.now())

  // 倒计时需要常驻的 1s tick；只在等待态运行，避免空转
  useEffect(() => {
    if (status !== 'waiting') return
    setClock(Date.now())
    const timer = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [status])

  const secondsToNextCheck = state.nextCheckAt === null
    ? null
    : Math.max(0, Math.ceil((state.nextCheckAt - clock) / 1000))
  const pollSummary = [
    state.pollCount > 0 ? texts.pollCheckedLabel.replace('{count}', String(state.pollCount)) : null,
    secondsToNextCheck === null
      ? texts.pollRunningLabel
      : texts.pollNextCheckLabel.replace('{seconds}', String(secondsToNextCheck)),
  ].filter(Boolean).join(' · ')

  const description = (() => {
    switch (status) {
      case 'opening':
        return texts.openingDescription
      case 'waiting':
        // 检查接口的返回状态直接反映在文案上：网络异常时明确告知正在重试
        return state.lastCheckError ? texts.waitingRetryingDescription : texts.waitingDescription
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
                <div className="mt-3 flex items-center gap-2 text-ui-xs text-muted-foreground">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          tabIndex={0}
                          className="relative flex size-2.5 shrink-0 cursor-default items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                          aria-label={pollSummary}
                        >
                          <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand/35 motion-reduce:animate-none" />
                          <span className="relative inline-flex size-1.5 rounded-full bg-brand" />
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top" align="start" sideOffset={6}>
                        {pollSummary}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <span>{texts.waitingHint}</span>
                  <span role="status" className="sr-only">{pollSummary}</span>
                </div>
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
  const t = useTranslate(messages)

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
    ...createDefaultTexts(t),
    ...customTexts
  }), [customTexts, t])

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
