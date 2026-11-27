import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import {
  CheckCircleIcon,
  XCircleIcon,
  ExclamationTriangleIcon,
  ClockIcon
} from '@heroicons/react/24/outline'

import { SigninService } from './service.js'
import type { SigninState } from './service.js'
import type { SigninApi } from './types.js'
import { SigninContext } from './context.js'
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
 * 简单的按钮组件
 */
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'outline'
}

const Button = ({ variant = 'primary', className = '', children, ...props }: ButtonProps): React.ReactElement => {
  const baseStyles = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius)] text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 h-10 px-4 py-2'
  const variantStyles = variant === 'primary'
    ? 'bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90'
    : 'border border-[var(--input)] bg-[var(--background)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]'
  
  return (
    <button
      className={`${baseStyles} ${variantStyles} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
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

export const SigninDialog = (props: SigninDialogProps): React.ReactElement => {
  const { service } = props
  const texts = useMemo<Required<SigninDialogTexts>>(
    () => ({ ...defaultTexts, ...props.texts }),
    [props.texts],
  )
  const state = useServiceState(service)
  const title = texts[`${state.dialogStatus}Title` as keyof SigninDialogTexts] ?? texts.waitingTitle

  // 禁止关闭弹窗，防止用户误操作
  const preventClose = () => {
    // 不执行任何操作，阻止关闭
  }

  // 重新打开登录窗口
  const handleReopenWindow = () => {
    if (service.signinUrl) {
      openSigninWindow(service.signinUrl)
    }
  }

  // 取消登录
  const handleCancel = () => {
    service.cancel()
  }

  // 关闭弹窗
  const handleClose = () => {
    service.closeDialog()
  }

  // 重新开始登录
  const handleRetry = async () => {
    const url = await service.start()
    if (url) {
      openSigninWindow(url)
    }
  }

  /**
   * 打开登录窗口
   */
  const openSigninWindow = (url: string) => {
    openExternal(url)
  }

  /**
   * Opening 状态 - 正在打开登录窗口
   */
  const OpeningState = () => (
    <motion.div
      key="opening"
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.2 }}
      className="flex flex-col items-center gap-4"
    >
      <div className="relative flex items-center justify-center mb-8">
        {/* 外圈旋转环 */}
        <motion.div
          className="absolute size-16 rounded-full border-4 border-transparent border-t-emerald-600 border-r-emerald-600"
          animate={{ rotate: 360 }}
          transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
        />
        {/* 内圈反向旋转环 */}
        <motion.div
          className="absolute size-12 rounded-full border-4 border-transparent border-b-emerald-400 border-l-emerald-400"
          animate={{ rotate: -360 }}
          transition={{ duration: 1.5, repeat: Infinity, ease: 'linear' }}
        />
        {/* 中心脉冲点 */}
        <motion.div
          className="size-3 rounded-full bg-emerald-600"
          animate={{
            scale: [1, 1.2, 1],
            opacity: [1, 0.7, 1]
          }}
          transition={{ duration: 1, repeat: Infinity }}
        />
      </div>
      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.1 }}
        className="text-base font-semibold text-[var(--foreground)]"
      >
        {texts.openingDescription}
      </motion.p>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="mt-2 flex gap-2"
      >
        <Button variant="primary" onClick={handleReopenWindow}>
          {texts.reopenButton}
        </Button>
        <Button variant="outline" onClick={handleCancel}>
          {texts.cancelButton}
        </Button>
      </motion.div>
    </motion.div>
  )

  /**
   * Waiting 状态 - 等待用户登录
   */
  const WaitingState = () => (
    <motion.div
      key="waiting"
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.2 }}
      className="flex flex-col items-center gap-4"
    >
      <div className="relative mb-2 size-16">
        <motion.div
          className="size-16 rounded-full border-4 border-emerald-200 dark:border-emerald-900"
          animate={{ scale: [1, 1.1, 1] }}
          transition={{ duration: 2, repeat: Infinity }}
        />
        <motion.div
          className="absolute inset-0 rounded-full border-4 border-emerald-400"
          animate={{ scale: [1, 1.3, 1], opacity: [0.75, 0, 0.75] }}
          transition={{ duration: 2, repeat: Infinity }}
        />
        <motion.svg
          className="absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 text-emerald-600"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.1 }}
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </motion.svg>
      </div>
      <p className="text-base font-semibold text-[var(--foreground)]">
        {texts.waitingDescription}
      </p>
      <p className="text-xs text-[var(--muted-foreground)]">
        {texts.waitingHint}
      </p>
      <div className="mt-2 flex gap-2">
        <Button variant="primary" onClick={handleReopenWindow}>
          {texts.reopenButton}
        </Button>
        <Button variant="outline" onClick={handleCancel}>
          {texts.cancelButton}
        </Button>
      </div>
    </motion.div>
  )

  /**
   * Success 状态 - 登录成功
   */
  const SuccessState = () => (
    <motion.div
      key="success"
      initial={{ opacity: 0, scale: 0.5 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.5 }}
      transition={{ duration: 0.3, type: 'spring' }}
      className="flex flex-col items-center gap-4"
    >
      <motion.div
        className="mb-2"
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ delay: 0.1, type: 'spring', stiffness: 200 }}
      >
        <CheckCircleIcon className="size-16 text-emerald-600 dark:text-emerald-400" />
      </motion.div>
      <motion.p
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="text-base font-semibold text-[var(--primary)]"
      >
        {texts.successDescription}
      </motion.p>
    </motion.div>
  )

  /**
   * Error 状态 - 登录失败
   */
  const ErrorState = () => (
    <motion.div
      key="error"
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.2 }}
      className="flex flex-col items-center gap-4"
    >
      <motion.div
        className="mb-2"
        initial={{ scale: 0 }}
        animate={{ scale: 1, rotate: [0, -10, 10, -10, 0] }}
        transition={{ scale: { delay: 0.1 }, rotate: { delay: 0.2, duration: 0.5 } }}
      >
        <XCircleIcon className="size-16 text-red-600 dark:text-red-400" />
      </motion.div>
      <p className="text-base font-semibold text-[var(--destructive)]">
        {state.errorMessage || texts.errorDescription}
      </p>
      <div className="mt-2 flex gap-2">
        <Button variant="primary" onClick={handleRetry}>
          {texts.retryButton}
        </Button>
        <Button variant="outline" onClick={handleClose}>
          {texts.closeButton}
        </Button>
      </div>
    </motion.div>
  )

  /**
   * Cancelled 状态 - 用户取消登录
   */
  const CancelledState = () => (
    <motion.div
      key="cancelled"
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.2 }}
      className="flex flex-col items-center gap-4"
    >
      <motion.div
        className="mb-2"
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ delay: 0.1, type: 'spring' }}
      >
        <ExclamationTriangleIcon className="size-16 text-amber-600 dark:text-amber-400" />
      </motion.div>
      <p className="text-base font-semibold text-[var(--muted-foreground)]">
        {texts.cancelledDescription}
      </p>
      <div className="mt-2 flex gap-2">
        <Button variant="primary" onClick={handleRetry}>
          {texts.retryButton}
        </Button>
        <Button variant="outline" onClick={handleClose}>
          {texts.closeButton}
        </Button>
      </div>
    </motion.div>
  )

  /**
   * Expired 状态 - 票据过期
   */
  const ExpiredState = () => (
    <motion.div
      key="expired"
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.2 }}
      className="flex flex-col items-center gap-4"
    >
      <motion.div
        className="mb-2"
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ delay: 0.1, type: 'spring' }}
      >
        <ClockIcon className="size-16 text-orange-600 dark:text-orange-400" />
      </motion.div>
      <p className="text-base font-semibold text-[var(--muted-foreground)]">
        {texts.expiredDescription}
      </p>
      <div className="mt-2 flex gap-2">
        <Button variant="primary" onClick={handleRetry}>
          {texts.retryButton}
        </Button>
        <Button variant="outline" onClick={handleClose}>
          {texts.closeButton}
        </Button>
      </div>
    </motion.div>
  )

  return (
    <DialogPrimitive.Root open={service.isDialogOpen} onOpenChange={(open: boolean) => !open && preventClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
        />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-[50%] top-[50%] z-50 w-[calc(100%-2rem)] max-w-md translate-x-[-50%] translate-y-[-50%] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-6 text-[var(--foreground)] shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]"
        >
          <DialogPrimitive.Title className="sr-only">
            {title}
          </DialogPrimitive.Title>
          <div className="flex flex-col items-center justify-center py-8">
            <AnimatePresence mode="wait">
              {state.dialogStatus === 'opening' && <OpeningState />}
              {state.dialogStatus === 'waiting' && <WaitingState />}
              {state.dialogStatus === 'success' && <SuccessState />}
              {state.dialogStatus === 'error' && <ErrorState />}
              {state.dialogStatus === 'cancelled' && <CancelledState />}
              {state.dialogStatus === 'expired' && <ExpiredState />}
            </AnimatePresence>
          </div>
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

  // 挂载级 service：实例随 Provider 存在，卸载时 dispose；不注册进任何容器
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
