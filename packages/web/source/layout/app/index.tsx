import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface AppLayoutProps {
  header?: ReactNode
  footer?: ReactNode
  children: ReactNode
  mobileNavigation?: ReactNode
  contentClassName?: string
}

export function AppLayout(props: AppLayoutProps) {
  const { header, footer, mobileNavigation, children, contentClassName } = props

  return (
    <div className="flex min-h-dvh min-w-0 flex-col bg-background">
      {header}
      <main className={mergeClassNames('min-w-0 flex-1', contentClassName)}>{children}</main>
      {footer && <div className="border-t border-border bg-transparent">{footer}</div>}
      {mobileNavigation}
    </div>
  )
}

export interface AppNavigationProps {
  variant?: 'standard' | 'floating'
  brand?: ReactNode
  navigation?: ReactNode
  actions?: ReactNode
  mobileBrand?: ReactNode
  mobileActions?: ReactNode
}

export function AppNavigation(props: AppNavigationProps) {
  const {
    variant = 'standard',
    brand,
    navigation,
    actions,
    mobileBrand = brand,
    mobileActions = actions,
  } = props
  const [isScrolled, setIsScrolled] = useState(false)

  useEffect(() => {
    if (variant !== 'floating') return

    const handleScroll = () => setIsScrolled(window.scrollY > 20)
    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [variant])

  return (
    <header className={mergeClassNames(
      'sticky top-0 z-50 transition-all duration-200',
      variant === 'standard' ? 'border-b border-border bg-background' : 'py-3 md:py-4'
    )}>
      <div className={mergeClassNames(
        'w-full px-4 sm:px-6 lg:px-8',
          variant === 'standard' && 'mx-auto max-w-(--layout-content-max)'
      )}>
        <nav
          aria-label="Global"
          className={mergeClassNames(
            'hidden items-center justify-between gap-5 transition-all duration-200 lg:flex',
            variant === 'standard'
              ? 'h-(--layout-header-height)'
              : mergeClassNames(
                  'rounded-full border px-6 py-3 shadow-sm backdrop-blur',
                  isScrolled
                    ? 'border-border/10 bg-background/60 shadow-xl backdrop-blur-2xl'
                    : 'border-border/70 bg-background/80'
                )
          )}
        >
          <div className="flex h-8 items-center gap-1 lg:flex-1">{brand}</div>
          {navigation}
          <div className="hidden lg:flex lg:flex-1 lg:items-center lg:justify-end lg:gap-3">{actions}</div>
        </nav>

        <div className={mergeClassNames(
          'flex items-center justify-between gap-4 lg:hidden',
          variant === 'standard'
            ? 'h-(--layout-header-height)'
            : 'rounded-full border border-border bg-background/80 px-4 py-3 shadow-sm backdrop-blur'
        )}>
          {mobileBrand}
          <div className="ml-auto flex items-center gap-1">{mobileActions}</div>
        </div>
      </div>
    </header>
  )
}

export interface AppMobileNavigationProps {
  label: string
  children: ReactNode
  className?: string
}

export function AppMobileNavigation(props: AppMobileNavigationProps) {
  const { label, children, className } = props

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border/70 bg-background/90 backdrop-blur-xl lg:hidden"
      aria-label={label}
    >
      <div className={mergeClassNames('mx-auto grid max-w-lg grid-cols-4 px-2 pb-[max(0.375rem,env(safe-area-inset-bottom))] pt-1.5', className)}>
        {children}
      </div>
    </nav>
  )
}

export interface AppContentProps {
  title?: ReactNode
  description?: ReactNode
  back?: ReactNode
  toolbar?: ReactNode
  children: ReactNode
  className?: string
}

export function AppContent(props: AppContentProps) {
  const { title, description, back, toolbar, children, className } = props

  return (
    <div className={mergeClassNames(
      'mx-auto w-full max-w-(--layout-content-max) min-w-0 px-(--layout-page-gutter) py-8 sm:px-(--layout-page-gutter-md) md:py-10',
      className,
    )}>
      {(back || title || description || toolbar) && (
        <div className="mb-6 space-y-3">
          {back}
          <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {title && <h1 className="text-ui-xl font-semibold tracking-[-0.025em] md:text-3xl">{title}</h1>}
              {description && <p className="mt-1 max-w-(--layout-copy-max) text-ui-md text-muted-foreground">{description}</p>}
            </div>
            {toolbar && <div className="flex min-h-9 shrink-0 items-center gap-2">{toolbar}</div>}
          </div>
        </div>
      )}
      {children}
    </div>
  )
}
