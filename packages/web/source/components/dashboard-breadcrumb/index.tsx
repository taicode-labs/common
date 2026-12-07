import { Fragment, forwardRef } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { ChevronDownIcon, ChevronRightIcon, InfoIcon } from 'lucide-react'

import { useTranslate } from '../../core/use-translate.js'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { useBreadcrumbContext } from '../../features/breadcrumb/index.js'
import type { BreadcrumbItem } from '../../features/breadcrumb/index.js'

/** 默认链接组件收到的属性；自定义 `linkComponent` 需要转发 ref 与其余属性 */
export interface DashboardBreadcrumbLinkProps {
  /** 目标路径（不含 locale 前缀），由调用方的链接组件自行加前缀 */
  to: string
  children: ReactNode
  className?: string
  /**
   * 该条的查询参数，例如从详情页返回列表时保留筛选条件。
   *
   * 不是所有链接组件都认这个属性：用不到时请在解构里丢掉，别整体透传给 `<a>`。
   */
  search?: Record<string, unknown>
}

export interface DashboardBreadcrumbLabels {
  /** 整条面包屑的 `aria-label`；不传时用组件自带文案 */
  ariaLabel?: string
}

export interface DashboardBreadcrumbProps {
  /** 规范化后的当前路径（不含 locale 前缀），例如 '/manage/users/detail' */
  path: string
  /** 首页项，例如 `{ label: '首页', to: '/' }` */
  home: BreadcrumbItem
  /**
   * 把路径段翻译成标题；返回 `undefined` 时用原始段名。
   *
   * `index` 是该段在路径里的下标（从 0 开始，不含首页）。
   */
  resolveSection?: (section: string, index: number) => string | undefined
  /** 页面内通过 `<Breadcrumb items={...} />` 设置的项优先于自动推导 */
  labels?: DashboardBreadcrumbLabels
  /** 接管链接渲染（各仓的 locale 前缀链接）；默认渲染 `<a href>` */
  linkComponent?: ComponentType<DashboardBreadcrumbLinkProps>
  className?: string
}

const messages = {
  'zh-CN': { label: '面包屑', page_info: '查看当前页面说明' },
  'en-US': { label: 'Breadcrumb', page_info: 'View page info' },
}

function hrefWithSearch(to: string, search: Record<string, unknown> | undefined): string {
  if (search === undefined) return to

  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    // 空值等于「没带这个条件」，拼进 URL 只会让返回列表时多出无意义的参数
    if (value === undefined || value === null || value === '') continue
    params.append(key, String(value))
  }

  const query = params.toString()
  if (query === '') return to
  return `${to}${to.includes('?') ? '&' : '?'}${query}`
}

/**
 * 默认链接：普通 `<a href>`，不把任何路由库带进 common。
 *
 * `forwardRef` 与属性透传是必需的：定位与焦点逻辑可能把 ref 交给它，
 * 调用方自己传 `linkComponent` 时同样要转发 ref。
 */
const DefaultBreadcrumbLink = forwardRef<HTMLAnchorElement, DashboardBreadcrumbLinkProps>(
  function DefaultBreadcrumbLink(props, ref) {
    const { to, children, className, search } = props
    return (
      <a ref={ref} href={hrefWithSearch(to, search)} className={className}>
        {children}
      </a>
    )
  },
)

/**
 * 由路径推导面包屑：首页 + 每一段。
 *
 * 推导结果里的最后一项就是当前页，渲染层会把它变成不可点击的 `aria-current="page"`。
 */
function deriveItems(path: string, home: BreadcrumbItem, resolveSection: DashboardBreadcrumbProps['resolveSection']): BreadcrumbItem[] {
  const segments = path.split('/').filter(segment => segment !== '')
  if (segments.length === 0) return [home]

  const items: BreadcrumbItem[] = [home]
  for (const [index, segment] of segments.entries()) {
    items.push({
      label: resolveSection?.(segment, index) ?? segment,
      to: `/${segments.slice(0, index + 1).join('/')}`,
    })
  }

  return items
}

/**
 * 顶栏面包屑。
 *
 * 两种数据来源，优先级从高到低：
 * 1. 页面里用 `<Breadcrumb items={...} />` 声明的项（可带 `menu`、`search`、详情页说明）；
 * 2. 没声明时按 `path` 自动推导（首页 + 每段，段名交给 `resolveSection` 翻译）。
 *
 * 只渲染，不读路由也不读 i18n 词条表：路径、首页项、段名翻译都由调用方注入。
 * 必须渲染在 `BreadcrumbProvider` 内（`useBreadcrumbContext` 在外层会直接报错）。
 */
export function DashboardBreadcrumb(props: DashboardBreadcrumbProps) {
  const { path, home, resolveSection, labels, linkComponent = DefaultBreadcrumbLink, className } = props
  const t = useTranslate(messages)
  const { items: contextItems, description } = useBreadcrumbContext()

  const items = contextItems.length > 0 ? contextItems : deriveItems(path, home, resolveSection)
  const hasPageInfo = description !== undefined && description !== null
  const Link = linkComponent

  return (
    <nav
      aria-label={labels?.ariaLabel ?? t('label')}
      className={mergeClassNames('flex min-w-0 items-center overflow-hidden', className)}
    >
      <ol className="flex min-w-0 items-center gap-1 text-sm">
        {items.map((item, index) => {
          const isLast = index === items.length - 1
          return (
            <Fragment key={`${item.label}-${String(index)}`}>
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
                    {...(item.search === undefined ? {} : { search: item.search })}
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
