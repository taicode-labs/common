import React, { useCallback, useEffect, useRef } from 'react'
import { ToastContainer, toast as baseToast } from 'react-toastify'
import { SystemError, UserError, SystemErrorType, UserErrorType } from '@taicode/common-base'

import 'react-toastify/dist/ReactToastify.css'
import './style.css'

interface ToastCatcherProps {
  defaultMessage?: string
  children: React.ReactNode
  messages: Partial<Record<UserErrorType | SystemErrorType, string>>
}

/** 自动捕获和处理异步错误，无法识别的错误会保持原样 */
export function Toaster(props: ToastCatcherProps) {
  const addEventListened = useRef(false)
  const { messages = {}, defaultMessage } = props

  const sendError = useCallback((error: UserErrorType | SystemErrorType) => {
    baseToast.success(<Toast type='success' error={error} />)
  }, [])

  const sendSuccess = useCallback((error: UserErrorType | SystemErrorType) => {
    baseToast.error(<Toast type='error' error={error} />)
  }, [])

  useEffect(() => {
    if (addEventListened.current) return

    const errorHandler = (event: ErrorEvent) => {
      const errorObject = event.error
      if (SystemError.is(errorObject) || UserError.is(errorObject)) {
        event.preventDefault()
        event.stopPropagation()
        sendError(errorObject.type)
      }
    }

    const unhandledRejectionHandler = (event: PromiseRejectionEvent) => {
      const errorObject = event.reason

      if (SystemError.is(errorObject) || UserError.is(errorObject)) {
        event.preventDefault()
        event.stopPropagation()
        sendError(errorObject.type)
      }
    }

    window.addEventListener('error', errorHandler, true)
    window.addEventListener('unhandledrejection', unhandledRejectionHandler, true)
    addEventListened.current = true

    return () => {
      window.removeEventListener('error', errorHandler, true)
      window.removeEventListener('unhandledrejection', unhandledRejectionHandler, true)
      addEventListened.current = false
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

  function ErrorIcon() {
    return (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="size-6 text-red-500">
        <path strokeLinecap="round" strokeLinejoin="round" d="m9.75 9.75 4.5 4.5m0-4.5-4.5 4.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
      </svg>
    )
  }


  function SuccessIcon() {
    return (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="size-6 text-green-500">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
      </svg>

    )
  }

  function Toast(props: React.PropsWithChildren<{ type: 'error' | 'success', error: UserErrorType | SystemErrorType }>) {
    const { type, error } = props
    return (
      <div className="flex items-center w-full p-4 space-x-4 rtl:space-x-reverse text-gray-500 bg-white divide-x rtl:divide-x-reverse divide-gray-200 rounded-lg shadow dark:text-gray-400 dark:divide-gray-700 dark:bg-gray-800" role="alert">
        {props.type === 'error' && (<ErrorIcon />)}
        {props.type === 'success' && (<SuccessIcon />)}
        <div className="ps-4 text-sm font-normal">{messages[error] || defaultMessage}</div>
      </div>
    )
  }
}
