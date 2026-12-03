import { useMemo, useState } from 'react'
import { ChevronDown, Plus, X } from 'lucide-react'

import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

import type { ReactElement, ReactNode } from 'react'

/**
 * 一个筛选字段的定义。
 *
 * 同一个定义描述字段的三种状态，靠 `active` / `pinned` 区分：
 * - `active=false` 且 `pinned=false` → 只出现在「添加条件」菜单里；
 * - `active=true` → 渲染成 chip，带 `×`；
 * - `pinned=true` → 总是渲染成 chip，没有 `×`（必填项，如时间范围）。
 */
export interface FilterFieldDef {
  /** 唯一键，与业务侧状态字段对应 */
  key: string
  /** 显示名 */
  label: string
  /**
   * 当前是否已加入条件。
   *
   * 由业务侧判断 ——「是否在筛选」取决于状态值而不是组件内部状态
   * （例如空串就是不筛选）。
   */
  active: boolean
  /** 常驻字段：总是显示、不可移除 */
  pinned?: boolean
  /**
   * 默认就摆进条件条（即使当前没有值），但仍然可以移除。
   *
   * 用于「进来十有八九要先填它」的常用条件；移除后回到「添加条件」菜单。
   */
  defaultActive?: boolean
  /** chip 上显示的摘要，必须是短字符串；完整值放在 `renderEditor` 里 */
  summary: string
  /** `summary` 为空时 chip 上的占位文案，默认「待填写」 */
  placeholder?: string
  /** 移除该条件（恢复成「不筛选」）。`pinned` 字段不会调用 */
  onRemove?(): void
  /**
   * 把该字段加进条件（切到一个默认筛选值）。
   *
   * 只对**有默认值**的字段有意义。文本框这类没有默认值的字段不要传：
   * 不传时点「添加条件」会直接展开一个空编辑器，用户填完才有 chip。
   */
  onAdd?(): void
  /**
   * chip 展开后的编辑控件，由业务侧传入自己的输入框 / 下拉框。
   *
   * 参数 `close` 用于「编辑器自己知道自己填完了」的场景。
   */
  renderEditor(close: () => void): ReactNode
  /** 编辑浮层的宽度上限；不传则按内容自然撑开 */
  editorWidth?: number
  /** 编辑器自行负责内边距（例如日期范围选择器） */
  editorFlush?: boolean
}

export interface FilterBarProps {
  /** 全部字段（含未激活的） */
  fields: FilterFieldDef[]
  /** 右侧操作区（查询 / 导出按钮等） */
  actions?: ReactNode
  /** 「添加条件」按钮文案 */
  addText?: string
  /** 一条条件都没有时的提示；默认不显示 —— 空态本身就是「查全部」 */
  emptyText?: string
  className?: string
}

interface FilterChipProps {
  field: FilterFieldDef
  editing: boolean
  onEditingChange(editing: boolean): void
  onRemove(): void
}

function FilterChip(props: FilterChipProps): ReactElement {
  const { field, editing, onEditingChange, onRemove } = props

  return (
    <div
      className="inline-flex h-full max-w-full shrink-0 items-center gap-1 border-l border-border/60 pl-0 pr-1 text-ui-md first:border-l-0"
    >
      <Popover open={editing} onOpenChange={onEditingChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex h-full min-w-0 max-w-80 items-center gap-1.5 pl-3 pr-2 hover:bg-(--cf-surface-recessed) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-expanded={editing}
          >
            <span className="shrink-0 whitespace-nowrap text-ui-md text-muted-foreground">{field.label}</span>
            {field.summary === '' ? (
              // 空值也要有可见文字，否则 chip 上只剩字段名，像渲染坏了
              <span className="min-w-0 truncate text-ui-md text-muted-foreground">{field.placeholder ?? '待填写'}</span>
            ) : (
              <span className="min-w-0 truncate text-ui-md font-medium text-foreground">{field.summary}</span>
            )}
            <ChevronDown className="size-3 shrink-0 text-muted-foreground/70" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={12}
          className={mergeClassNames(
            'w-auto min-w-56 max-w-[calc(100vw-2rem)]',
            field.editorFlush === true ? 'p-0' : 'p-2',
          )}
          style={field.editorWidth === undefined
            ? undefined
            : { width: `min(${field.editorWidth}px, calc(100vw - 2rem))` }}
        >
          {field.renderEditor(() => { onEditingChange(false) })}
        </PopoverContent>
      </Popover>

      {field.pinned === true ? null : (
        <button
          type="button"
          className="flex size-6 shrink-0 items-center justify-center rounded-(--radius-ui-sm) text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`移除「${field.label}」条件`}
          onClick={onRemove}
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  )
}

/**
 * 聚合条件筛选条：条件是一串 chip，空条件不占位。
 *
 * 布局：条件 chip 可换行 + 右侧固定操作区。没有任何激活条件时压到一行。
 */
export function FilterBar(props: FilterBarProps): ReactElement {
  const { fields, actions, addText = '添加条件', emptyText, className } = props

  const [pickerOpen, setPickerOpen] = useState(false)
  /**
   * 正在编辑的条件。放在这一层而不是每个 chip 自己持有，是为了让
   * 「添加条件」能直接拉开新条件的编辑器。
   *
   * 它同时是「临时可见」的唯一依据：可见 = 有值 或 正在编辑。
   * 关闭即回收，不需要额外的「待填」标记。
   */
  const [editingKey, setEditingKey] = useState<string | null>(null)
  /** 被用户显式删掉的 `defaultActive` 条件，否则移除后会立刻弹回来 */
  const [dismissedKeys, setDismissedKeys] = useState<string[]>([])
  /**
   * chip 的显示顺序（按 key 记），初始为声明顺序。
   *
   * 条件是用户一个个加进来的，后加的跟在后面长；按声明顺序排会让刚加的
   * 那一项钻到已有条件中间，既找不到也没法靠位置回忆「我加了什么」。
   */
  const [orderKeys, setOrderKeys] = useState<string[]>(() => fields
    .filter((field) => field.pinned === true || field.defaultActive === true || field.active)
    .map((field) => field.key))

  const activeFields = useMemo(() => {
    const visible = (field: FilterFieldDef): boolean => (
      field.pinned === true
      || (!dismissedKeys.includes(field.key)
        && (field.active || field.defaultActive === true || editingKey === field.key))
    )
    // 不在顺序表里的（被外部状态直接激活）排到表尾，彼此仍按声明顺序
    const rank = (field: FilterFieldDef): number => {
      const index = orderKeys.indexOf(field.key)
      return index >= 0 ? index : orderKeys.length + fields.indexOf(field)
    }
    return fields
      .filter(visible)
      .slice()
      .sort((left, right) => rank(left) - rank(right))
  }, [fields, dismissedKeys, editingKey, orderKeys])

  const inactiveFields = useMemo(() => {
    const visible = (field: FilterFieldDef): boolean => (
      field.pinned === true
      || (!dismissedKeys.includes(field.key)
        && (field.active || field.defaultActive === true || editingKey === field.key))
    )
    return fields.filter((field) => !visible(field))
  }, [fields, dismissedKeys, editingKey])

  const handleAdd = (field: FilterFieldDef): void => {
    setPickerOpen(false)
    setDismissedKeys((keys) => keys.filter((key) => key !== field.key))
    // 先删一次再追加，避免它因旧下标插在中间
    setOrderKeys((keys) => [...keys.filter((key) => key !== field.key), field.key])
    field.onAdd?.()
    // 加完立刻展开编辑器；展开本身就让它可见，不必再记「待填」标记
    setEditingKey(field.key)
  }

  /**
   * chip 编辑器开关。
   *
   * 关闭用函数式更新，只在当前确实编辑这个 key 时才置空：从 A 的浮层直接
   * 点 B 的 chip 时，两个 `onOpenChange` 的先后顺序由 Radix 决定，无条件
   * `setEditingKey(null)` 会把刚打开的那个也一起关掉。
   */
  const handleEditingChange = (field: FilterFieldDef, editing: boolean): void => {
    if (editing) {
      setEditingKey(field.key)
      return
    }
    setEditingKey((current) => (current === field.key ? null : current))
  }

  const handleRemove = (field: FilterFieldDef): void => {
    field.onRemove?.()
    setOrderKeys((keys) => keys.filter((key) => key !== field.key))
    if (field.defaultActive === true) {
      setDismissedKeys((keys) => (keys.includes(field.key) ? keys : [...keys, field.key]))
    }
    if (editingKey === field.key) {
      setEditingKey(null)
    }
  }

  return (
    <div className={mergeClassNames('flex flex-wrap items-center gap-2', className)}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <div
          className={mergeClassNames(
            'flex h-(--control-md) min-w-0 max-w-full items-center overflow-x-auto overflow-y-hidden rounded-(--radius-ui-md) bg-card [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
            'shadow-[0_0_0_1px_var(--cf-line-overlay),0_1px_2px_rgb(0_0_0/0.04)]'
          )}
        >
          {activeFields.map((field) => (
            <FilterChip
              key={field.key}
              field={field}
              editing={editingKey === field.key}
              onEditingChange={(editing) => { handleEditingChange(field, editing) }}
              onRemove={() => { handleRemove(field) }}
            />
          ))}

          {activeFields.length === 0 && emptyText !== undefined ? (
            <span className="px-3 text-ui-md text-muted-foreground">{emptyText}</span>
          ) : null}

          {/* 字段全部加完就隐藏「添加条件」而不是置灰 —— 置灰会让人以为是权限问题 */}
          {inactiveFields.length === 0 ? null : (
            <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="inline-flex h-full shrink-0 items-center gap-1.5 border-l border-border/60 px-3 text-ui-md text-muted-foreground transition-colors hover:bg-(--cf-surface-recessed) hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&:first-child]:border-l-0"
                >
                  <Plus className="size-3" />
                  <span>{addText}</span>
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="w-48 p-1"
                /*
                 * 「点菜单里的字段 → 关菜单 + 开 chip 浮层」同时发生。Radix 会在
                 * 菜单卸载时异步把焦点还给「添加条件」按钮，chip 浮层随即收到
                 * focusin，把自己当成被点击外部而关闭，刚加的条件就凭空消失了。
                 * 官方解法就是在这里阻止一次焦点归还。
                 */
                onCloseAutoFocus={(event) => { event.preventDefault() }}
              >
                <div className="flex flex-col">
                  {inactiveFields.map((field) => (
                    <button
                      key={field.key}
                      type="button"
                      className="rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
                      onClick={() => { handleAdd(field) }}
                    >
                      {field.label}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>
      </div>

      {actions === undefined || actions === null ? null : (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      )}
    </div>
  )
}
