import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Ellipsis, Plus, SlidersHorizontal, X } from 'lucide-react'

import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { useIsMobile } from '../../hooks/use-is-mobile/index.js'
import { Button } from '../../ui/button.js'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

import { filterBarMessages } from './messages.js'

import type { ReactElement, ReactNode } from 'react'

/**
 * 一个筛选字段的定义。
 *
 * 同一个定义描述字段的三种状态，靠 `active` / `pinned` 区分：
 * - `active=false` 且 `pinned=false` → 只出现在「添加条件」菜单里；
 * - `active=true` → 渲染成 chip，带 `×`；
 * - `pinned=true` → 总是渲染成 chip，没有 `×`（必填项，如时间范围）。
 */
export interface FilterFieldDefinition {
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
  fields: FilterFieldDefinition[]
  /** 右侧操作区（查询 / 导出按钮等） */
  actions?: ReactNode
  /** 「添加条件」按钮文案 */
  addText?: string
  /** 一条条件都没有时的提示；默认不显示 —— 空态本身就是「查全部」 */
  emptyText?: string
  className?: string
}

interface FilterChipProps {
  field: FilterFieldDefinition
  editing: boolean
  onEditingChange(editing: boolean): void
  onRemove(): void
}

const FILTER_CHIP_CLASSES = 'inline-flex h-full max-w-full shrink-0 items-center gap-1 border-l border-border/60 pl-0 pr-1 text-ui-sm first:border-l-0'
const FILTER_CHIP_TRIGGER_CLASSES = 'inline-flex h-full min-w-0 max-w-80 items-center gap-1.5 pl-3 pr-2 hover:bg-(--cf-surface-recessed) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
const FILTER_CHIP_ACTION_CLASSES = 'inline-flex h-full shrink-0 items-center gap-1.5 border-l border-border/60 px-3 text-ui-sm text-muted-foreground transition-colors hover:bg-(--cf-surface-recessed) hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
const FILTER_MORE_BUTTON_CLASSES = 'inline-flex h-full shrink-0 items-center gap-1.5 border-l border-border/60 px-3 text-ui-sm text-muted-foreground transition-colors hover:bg-(--cf-surface-recessed) hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

function FilterChip(props: FilterChipProps): ReactElement {
  const { field, editing, onEditingChange, onRemove } = props
  const t = useTranslate(filterBarMessages)

  return (
    <div
      className={FILTER_CHIP_CLASSES}
      data-filter-chip-key={field.key}
    >
      <Popover open={editing} onOpenChange={onEditingChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={FILTER_CHIP_TRIGGER_CLASSES}
            aria-expanded={editing}
          >
            <span className="shrink-0 whitespace-nowrap text-ui-sm text-muted-foreground">{field.label}</span>
            {field.summary === '' ? (
              // 空值也要有可见文字，否则 chip 上只剩字段名，像渲染坏了
              <span className="min-w-0 truncate text-ui-sm text-muted-foreground">
                {field.placeholder ?? t('empty_value')}
              </span>
            ) : (
              <span className="min-w-0 truncate text-ui-sm font-medium text-foreground">{field.summary}</span>
            )}
            <ChevronDown className="size-3 shrink-0 text-muted-foreground/70" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={12}
          className={mergeClassNames(
            'w-64 min-w-0 max-w-[calc(100vw-2rem)]',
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
          aria-label={t('remove_condition', { label: field.label })}
          onClick={onRemove}
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  )
}

interface FilterChipMeasureProps {
  field: FilterFieldDefinition
}

/**
 * 仅用于测量 chip 的自然宽度。
 *
 * 内容区的剩余宽度由同一行的操作区决定，不能靠固定断点猜。这里保留一份
 * `visibility:hidden` 的非交互副本，`ResizeObserver` 变化时重新量一次；
 * 它不会进入焦点顺序或可访问性树。
 */
function FilterChipMeasure(props: FilterChipMeasureProps): ReactElement {
  const { field } = props
  const t = useTranslate(filterBarMessages)

  return (
    <div
      className={mergeClassNames(FILTER_CHIP_CLASSES, 'max-w-none')}
      data-filter-measure-kind="chip"
      data-filter-measure-key={field.key}
    >
      <div className={FILTER_CHIP_TRIGGER_CLASSES}>
        <span className="shrink-0 whitespace-nowrap text-ui-sm text-muted-foreground">{field.label}</span>
        <span
          className={mergeClassNames(
            'min-w-0 truncate whitespace-nowrap text-ui-sm',
            field.summary === '' ? 'text-muted-foreground' : 'font-medium text-foreground',
          )}
        >
          {field.summary === '' ? (field.placeholder ?? t('empty_value')) : field.summary}
        </span>
        <ChevronDown className="size-3 shrink-0 text-muted-foreground/70" aria-hidden="true" />
      </div>
      {field.pinned === true ? null : <span className="size-6 shrink-0" />}
    </div>
  )
}

/**
 * 聚合条件筛选条：条件是一串 chip，空条件不占位。
 *
 * 布局：条件 chip 保持单行，末尾固定操作区。装不下的条件收进「更多」菜单，
 * 菜单里仍可编辑和移除，不把功能藏进不可发现的横向滚动。
 */
export function FilterBar(props: FilterBarProps): ReactElement {
  const { fields, actions, addText, emptyText, className } = props
  const t = useTranslate(filterBarMessages)
  const isMobile = useIsMobile()
  const addLabel = addText ?? t('add_condition')

  const [pickerOpen, setPickerOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [mobileEditingKey, setMobileEditingKey] = useState<string | null>(null)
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
  const [hiddenKeys, setHiddenKeys] = useState<string[]>([])
  const [measurementEnabled, setMeasurementEnabled] = useState(true)
  const viewportRef = useRef<HTMLDivElement>(null)
  const measureLayerRef = useRef<HTMLDivElement>(null)
  const measureAddRef = useRef<HTMLDivElement>(null)
  const measureMoreRef = useRef<HTMLDivElement>(null)

  const activeFields = useMemo(() => {
    const visible = (field: FilterFieldDefinition): boolean => (
      field.pinned === true
      || (!dismissedKeys.includes(field.key)
        && (field.active || field.defaultActive === true || editingKey === field.key))
    )
    // 不在顺序表里的（被外部状态直接激活）排到表尾，彼此仍按声明顺序
    const rank = (field: FilterFieldDefinition): number => {
      const index = orderKeys.indexOf(field.key)
      return index >= 0 ? index : orderKeys.length + fields.indexOf(field)
    }
    return fields
      .filter(visible)
      .slice()
      .sort((left, right) => rank(left) - rank(right))
  }, [fields, dismissedKeys, editingKey, orderKeys])

  const inactiveFields = useMemo(() => {
    const visible = (field: FilterFieldDefinition): boolean => (
      field.pinned === true
      || (!dismissedKeys.includes(field.key)
        && (field.active || field.defaultActive === true || editingKey === field.key))
    )
    return fields.filter((field) => !visible(field))
  }, [fields, dismissedKeys, editingKey])

  const activeFieldSignature = activeFields
    .map((field) => [field.key, field.label, field.summary, field.placeholder ?? '', field.pinned === true ? '1' : '0'].join('\u0001'))
    .join('\u0000')
  const inactiveFieldSignature = inactiveFields.map((field) => field.key).join('\u0000')

  useLayoutEffect(() => {
    const update = (): void => {
      const viewport = viewportRef.current
      if (viewport === null) return

      const availableWidth = viewport.getBoundingClientRect().width
      if (availableWidth <= 1) {
        setMeasurementEnabled(false)
        setHiddenKeys([])
        return
      }

      setMeasurementEnabled(true)
      const measureLayer = measureLayerRef.current
      if (measureLayer === null) return

      const widths = new Map<string, number>()
      for (const node of measureLayer.querySelectorAll<HTMLElement>('[data-filter-measure-kind="chip"]')) {
        const key = node.dataset.filterMeasureKey
        if (key !== undefined) widths.set(key, node.getBoundingClientRect().width)
      }

      const addWidth = inactiveFields.length === 0
        ? 0
        : (measureAddRef.current?.getBoundingClientRect().width ?? 0)
      const moreWidth = measureMoreRef.current?.getBoundingClientRect().width ?? 0
      const activeWidth = activeFields.reduce((total, field) => total + (widths.get(field.key) ?? 0), 0)

      if (activeWidth + addWidth <= availableWidth + 1) {
        setHiddenKeys([])
        return
      }

      const visible = new Set<string>()
      const candidates = editingKey === null
        ? activeFields
        : [
          ...activeFields.filter((field) => field.key === editingKey),
          ...activeFields.filter((field) => field.key !== editingKey),
        ]
      const availableForChips = Math.max(0, availableWidth - addWidth - moreWidth)
      let usedWidth = 0

      for (const field of candidates) {
        const width = widths.get(field.key) ?? 0
        if (usedWidth + width > availableForChips) break
        visible.add(field.key)
        usedWidth += width
      }

      const nextHiddenKeys = activeFields
        .filter((field) => !visible.has(field.key))
        .map((field) => field.key)
      setHiddenKeys((current) => (
        current.length === nextHiddenKeys.length
        && current.every((key, index) => key === nextHiddenKeys[index])
          ? current
          : nextHiddenKeys
      ))
    }

    update()
    if (typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(update)
    if (viewportRef.current !== null) observer.observe(viewportRef.current)
    if (measureLayerRef.current !== null) observer.observe(measureLayerRef.current)
    return () => { observer.disconnect() }
  }, [
    activeFieldSignature,
    activeFields,
    editingKey,
    inactiveFieldSignature,
    inactiveFields.length,
    measurementEnabled,
  ])

  const visibleFields = activeFields.filter((field) => !hiddenKeys.includes(field.key))
  const hiddenFields = activeFields.filter((field) => hiddenKeys.includes(field.key))

  const handleAdd = (field: FilterFieldDefinition): void => {
    setPickerOpen(false)
    setMoreOpen(false)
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
  const handleEditingChange = (field: FilterFieldDefinition, editing: boolean): void => {
    if (editing) {
      setEditingKey(field.key)
      return
    }
    setEditingKey((current) => (current === field.key ? null : current))
  }

  const handleRemove = (field: FilterFieldDefinition): void => {
    field.onRemove?.()
    setOrderKeys((keys) => keys.filter((key) => key !== field.key))
    if (field.defaultActive === true) {
      setDismissedKeys((keys) => (keys.includes(field.key) ? keys : [...keys, field.key]))
    }
    if (editingKey === field.key) {
      setEditingKey(null)
    }
  }

  const handleOverflowEdit = (field: FilterFieldDefinition): void => {
    setMoreOpen(false)
    setPickerOpen(false)
    setEditingKey(field.key)
  }

  const mobileEditingField = fields.find((field) => field.key === mobileEditingKey) ?? null
  const activeFieldKeys = new Set(activeFields.map((field) => field.key))
  const removableActiveFields = activeFields.filter((field) => field.pinned !== true)

  const openMobileField = (field: FilterFieldDefinition): void => {
    if (!activeFieldKeys.has(field.key)) {
      handleAdd(field)
    } else {
      setEditingKey(field.key)
    }
    setMobileEditingKey(field.key)
  }

  const clearAllMobileFilters = (): void => {
    for (const field of removableActiveFields) handleRemove(field)
    setMobileEditingKey(null)
  }

  if (isMobile) {
    return (
      <div className={mergeClassNames('flex min-w-0 items-center gap-2', className)}>
        <Dialog
          open={mobileOpen}
          onOpenChange={(open) => {
            setMobileOpen(open)
            if (!open) {
              setMobileEditingKey(null)
              setEditingKey(null)
            }
          }}
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-w-0 flex-1 justify-start gap-2"
            onClick={() => { setMobileOpen(true) }}
          >
            <SlidersHorizontal className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('filters')}</span>
            {activeFields.length === 0 ? null : (
              <span className="ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-foreground px-1.5 text-ui-2xs font-medium leading-4 text-background">
                {activeFields.length}
              </span>
            )}
          </Button>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{t('filters')}</DialogTitle>
              <DialogDescription>
                {t('filter_panel_description')}
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-3">
              {mobileEditingField === null ? (
                <div className="overflow-hidden rounded-(--radius-ui-md) border border-(--cf-line)">
                  {fields.map((field, index) => {
                    const active = activeFieldKeys.has(field.key)
                    return (
                      <div
                        key={field.key}
                        className={mergeClassNames(
                          'flex min-w-0 items-stretch gap-1',
                          index > 0 && 'border-t border-(--cf-line)',
                        )}
                      >
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-(--cf-surface-recessed) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          onClick={() => { openMobileField(field) }}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block text-ui-sm font-medium text-foreground">{field.label}</span>
                            <span className={mergeClassNames(
                              'mt-0.5 block truncate text-ui-xs',
                              active ? 'text-muted-foreground' : 'text-muted-foreground/70',
                            )}>
                              {field.summary === ''
                                ? (field.placeholder ?? t('empty_value'))
                                : field.summary}
                            </span>
                          </span>
                          <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
                        </button>
                        {active && field.pinned !== true ? (
                          <button
                            type="button"
                            className="my-2 flex size-8 shrink-0 items-center justify-center rounded-(--radius-ui-sm) text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={t('remove_condition', { label: field.label })}
                            onClick={() => { handleRemove(field) }}
                          >
                            <X className="size-3.5" />
                          </button>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('back')}
                      title={t('back')}
                      onClick={() => { setMobileEditingKey(null) }}
                    >
                      <ChevronLeft className="size-4" />
                    </Button>
                    <span className="min-w-0 truncate text-ui-sm font-medium text-foreground">
                      {t('edit_filter', { label: mobileEditingField.label })}
                    </span>
                    {mobileEditingField.pinned !== true && activeFieldKeys.has(mobileEditingField.key) ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="ml-auto text-muted-foreground"
                        onClick={() => {
                          handleRemove(mobileEditingField)
                          setMobileEditingKey(null)
                        }}
                      >
                        {t('clear')}
                      </Button>
                    ) : null}
                  </div>
                  <div className={mergeClassNames(
                    'min-w-0',
                    mobileEditingField.editorFlush === true ? '' : 'rounded-(--radius-ui-md) border border-(--cf-line) p-2',
                  )}>
                    {mobileEditingField.renderEditor(() => {
                      setMobileEditingKey(null)
                      setEditingKey(null)
                    })}
                  </div>
                </div>
              )}
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={removableActiveFields.length === 0}
                onClick={clearAllMobileFilters}
              >
                {t('clear_all')}
              </Button>
              <Button type="button" onClick={() => { setMobileOpen(false) }}>
                {t('done')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {actions === undefined || actions === null ? null : (
          <div className="flex shrink-0 items-center gap-1">{actions}</div>
        )}
      </div>
    )
  }

  return (
    <div className={mergeClassNames('flex flex-wrap items-center gap-2', className)}>
      <div
        ref={viewportRef}
        className="relative flex min-w-0 flex-1 flex-wrap items-center gap-2"
        data-filter-viewport=""
      >
        {measurementEnabled ? (
          <div
            ref={measureLayerRef}
            className="pointer-events-none invisible absolute left-0 top-0 flex h-(--control-md) w-px items-center overflow-hidden"
            data-filter-measure-layer=""
            aria-hidden="true"
          >
            {activeFields.map((field) => <FilterChipMeasure key={field.key} field={field} />)}
            {inactiveFields.length === 0 ? null : (
              <div ref={measureAddRef} className={FILTER_CHIP_ACTION_CLASSES} data-filter-measure-kind="add">
                <Plus className="size-3" />
                <span>{addLabel}</span>
              </div>
            )}
            <div ref={measureMoreRef} className={FILTER_MORE_BUTTON_CLASSES} data-filter-measure-kind="more">
              <Ellipsis className="size-3" />
              <span>{t('more')} {activeFields.length}</span>
            </div>
          </div>
        ) : null}

        <div
          className={mergeClassNames(
            'flex h-(--control-md) min-w-0 max-w-full items-center overflow-hidden rounded-(--radius-ui-md) bg-card',
            'shadow-[0_0_0_1px_var(--cf-line-overlay),0_1px_2px_rgb(0_0_0/0.04)]'
          )}
        >
          {visibleFields.map((field) => (
            <FilterChip
              key={field.key}
              field={field}
              editing={editingKey === field.key}
              onEditingChange={(editing) => { handleEditingChange(field, editing) }}
              onRemove={() => { handleRemove(field) }}
            />
          ))}

          {activeFields.length === 0 && emptyText !== undefined ? (
            <span className="px-3 text-ui-sm text-muted-foreground">{emptyText}</span>
          ) : null}

          {/* 字段全部加完就隐藏「添加条件」而不是置灰 —— 置灰会让人以为是权限问题 */}
          {inactiveFields.length === 0 ? null : (
            <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={mergeClassNames(FILTER_CHIP_ACTION_CLASSES, '[&:first-child]:border-l-0')}
                >
                  <Plus className="size-3" />
                  <span>{addLabel}</span>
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

          {hiddenFields.length === 0 ? null : (
            <Popover open={moreOpen} onOpenChange={setMoreOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={FILTER_MORE_BUTTON_CLASSES}
                  aria-label={t('more_aria', { count: hiddenFields.length })}
                >
                  <Ellipsis className="size-3" />
                  <span>{t('more')}</span>
                  <span className="text-ui-2xs text-muted-foreground/80">{hiddenFields.length}</span>
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="w-72 max-w-[calc(100vw-2rem)] p-1.5"
                onCloseAutoFocus={(event) => { event.preventDefault() }}
              >
                <p className="px-2 pb-1 pt-0.5 text-ui-2xs font-medium text-muted-foreground">
                  {t('hidden_conditions')}
                </p>
                <div className="flex flex-col gap-0.5">
                  {hiddenFields.map((field) => (
                    <div key={field.key} className="flex min-w-0 items-center gap-0.5">
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-(--radius-ui-sm) px-2 py-1.5 text-left transition-colors hover:bg-(--cf-surface-recessed) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        data-filter-overflow-key={field.key}
                        onClick={() => { handleOverflowEdit(field) }}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-ui-sm font-medium text-foreground">{field.label}</span>
                          <span className="block truncate text-ui-2xs text-muted-foreground">
                            {field.summary === '' ? (field.placeholder ?? t('empty_value')) : field.summary}
                          </span>
                        </span>
                        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
                      </button>
                      {field.pinned === true ? null : (
                        <button
                          type="button"
                          className="flex size-7 shrink-0 items-center justify-center rounded-(--radius-ui-sm) text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label={t('remove_condition', { label: field.label })}
                          onClick={() => { handleRemove(field) }}
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </div>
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
