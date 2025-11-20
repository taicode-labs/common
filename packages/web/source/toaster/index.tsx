import React, { useEffect, useRef } from 'react'
import { ToastContainer, toast as baseToast } from 'react-toastify'
import { SystemError, UserError } from '@taicode/common-base'

import 'react-toastify/dist/ReactToastify.css'

interface ToastCatcherProps {
  defaultMessage?: string
  children: React.ReactNode
  messages: Partial<Record<string, string>>
}

/** 自动捕获和处理异步错误，无法识别的错误会保持原样 */
export function Toaster(props: ToastCatcherProps) {
  const addEventListened = useRef(false)
  const { messages = {}, defaultMessage } = props
  const handledErrors = useRef(new WeakSet<Error>())

  useEffect(() => {
    if (addEventListened.current) return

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
        Toaster.error(messages[errorObject.type] || defaultMessage)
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
        Toaster.error(messages[errorObject.type] || defaultMessage)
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
  }, [])

  return (
    <>
      {props.children}
      <ToastContainer
        newestOnTop
        hideProgressBar
        closeButton={false}
        position="top-center"
      />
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
  baseToast.info(content)
}

Toaster.error = (content: React.ReactNode) => {
  baseToast.error(content)
}

Toaster.success = (content: React.ReactNode) => {
  baseToast.success(content)
}

Toaster.warning = (content: React.ReactNode) => {
  baseToast.warning(content)
}
