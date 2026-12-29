import * as React from 'react'
import { Slot } from 'radix-ui'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'

type CardStackSlotProps = React.ComponentProps<'div'> & {
  readonly asChild?: boolean
}

const CardStackRoot = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  function CardStackRoot({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        data-slot="card-stack"
        className={mergeClassNames('card-stack', className)}
        {...props}
      />
    )
  },
)

const CardStackPrevious = React.forwardRef<HTMLDivElement, CardStackSlotProps>(
  function CardStackPrevious({ className, asChild = false, ...props }, ref) {
    const Comp = asChild ? Slot.Root : 'div'
    return (
      <Comp
        ref={ref}
        data-slot="card-stack-previous"
        className={mergeClassNames('card-stack-summary', className)}
        {...props}
      />
    )
  },
)

const CardStackCurrent = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  function CardStackCurrent({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        data-slot="card-stack-current"
        className={mergeClassNames('card-stack-current', className)}
        {...props}
      />
    )
  },
)

const CardStackBody = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  function CardStackBody({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        data-slot="card-stack-body"
        className={mergeClassNames('card-stack-body', className)}
        {...props}
      />
    )
  },
)

const CardStackFooter = React.forwardRef<HTMLElement, React.ComponentProps<'footer'>>(
  function CardStackFooter({ className, ...props }, ref) {
    return (
      <footer
        ref={ref}
        data-slot="card-stack-footer"
        className={mergeClassNames('card-stack-footer', className)}
        {...props}
      />
    )
  },
)

const CardStackNext = React.forwardRef<HTMLDivElement, CardStackSlotProps>(
  function CardStackNext({ className, asChild = false, ...props }, ref) {
    const Comp = asChild ? Slot.Root : 'div'
    return (
      <Comp
        ref={ref}
        data-slot="card-stack-next"
        className={mergeClassNames('card-stack-summary', className)}
        {...props}
      />
    )
  },
)

/**
 * 通用卡片堆叠。
 *
 * 不带步骤、校验或提交语义；上一张、当前张和下一张都由命名子组件组合，
 * 缺少某个槽位时布局自动收敛。`Current` 的 key 变化会触发进入动画，
 * `data-direction` 控制方向，`data-motion="none"` 可关闭动画。
 */
export const CardStack = Object.assign(CardStackRoot, {
  Previous: CardStackPrevious,
  Current: CardStackCurrent,
  Body: CardStackBody,
  Footer: CardStackFooter,
  Next: CardStackNext,
})

export type CardStackRootProps = React.ComponentProps<typeof CardStackRoot>
export type CardStackSlotComponentProps = React.ComponentProps<typeof CardStackPrevious>
export type CardStackCurrentProps = React.ComponentProps<typeof CardStackCurrent>
export type CardStackBodyProps = React.ComponentProps<typeof CardStackBody>
export type CardStackFooterProps = React.ComponentProps<typeof CardStackFooter>
