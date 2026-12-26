import { Fragment } from 'react'
import { InfoIcon } from 'lucide-react'

import { Link } from '../../core/design/router/runtime/navigation.js'
import { useOptionalI18n } from '../../core/builtin/i18n/index.js'
import { useRouteMatch } from '../../core/design/router/runtime/context.js'
import type { WebRouteMatchView } from '../../core/design/router/define.js'
import type { WebRouteMatchTrailEntry, WebRouteTitleContext } from '../../core/design/router/route.js'
import type { WebSearchInput } from '../../core/design/router/search.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '../../ui/breadcrumb.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface RouteBreadcrumbLabels {
  /** 整条面包屑的 `aria-label`；不传时用组件自带文案 */
  ariaLabel?: string
}

export interface RouteBreadcrumbProps {
  labels?: RouteBreadcrumbLabels
  /**
   * 把路由 title 翻译成展示文案。
   *
   * 不传时先尝试内核 i18n，再把 title 本身作为兜底。
   */
  translateTitle?: (title: string) => string
  className?: string
}

const messages = {
  'zh-CN': { label: '面包屑', page_info: '查看当前页面说明' },
  'en-US': { label: 'Breadcrumb', page_info: 'View page info' },
}

interface BreadcrumbItem {
  readonly label: string
  readonly to: string
  readonly search?: WebSearchInput
  readonly dynamic: boolean
}

const dynamicValueClassName = 'rounded-(--radius-ui-sm) bg-(--cf-surface-fill) px-1.5 py-0.5 font-mono text-foreground'

function resolveRouteTitle(entry: WebRouteMatchTrailEntry, match: WebRouteMatchView, translateTitle: (title: string) => string): string | undefined {
  const source = entry.title
  if (source === undefined) return undefined
  if (typeof source === 'function') {
    const resolveTitle = source as (context: WebRouteTitleContext) => string
    const title = resolveTitle({
      params: match.params,
      search: entry.search,
      data: entry.data,
      path: match.path,
      meta: entry.meta,
    })
    return title === '' ? undefined : translateTitle(title)
  }
  return translateTitle(source)
}

/**
 * 由路由 `trail` 推导面包屑。
 *
 * 严格按声明的路由 tree 逐级展开：每个声明了 `title` 的节点都会出现，同一路径上的
 * 分组、布局与 index 页面不会被合并或跳过。没有 `title` 的节点（例如 locale 根）自然
 * 不生成层级。链接的 query 取该节点自己的 search 解析结果，避免把子页面参数带到祖先。
 */
function deriveItems(match: WebRouteMatchView | undefined, translateTitle: (title: string) => string): BreadcrumbItem[] {
  if (match === undefined) return []

  return match.trail.flatMap<BreadcrumbItem>((entry) => {
    const label = resolveRouteTitle(entry, match, translateTitle)
    if (label === undefined) return []
    const canInheritSearch = 'search' in entry.route && entry.route.search !== undefined
    return [{
      label,
      to: entry.path,
      search: canInheritSearch ? (entry.search as WebSearchInput) : undefined,
      dynamic: typeof entry.title === 'function',
    }]
  })
}

/**
 * 顶栏面包屑。
 *
 * 数据完全来自当前路由树：每一级是否出现只看该节点是否声明了 `title`，动态实体名
 * 由节点的 `title` 函数读取自己的 loader 数据生成。
 */
export function RouteBreadcrumb(props: RouteBreadcrumbProps) {
  const { labels, translateTitle, className } = props
  const t = useTranslate(messages)
  const i18n = useOptionalI18n()
  const match = useRouteMatch()

  const translate = translateTitle ?? ((title: string) => i18n?.t(title, title) ?? title)
  const items = deriveItems(match, translate)
  const description = match?.head?.description
  const hasPageInfo = description !== undefined

  return (
    <Breadcrumb
      aria-label={labels?.ariaLabel ?? t('label')}
      className={mergeClassNames('flex min-w-0 items-center overflow-hidden', className)}
    >
      <BreadcrumbList className="min-w-0 flex-nowrap gap-1">
        {items.map((item, index) => {
          const isLast = index === items.length - 1
          return (
            <Fragment key={`${item.to ?? item.label}-${String(index)}`}>
              {index > 0 && <BreadcrumbSeparator />}
              <BreadcrumbItem
                data-route-breadcrumb-dynamic={item.dynamic ? 'true' : undefined}
                className={mergeClassNames(
                  'min-w-0',
                  isLast ? 'font-medium text-foreground' : 'text-muted-foreground',
                )}
              >
                {isLast && hasPageInfo ? (
                  // 详情页说明：最后一项变成 info 触发器，点开是页面说明
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label={t('page_info')}
                        aria-current="page"
                        className="-mx-1 flex h-7 min-w-0 items-center gap-1.5 rounded-(--radius-ui-sm) px-1 text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className={mergeClassNames('truncate', item.dynamic && dynamicValueClassName)}>
                          {item.label}
                        </span>
                        <InfoIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" sideOffset={8} className="w-80 p-0">
                      <div className="flex items-start gap-3 p-4">
                        <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-(--radius-ui-sm) bg-muted text-muted-foreground">
                          <InfoIcon className="size-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-ui-sm font-semibold text-foreground">{item.label}</p>
                          <div className="mt-1 text-ui-sm leading-5 text-muted-foreground">
                            {description}
                          </div>
                        </div>
                      </div>
                    </PopoverContent>
                  </Popover>
                ) : !isLast && !item.dynamic ? (
                  <BreadcrumbLink
                    asChild
                    className={mergeClassNames(
                      'truncate rounded-sm transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      item.dynamic && dynamicValueClassName,
                    )}
                  >
                    <Link
                      to={item.to}
                      params={match?.params}
                      search={item.search as unknown as Record<string, string | string[]> | undefined}
                    >
                      {item.label}
                    </Link>
                  </BreadcrumbLink>
                ) : isLast ? (
                  <BreadcrumbPage
                    className={mergeClassNames('truncate', item.dynamic && dynamicValueClassName)}
                  >
                    {item.label}
                  </BreadcrumbPage>
                ) : (
                  <span
                    className={mergeClassNames('truncate', item.dynamic && dynamicValueClassName)}
                  >
                    {item.label}
                  </span>
                )}
              </BreadcrumbItem>
            </Fragment>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
