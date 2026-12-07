import React, { useEffect, useRef } from 'react'
import { toast, Toaster as SonnerToaster } from 'sonner'
import { SystemError, UserError } from '@taicode/common-base'
import { ErrorDetails } from '../error-details/index.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'

const defaultMessages = {
  'zh-CN': { default_error: '操作失败' },
  'en-US': { default_error: 'Operation failed' },
} as const

export interface ToastCatcherProps {
  defaultMessage?: string
  children: React.ReactNode
  messages: Partial<Record<string, string>>
}

/** 自动捕获和处理异步错误，无法识别的错误会保持原样 */
export function Toaster(props: ToastCatcherProps) {
  const t = useTranslate(defaultMessages)
  const addEventListened = useRef(false)
  const { messages = {}, defaultMessage } = props
  const handledErrors = useRef(new WeakSet<Error>())
  const messagesRef = useRef(messages)
  const defaultMessageRef = useRef(defaultMessage)

  useEffect(() => {
    messagesRef.current = messages
    defaultMessageRef.current = defaultMessage
  }, [defaultMessage, messages])

  useEffect(() => {
    if (addEventListened.current) return

    const notifyError = (errorObject: Error) => {
      const currentMessages = messagesRef.current
      const currentDefaultMessage = defaultMessageRef.current
      const title = (SystemError.is(errorObject) || UserError.is(errorObject))
        ? currentMessages[errorObject.type] ?? currentDefaultMessage ?? t('default_error')
        : currentDefaultMessage ?? t('default_error')
      toast.error(
        <ErrorDetails
          error={errorObject}
          title={title}
          description={errorObject.message || title}
          className="rounded-md bg-transparent p-0"
        />,
        { duration: 8000 },
      )
    }

    const errorHandler = (event: ErrorEvent) => {
      const errorObject = event.error
      
      // 检查是否已经处理过这个错误对象
      if (errorObject && handledErrors.current.has(errorObject)) {
        event.preventDefault()
        event.stopPropagation()
        return
      }

      if (SystemError.is(errorObject) || UserError.is(errorObject)) {
        console.error('Caught error:', errorObject)
        // 标记此错误已处理
        handledErrors.current.add(errorObject)
        event.preventDefault()
        event.stopPropagation()
        notifyError(errorObject)
      }
    }

    const unhandledRejectionHandler = (event: PromiseRejectionEvent) => {
      const errorObject = event.reason

      // 检查是否已经处理过这个错误对象
      if (errorObject && handledErrors.current.has(errorObject)) {
        event.preventDefault()
        event.stopPropagation()
        return
      }

      if (SystemError.is(errorObject) || UserError.is(errorObject)) {
        console.error('Caught error:', errorObject)
        // 标记此错误已处理
        handledErrors.current.add(errorObject)
        event.preventDefault()
        event.stopPropagation()
        notifyError(errorObject)
      }
    }

    window.addEventListener('error', errorHandler, true)
    window.addEventListener('unhandledrejection', unhandledRejectionHandler, true)
    addEventListened.current = true

    return () => {
      window.removeEventListener('error', errorHandler, true)
      window.removeEventListener('unhandledrejection', unhandledRejectionHandler, true)
      addEventListened.current = false
      handledErrors.current = new WeakSet<Error>()
    }
  }, [t])

  return (
    <>
      {props.children}
      <SonnerToaster position="top-center" closeButton />
    </>
  )
}

type Toaster = {
  info: (content: React.ReactNode) => void
  error: (content: React.ReactNode) => void
  success: (content: React.ReactNode) => void
  warning: (content: React.ReactNode) => void
} & typeof Toaster

Toaster.info = (content: React.ReactNode) => {
  toast.info(content)
}

Toaster.error = (content: React.ReactNode) => {
  toast.error(content)
}

Toaster.success = (content: React.ReactNode) => {
  toast.success(content)
}

Toaster.warning = (content: React.ReactNode) => {
  toast.warning(content)
}
