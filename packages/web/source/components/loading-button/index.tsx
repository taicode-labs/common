import React, { useState, useCallback, forwardRef, type ComponentPropsWithoutRef, type ElementType } from 'react'

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return value != null && typeof value === 'object' && 'then' in value && typeof value.then === 'function'
}

/**
 * Loading 指示器组件
 */
type LoadingSpinnerParams = { className?: string }

function LoadingSpinner(params: LoadingSpinnerParams) {
  const { className = '' } = params

  return (
    <svg
      className={`animate-spin ${className}`}
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
    >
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
  )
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

    // 默认 button 样式（仅当使用默认 button 时应用）
    const defaultButtonClass = !as
      ? 'inline-flex items-center justify-center gap-2 rounded-(--radius-ui-md) bg-[var(--primary)] px-4 py-2 text-ui-sm font-medium text-[var(--primary-foreground)] shadow-(--shadow-control) transition-opacity duration-(--motion-fast) hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--ring)] focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed'
      : ''

    const finalClassName = `${defaultButtonClass} ${className}`.trim()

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
            {loadingIcon || <LoadingSpinner className="size-4" />}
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
