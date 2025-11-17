import React, { forwardRef, useState } from 'react'
import { Button, type ButtonProps } from '../catalyst/button'
import { catchIt } from '@taicode/common-base'

/**
 * LoadingButton 组件属性类型
 * 继承 Button 的所有属性，自动处理 onClick 的异步状态
 */
export type LoadingButtonProps = ButtonProps

function isPromiseLike<T>(value: any): value is PromiseLike<T> {
  return value != null && typeof value.then === 'function'
}

/**
 * LoadingButton 组件
 * 
 * 自动处理 onClick 异步操作的加载状态，在按钮末尾显示 loading 图标
 * 
 * @example
 * ```tsx
 * <LoadingButton
 *   color="blue"
 *   onClick={async () => {
 *     await saveData()
 *   }}
 * >
 *   保存
 * </LoadingButton>
 * ```
 */
export const LoadingButton = forwardRef<HTMLElement, LoadingButtonProps>(function LoadingButton(
  { children, onClick, ...props },
  ref
) {
  const [isLoading, setIsLoading] = useState(false)

  const handleClick = async (event: React.MouseEvent<HTMLButtonElement> | React.MouseEvent<HTMLAnchorElement>) => {
    if (!onClick || isLoading) return

    const result = onClick(event as any) as any

    // 检查是否是 Promise
    if (isPromiseLike(result)) {
      setIsLoading(true)
      const catchResult = await catchIt(result)
      setIsLoading(false)
      // 错误由调用方处理
      if (catchResult.isError()) {
        throw catchResult.error
      }
    }
  }

  return (
    <Button
      {...props}
      ref={ref}
      onClick={handleClick as any}
      disabled={isLoading}
    >
      {children}
      {isLoading && (
        <svg data-slot="icon" className="animate-spin" viewBox="0 0 24 24" fill="none">
          <circle 
            className="opacity-25" 
            cx="12" 
            cy="12" 
            r="10" 
            stroke="currentColor" 
            strokeWidth="4"
          />
          <path 
            className="opacity-75" 
            fill="currentColor" 
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
          />
        </svg>
      )}
    </Button>
  )
})
