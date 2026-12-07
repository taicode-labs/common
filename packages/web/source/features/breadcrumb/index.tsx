import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'

import type { WebSearchInput } from '../../core/design/router/search.js'

/**
 * 一条面包屑。
 *
 * 语义与五个 console 应用里各自的实现保持一致：
 * - `to` / `search` 交给渲染层（`components/dashboard-breadcrumb`）与内核 `Link` 构造链接；
 * - `menu` 让该项变成「标签 + 下拉箭头」的触发器，用于切换环境、版本、视图；
 * - `menuLabel` 是菜单触发器的无障碍名称。
 *
 * 本模块只声明数据，不做任何渲染，也不依赖路由与 i18n 实例。
 */
export interface BreadcrumbItem {
  label: string
  /** 链接目标；交给内核 `Link` 补 locale 前缀并填充动态参数 */
  to?: string
  /** 链接的查询参数，例如返回列表时保留筛选条件 */
  search?: WebSearchInput
  /** 可选的弹出菜单内容；传入后该项渲染为菜单触发器而不是普通链接 */
  menu?: ReactNode
  /** 菜单触发器的无障碍名称 */
  menuLabel?: string
}

export interface BreadcrumbContextValue {
  items: BreadcrumbItem[]
  setItems: (items: BreadcrumbItem[] | ((prev: BreadcrumbItem[]) => BreadcrumbItem[])) => void
  description?: ReactNode
  setDescription: (description: ReactNode | undefined) => void
}

export interface BreadcrumbProviderProps {
  children: ReactNode
}

const BreadcrumbContext = createContext<BreadcrumbContextValue | null>(null)

export function BreadcrumbProvider(props: BreadcrumbProviderProps) {
  const [items, setItems] = useState<BreadcrumbItem[]>([])
  const [description, setDescriptionState] = useState<ReactNode | undefined>(undefined)

  // 同一个 description 反复写入时保持引用不变，避免 provider 子树无谓重渲染
  const setDescription = useCallback((next: ReactNode | undefined) => {
    setDescriptionState(prev => (Object.is(prev, next) ? prev : next))
  }, [])

  const value = useMemo<BreadcrumbContextValue>(
    () => ({ items, setItems, description, setDescription }),
    [description, items, setDescription],
  )

  return <BreadcrumbContext.Provider value={value}>{props.children}</BreadcrumbContext.Provider>
}

/**
 * 读取当前面包屑声明。
 *
 * 必须在 `BreadcrumbProvider` 内调用：默认值不提供任何兜底，
 * 在 provider 外使用属于接线错误，直接报错比静默失效更容易定位。
 */
// eslint-disable-next-line react-refresh/only-export-components -- hook 需与 Context 同文件内聚
export function useBreadcrumbContext(): BreadcrumbContextValue {
  const context = useContext(BreadcrumbContext)
  if (context === null) {
    throw new Error('useBreadcrumbContext must be used within BreadcrumbProvider')
  }

  return context
}

export interface BreadcrumbOverrideProps {
  items: BreadcrumbItem[]
  description?: ReactNode
  children?: ReactNode
}

/**
 * 声明式挂载面包屑：把它自己的 `items` / `description` 写进 provider。
 *
 * 卸载语义（effect cleanup）：
 * - 挂载时用函数式更新顺手记下「写入前的值」，卸载时**只有在当前值仍是本次写入的那份**才还原；
 * - 还原目标是写入前的值，因此嵌套使用时内层卸载会退回外层的声明，
 *   而不是把外层声明的面包屑一起清空；没有任何上层声明时即还原成空数组 / `undefined`；
 * - 期间若父级或别的组件重新写了值，卸载不做任何事，绝不误清别人的值。
 */
export function BreadcrumbOverride(props: BreadcrumbOverrideProps) {
  const { description, setItems, setDescription } = useBreadcrumbContext()

  const signature = props.items
    .map(item => `${item.label}|${item.to ?? ''}|${JSON.stringify(item.search ?? {})}|${item.menu ? 'menu' : ''}|${item.menuLabel ?? ''}`)
    .join('>')

  // 卸载时用它判断「当前值是否仍是我们写进去的那份」
  const descriptionRef = useRef(description)
  descriptionRef.current = description

  useEffect(() => {
    // 函数式更新里才能读到写入那一刻的最新值；渲染期的 context 值可能还没包含同批兄弟组件的写入
    let previous: BreadcrumbItem[] = []
    setItems((current) => {
      previous = current
      return props.items
    })

    return () => {
      setItems(current => (current === props.items ? previous : current))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- signature 已覆盖 items 内容，避免内联数组导致每次渲染重挂
  }, [signature, setItems])

  useEffect(() => {
    const previous = descriptionRef.current
    setDescription(props.description)

    return () => {
      if (Object.is(descriptionRef.current, props.description)) setDescription(previous)
    }
  }, [props.description, setDescription])

  return props.children
}
