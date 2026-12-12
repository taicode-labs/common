import { Loader2Icon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Button } from '../../ui/button.js'

const messages = {
  'zh-CN': {
    loaded: '已加载 {count} 条',
    load_more: '加载更多',
    loading: '加载中…',
    all_loaded: '已全部加载',
  },
  'en-US': {
    loaded: 'Loaded {count}',
    load_more: 'Load more',
    loading: 'Loading…',
    all_loaded: 'All loaded',
  },
}

export interface LoadMoreLabels {
  loaded?: (count: number) => string
  loadMore?: string
  loading?: string
  allLoaded?: string
}

export interface LoadMoreProps {
  /** 已经累计加载的条数，不是总数 */
  readonly loaded: number
  /** 服务端返回的 `nextCursor !== null` */
  readonly hasMore: boolean
  readonly loading?: boolean
  readonly onLoadMore: () => void
  /** 文案覆盖；不传时使用组件自带语言包 */
  readonly labels?: LoadMoreLabels
}

/**
 * 游标列表的页脚。
 *
 * 只表达“已加载多少”和“还能不能继续”，不提供页码或总数；
 * 数据与请求由业务维护，组件只负责一致的状态呈现。
 */
export function LoadMore(props: LoadMoreProps) {
  const { loaded, hasMore, loading = false, onLoadMore, labels } = props
  const t = useTranslate(messages)

  const loadedText = labels?.loaded?.(loaded) ?? t('loaded', { count: loaded })
  const loadMoreText = labels?.loadMore ?? t('load_more')
  const loadingText = labels?.loading ?? t('loading')
  const allLoadedText = labels?.allLoaded ?? t('all_loaded')

  return (
    <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-t border-(--cf-line-overlay) px-4">
      <div className="truncate text-ui-sm text-muted-foreground" aria-live="polite">{loadedText}</div>
      {hasMore
        ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={loading}
            onClick={onLoadMore}
          >
            {loading && <Loader2Icon className="size-3.5 animate-spin" aria-hidden />}
            {loading ? loadingText : loadMoreText}
          </Button>
        )
        : <span className="shrink-0 text-ui-sm text-muted-foreground">{allLoadedText}</span>}
    </div>
  )
}
