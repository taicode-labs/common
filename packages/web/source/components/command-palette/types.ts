import type { LucideIcon } from 'lucide-react'

/**
 * 一条可搜索、可执行的全局命令。
 *
 * `keywords` 用来补足标题里没有出现的别名（例如路由、英文名、业务俗称），
 * 搜索时会与标题、描述、分组一起参与匹配。
 */
export interface CommandPaletteAction {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly keywords?: readonly string[]
  /** 分组标题由调用方本地化；同一分组会连续渲染 */
  readonly group: string
  readonly icon?: LucideIcon
  readonly shortcut?: string
  readonly disabled?: boolean
  run(): void | Promise<void>
}
