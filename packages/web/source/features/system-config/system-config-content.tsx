import type { ReactNode } from 'react'
import { RefreshCwIcon } from 'lucide-react'

import { ErrorDetails } from '../../components/error-details/index.js'
import { EmptyPlaceholder } from '../../components/empty-placeholder.js'
import { EmptyView } from '../../components/empty-view.js'
import { SkeletonCards } from '../../components/loading-skeleton/index.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Button } from '../../ui/button.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { systemConfigMessages } from './messages.js'
import type { ConfigTexts } from './types.js'

export interface SystemConfigContentProps {
  readonly loading: boolean
  readonly error?: unknown | null
  readonly empty: boolean
  readonly onRefresh?: () => void
  readonly skeletonCount?: number
  readonly columns?: 1 | 2 | 3
  readonly texts?: Partial<ConfigTexts>
  readonly children: ReactNode
  readonly className?: string
}

const gridClasses: Record<NonNullable<SystemConfigContentProps['columns']>, string> = {
  1: 'grid gap-4',
  2: 'grid gap-4 md:grid-cols-2',
  3: 'grid gap-4 md:grid-cols-2 lg:grid-cols-3',
}

/**
 * 系统配置页的统一状态区。
 *
 * 首载显示骨架；刷新失败但已有数据时保留内容并在上方提示；空目录显示空状态。
 */
export function SystemConfigContent(props: SystemConfigContentProps) {
  const {
    loading,
    error,
    empty,
    onRefresh,
    skeletonCount = 6,
    columns = 3,
    texts,
    children,
    className,
  } = props
  const t = useTranslate(systemConfigMessages)
  const refreshLabel = texts?.refresh ?? t('refresh')

  if (loading && empty) {
    return <SkeletonCards count={skeletonCount} className={className} />
  }

  if (error && empty) {
    return (
      <ErrorDetails
        error={error}
        title={texts?.refreshFailed ?? t('refreshFailed')}
        description={texts?.refreshFailedDescription ?? t('refreshFailedDescription')}
        className={className}
        action={onRefresh === undefined ? undefined : (
          <Button type="button" variant="ghost" size="xs" onClick={onRefresh}>
            {refreshLabel}
          </Button>
        )}
      />
    )
  }

  if (empty) {
    return (
      <EmptyPlaceholder variant="page" className={className}>
        <EmptyView
          title={texts?.emptyTitle ?? t('emptyTitle')}
          description={texts?.emptyDescription ?? t('emptyDescription')}
          action={onRefresh === undefined ? undefined : {
            label: refreshLabel,
            onClick: onRefresh,
            variant: 'outline',
            icon: <RefreshCwIcon />,
          }}
        />
      </EmptyPlaceholder>
    )
  }

  return (
    <div className={mergeClassNames('space-y-4', className)}>
      {error ? (
        <ErrorDetails
          error={error}
          title={texts?.refreshFailed ?? t('refreshFailed')}
          description={texts?.refreshFailedDescription ?? t('refreshFailedDescription')}
          action={onRefresh === undefined ? undefined : (
            <Button type="button" variant="ghost" size="xs" onClick={onRefresh}>
              {refreshLabel}
            </Button>
          )}
        />
      ) : null}
      <div className={gridClasses[columns]}>{children}</div>
    </div>
  )
}
