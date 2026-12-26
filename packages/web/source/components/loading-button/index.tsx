import React, { useState, useCallback, forwardRef, type ComponentPropsWithoutRef, type ElementType } from 'react'

import { buttonVariants } from '../../ui/button.js'
import { Spinner } from '../../ui/spinner.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return value != null && typeof value === 'object' && 'then' in value && typeof value.then === 'function'
}

/**
 * 多态组件的 Props 类型
 */
export type LoadingButtonProps<T extends ElementType = 'button'> = PolymorphicProps<T>

type PolymorphicProps<T extends ElementType> = {
  as?: T
  loading?: boolean
  loadingText?: string
  loadingIcon?: React.ReactNode
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void | Promise<void>
  disabled?: boolean
  children?: React.ReactNode
} & Omit<ComponentPropsWithoutRef<T>, 'as' | 'loading' | 'loadingText' | 'loadingIcon' | 'onClick'>

/**
 * LoadingButton 组件
 * 
 * 支持任意组件作为基础按钮，在异步操作时自动显示 loading 状态
 * 
 * @example
 * ```tsx
 * // 使用默认 button
 * <LoadingButton onClick={async () => await save()}>
 *   保存
 * </LoadingButton>
 * 
 * // 使用自定义组件
 * <LoadingButton as={MyButton} onClick={async () => await save()}>
 *   保存
 * </LoadingButton>
 * 
 * // 自定义 loading 图标
 * <LoadingButton loadingIcon={<MySpinner />} onClick={async () => await save()}>
 *   保存
 * </LoadingButton>
 * 
 * // 手动控制 loading 状态
 * <LoadingButton loading={isLoading}>
 *   保存
 * </LoadingButton>
 * ```
 */
export const LoadingButton = forwardRef<HTMLButtonElement, PolymorphicProps<ElementType>>(
  function LoadingButton(params, ref) {
    const {
      as,
      loading: externalLoading,
      loadingText,
      loadingIcon,
      onClick,
      disabled,
      children,
      className = '',
      ...props
    } = params

    const [internalLoading, setInternalLoading] = useState(false)
    const loading = externalLoading ?? internalLoading

    const handleClick = useCallback(
      (event: React.MouseEvent<HTMLButtonElement>) => {
        if (!onClick || loading || disabled) return

        const result = onClick(event)

        // 如果返回 Promise-like，自动管理 loading 状态
        // 使用 then 而不是 finally，因为 PromiseLike 不保证有 finally 方法
        if (isPromiseLike(result)) {
          setInternalLoading(true)
          result.then(
            () => setInternalLoading(false),
            () => setInternalLoading(false)
          )
        }
      },
      [onClick, loading, disabled]
    )

    // 使用 as prop 或默认 button
    const Component = as || 'button'

    const defaultButtonClass = !as ? buttonVariants() : ''
    const finalClassName = mergeClassNames(defaultButtonClass, className)

    return (
      <Component
        ref={ref}
        onClick={handleClick}
        disabled={disabled || loading}
        className={finalClassName}
        {...props}
      >
        {loading ? (
          <>
            {loadingIcon || <Spinner className="size-4" aria-hidden="true" />}
            {loadingText || children}
          </>
        ) : (
          children
        )}
      </Component>
    )
  }
)

LoadingButton.displayName = 'LoadingButton'
