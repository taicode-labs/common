import React, { forwardRef, useState } from 'react'
import { Button } from '../catalyst/button'
import type * as Headless from '@headlessui/react'

// Button 颜色类型
type ButtonColor = 
  | 'dark/zinc' | 'light' | 'dark/white' | 'dark' | 'white' | 'zinc'
  | 'indigo' | 'cyan' | 'red' | 'orange' | 'amber' | 'yellow'
  | 'lime' | 'green' | 'emerald' | 'teal' | 'sky' | 'blue'
  | 'violet' | 'purple' | 'fuchsia' | 'pink' | 'rose'

/**
 * LoadingButton 组件属性类型
 * 继承 Button 的所有属性，但会自动处理 onClick 的异步状态
 */
type LoadingButtonProps = (
  | { color?: ButtonColor; outline?: never; plain?: never }
  | { color?: never; outline: true; plain?: never }
  | { color?: never; outline?: never; plain: true }
) & {
  className?: string
  children: React.ReactNode
  /** 自定义加载中显示的内容，默认为 "加载中..." */
  loadingText?: React.ReactNode
  /** 加载中时是否禁用按钮，默认为 true */
  disableOnLoading?: boolean
  /** 是否禁用按钮 */
  disabled?: boolean
} & (
  | (Omit<Headless.ButtonProps, 'as' | 'className' | 'onClick' | 'disabled'> & {
      onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void | Promise<void>
      href?: never
    })
  | (Omit<React.ComponentPropsWithoutRef<'a'>, 'className' | 'onClick'> & {
      onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void | Promise<void>
      href: string
    })
)

/**
 * LoadingButton 组件
 * 
 * 自动处理 onClick 异步操作的加载状态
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
  { children, onClick, loadingText = '加载中...', disableOnLoading = true, disabled, ...props },
  ref
) {
  const [isLoading, setIsLoading] = useState(false)

  const handleClick = async (event: React.MouseEvent<HTMLButtonElement> | React.MouseEvent<HTMLAnchorElement>) => {
    if (!onClick || isLoading) return

    const result = onClick(event as any)

    // 检查是否是 Promise
    if (result instanceof Promise) {
      setIsLoading(true)
      try {
        await result
      } catch (error) {
        // 错误由调用方处理
        throw error
      } finally {
        setIsLoading(false)
      }
    }
  }

  return (
    <Button
      {...props}
      ref={ref}
      onClick={handleClick as any}
      disabled={disabled || (disableOnLoading && isLoading)}
    >
      {isLoading ? loadingText : children}
    </Button>
  )
})

// 导出类型
export type { LoadingButtonProps }
