import { Fragment } from 'react'
import { ChevronDownIcon, ChevronRightIcon, InfoIcon } from 'lucide-react'

import { Link } from '../../core/design/router/runtime/navigation.js'
import { useOptionalI18n } from '../../core/builtin/i18n/index.js'
import { useRouteMatch } from '../../core/design/router/runtime/context.js'
import type { WebRouteMatchView } from '../../core/design/router/define.js'
import type { WebRouteTrailEntry } from '../../core/design/router/route.js'
import type { WebSearchInput } from '../../core/design/router/search.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { useBreadcrumbContext } from '../../features/breadcrumb/index.js'
import type { BreadcrumbItem } from '../../features/breadcrumb/index.js'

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

interface ResolvedRouteBreadcrumb {
  readonly label: string
  readonly search?: WebSearchInput
}

function asSearchInput(value: unknown): WebSearchInput | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as WebSearchInput
}

function resolveRouteBreadcrumb(entry: WebRouteTrailEntry, match: WebRouteMatchView): ResolvedRouteBreadcrumb | false | undefined {
  const source = entry.breadcrumb ?? entry.title
  if (source === undefined || source === false) return source
  if (typeof source === 'function') {
    const result = source({
      params: match.params,
      search: match.search,
      path: match.path,
    })
    if (result === false) return false
    if (typeof result === 'string') return { label: result }
    if (result.label === '') return undefined
    return result
  }
  return { label: source }
}

/**
 * 由路由 `trail` 推导面包屑。
 *
 * 同一路径上的分组与 index 页面会重复声明标题，这里保留最后一项，让当前页仍能获得
 * `aria-current="page"`。locale 根节点通常没有 title，会自然跳过。只有自身声明了
 * search schema 的祖先才继承当前 query，避免分组或入口页拿到子页面的筛选参数；
 * 路由回调也可以返回显式 search。
 */
function deriveItems(match: WebRouteMatchView | undefined, translateTitle: (title: string) => string): BreadcrumbItem[] {
  if (match === undefined) return []
  const inheritedSearch = asSearchInput(match.rawSearch)

  const resolved = match.trail.flatMap<BreadcrumbItem>((entry) => {
    const result = resolveRouteBreadcrumb(entry, match)
    if (result === undefined || result === false) return []
    const canInheritSearch = 'search' in entry.route && entry.route.search !== undefined
    return [{
      label: translateTitle(result.label),
      to: entry.path,
      search: result.search ?? (canInheritSearch ? inheritedSearch : undefined),
    }]
  })

  const deduped: BreadcrumbItem[] = []
  for (const item of resolved) {
    const previous = deduped[deduped.length - 1]
    if (previous !== undefined && previous.to === item.to) {
      deduped[deduped.length - 1] = item
    } else {
      deduped.push(item)
    }
  }
  return deduped
}

/**
 * 顶栏面包屑。
 *
 * 默认数据完全来自当前路由链：路径、locale、动态参数、标题和隐藏规则都由
 * `defineRoute` 的声明决定。业务页面只在本页需要实体名称、环境菜单或说明时，才用
 * `<BreadcrumbOverride>` 覆盖。
 */
export function RouteBreadcrumb(props: RouteBreadcrumbProps) {
  const { labels, translateTitle, className } = props
  const t = useTranslate(messages)
  const i18n = useOptionalI18n()
  const match = useRouteMatch()
  const { items: overrideItems, description } = useBreadcrumbContext()

  const translate = translateTitle ?? ((title: string) => i18n?.t(title, title) ?? title)
  const routeItems = deriveItems(match, translate)
  const items = overrideItems.length > 0 ? overrideItems : routeItems
  const hasPageInfo = description !== undefined && description !== null

  return (
    <nav
      aria-label={labels?.ariaLabel ?? t('label')}
      className={mergeClassNames('flex min-w-0 items-center overflow-hidden', className)}
    >
      <ol className="flex min-w-0 items-center gap-1 text-sm">
        {items.map((item, index) => {
          const isLast = index === items.length - 1
          return (
            <Fragment key={`${item.to ?? item.label}-${String(index)}`}>
              {index > 0 && <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <li
                className={mergeClassNames(
                  'flex min-w-0 items-center',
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
                        <span className="truncate">{item.label}</span>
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
                ) : item.menu !== undefined ? (
                  // 环境 / 版本切换：标签 + 下拉箭头，点开是调用方给的菜单内容
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label={item.menuLabel ?? item.label}
                        aria-current={isLast ? 'page' : undefined}
                        className="-mx-1 flex h-7 min-w-0 items-center gap-1 rounded-(--radius-ui-sm) px-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="truncate">{item.label}</span>
                        <ChevronDownIcon className="size-3.5 shrink-0" aria-hidden="true" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-auto p-2">
                      {item.menu}
                    </PopoverContent>
                  </Popover>
                ) : item.to !== undefined && !isLast ? (
                  <Link
                    to={item.to}
                    params={match?.params}
                    search={item.search}
                    className="truncate rounded-sm transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span className="truncate" aria-current={isLast ? 'page' : undefined}>
                    {item.label}
                  </span>
                )}
              </li>
            </Fragment>
          )
        })}
      </ol>
    </nav>
  )
}
