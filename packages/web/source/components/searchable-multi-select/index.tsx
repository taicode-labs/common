import type { KeyboardEvent, ReactNode } from 'react'
import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { ChevronsUpDownIcon, PlusIcon, XIcon } from 'lucide-react'

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from '../../ui/command.js'
import { Input } from '../../ui/input.js'
import { Button } from '../../ui/button.js'
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from '../../ui/popover.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { createFuzzySearch } from '../../utils/fuzzy/index.js'

export interface SearchableMultiSelectProps {
  /** 输入框 id，用于关联表单 Label */
  id?: string
  /** 当前已选项 */
  value: readonly string[]
  /** 候选字典 */
  options: readonly string[]
  /** 选中项变化 */
  onChange: (next: string[]) => void
  /** 输入框占位 */
  placeholder?: string
  /** 无匹配时的文案 */
  emptyText?: ReactNode
  /** 最多允许的项数 */
  max?: number
  /** 达到上限时的文案 */
  limitText?: (max: number) => string
  disabled?: boolean
  /** 传入创建文案即允许把输入框里的新词写入字典 */
  createLabel?: (query: string) => string
  /** 创建新项；成功后组件自动选中 */
  onCreate?: (name: string) => Promise<void> | void
  /** 候选项和已选 token 的显示文本，默认使用候选值本身 */
  itemLabel?: (item: string) => string
  /** 候选项的补充说明，显示在名称下方 */
  itemDescription?: (item: string) => ReactNode
  /** 额外参与模糊匹配的文本，如版本号、描述 */
  searchText?: (item: string) => string
  /** 传入后在候选项顶部显示“清空”入口 */
  clearLabel?: string
  /** 浮层底部的已选数量文案 */
  summaryText?: (count: number) => ReactNode
  /** 传入后显示完成按钮 */
  doneText?: string
  /** 已选 token 移除按钮的无障碍文案 */
  removeLabel?: (item: string) => string
  /** 展开选项按钮的无障碍文案 */
  expandLabel?: string
  /** 收起选项按钮的无障碍文案 */
  collapseLabel?: string
  /** 匹配项超过渲染上限时的提示 */
  overflowText?: (count: number) => string
  /** 最多渲染多少条匹配项 */
  maxVisibleOptions?: number
  className?: string
}

/**
 * 可搜索多选器
 *
 * 输入框既承担搜索也承担新增：用户发现字典里没有想要的词时，可以在原地输入并回车
 * 创建，不需要跳去另一个页面再回来。已选项作为 token 直接排在输入框内，
 * 可单独移除，也可以在空输入时用退格键删除最后一项。
 *
 * 业务只负责提供字典、说明和创建接口，Popover / Command / token 的表面与交互都由这里统一。
 */
export function SearchableMultiSelect(props: SearchableMultiSelectProps) {
  const {
    id,
    value,
    options,
    onChange,
    placeholder = '',
    emptyText,
    max = 20,
    limitText = limit => `最多选择 ${limit} 项`,
    disabled = false,
    createLabel,
    onCreate,
    itemLabel = item => item,
    itemDescription,
    searchText,
    clearLabel,
    summaryText,
    doneText,
    removeLabel = item => `移除 ${item}`,
    expandLabel = '展开选项',
    collapseLabel = '收起选项',
    overflowText = count => `还有 ${count} 项，请继续输入`,
    maxVisibleOptions = 50,
    className,
  } = props

  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')

  const search = useMemo(
    () => createFuzzySearch(options.map(item => ({
      item,
      text: searchText === undefined
        ? `${itemLabel(item)} ${item}`
        : `${itemLabel(item)} ${item} ${searchText(item)}`,
      fields: searchText === undefined
        ? [itemLabel(item), item]
        : [itemLabel(item), item, searchText(item)],
    }))),
    [itemLabel, options, searchText],
  )
  const matched = useMemo(
    () => draft.trim() === '' ? [...options] : search(draft),
    [draft, options, search],
  )
  const visible = matched.slice(0, maxVisibleOptions)
  const hiddenCount = matched.length - visible.length
  const atLimit = value.length >= max

  const add = useCallback((item: string) => {
    if (item === '' || value.includes(item) || value.length >= max) return
    onChange([...value, item])
    setDraft('')
  }, [max, onChange, value])

  const toggle = useCallback((item: string) => {
    if (value.includes(item)) {
      onChange(value.filter(current => current !== item))
      return
    }
    add(item)
  }, [add, onChange, value])

  const createAndAdd = useCallback(async (name: string) => {
    const trimmed = name.trim()
    if (trimmed === '' || onCreate === undefined || value.length >= max) return
    await onCreate(trimmed)
    add(trimmed)
  }, [add, max, onCreate, value.length])

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      setOpen(false)
      return
    }
    if (event.key === 'Backspace' && draft === '' && value.length > 0) {
      event.preventDefault()
      onChange(value.slice(0, -1))
      return
    }
    if (event.key !== 'Enter') return
    const trimmed = draft.trim()
    if (trimmed === '') return
    event.preventDefault()
    const exact = options.find(item => (
      item.toLowerCase() === trimmed.toLowerCase()
      || itemLabel(item).toLowerCase() === trimmed.toLowerCase()
    ))
    if (exact !== undefined) {
      toggle(exact)
      return
    }
    if (matched.length === 1) {
      toggle(matched[0])
      return
    }
    if (onCreate !== undefined && value.length < max) void createAndAdd(trimmed)
  }, [createAndAdd, draft, itemLabel, matched, max, onChange, onCreate, options, toggle, value])

  const canCreate = draft.trim() !== ''
    && onCreate !== undefined
    && !options.includes(draft.trim())
    && !value.includes(draft.trim())
    && value.length < max

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) setDraft('')
  }

  return (
    <div className={mergeClassNames('min-w-0', className)}>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverAnchor asChild>
          <div
            data-slot="searchable-multi-select-field"
            className={mergeClassNames(
              'flex min-h-(--control-md) w-full min-w-0 flex-wrap items-center gap-1 rounded-(--radius-ui-md) bg-card px-1.5 py-1 shadow-[0_0_0_1px_var(--cf-line-overlay)] transition-[color,box-shadow,background-color] duration-(--motion-fast) focus-within:shadow-[0_0_0_1px_var(--cf-primary-ring)] focus-within:ring-2 focus-within:ring-ring/25 hover:shadow-[0_0_0_1px_var(--cf-line-overlay-strong)]',
              disabled ? 'cursor-not-allowed opacity-50' : 'cursor-text',
            )}
            onClick={() => {
              if (disabled) return
              inputRef.current?.focus()
              if (!open) setOpen(true)
            }}
          >
            {value.map(item => (
              <span
                key={item}
                className="inline-flex h-6 max-w-48 items-center gap-1 rounded-(--radius-ui-sm) bg-muted pr-0.5 pl-2 text-ui-xs font-medium text-foreground"
              >
                <span className="truncate">{itemLabel(item)}</span>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={removeLabel(itemLabel(item))}
                  className="inline-flex size-5 shrink-0 items-center justify-center rounded-(--radius-ui-sm) text-muted-foreground/70 transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none"
                  onClick={(event) => {
                    event.stopPropagation()
                    toggle(item)
                    inputRef.current?.focus()
                  }}
                >
                  <XIcon className="size-3" aria-hidden />
                </button>
              </span>
            ))}
            <Input
              ref={inputRef}
              id={id}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={open}
              aria-controls={open ? listId : undefined}
              value={draft}
              disabled={disabled}
              onChange={(event) => {
                setDraft(event.target.value)
                if (!open) setOpen(true)
              }}
              onFocus={() => setOpen(true)}
              onPointerDown={(event) => {
                if (open || disabled) return
                event.preventDefault()
                inputRef.current?.focus()
                setOpen(true)
              }}
              onKeyDown={onKeyDown}
              placeholder={atLimit ? limitText(max) : placeholder}
              className="h-6 min-w-20 flex-1 border-0 bg-transparent px-1 text-ui-sm shadow-none focus-visible:ring-0"
            />
            <button
              type="button"
              tabIndex={-1}
              disabled={disabled}
              aria-label={open ? collapseLabel : expandLabel}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-(--radius-ui-sm) text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none"
              onClick={(event) => {
                event.stopPropagation()
                handleOpenChange(!open)
                if (!open) inputRef.current?.focus()
              }}
            >
              <ChevronsUpDownIcon className="size-3.5" aria-hidden />
            </button>
          </div>
        </PopoverAnchor>
        <PopoverContent
          className="w-(--radix-popover-anchor-width) min-w-64 p-0"
          align="start"
          onOpenAutoFocus={event => event.preventDefault()}
        >
          <Command shouldFilter={false}>
            <CommandList id={listId}>
              <CommandEmpty>{emptyText}</CommandEmpty>
              <CommandGroup>
                {clearLabel !== undefined && (
                  <CommandItem
                    value="__clear__"
                    data-checked={value.length === 0}
                    onSelect={() => onChange([])}
                  >
                    <span className="truncate">{clearLabel}</span>
                  </CommandItem>
                )}
                {visible.map(item => {
                  const checked = value.includes(item)
                  const description = itemDescription?.(item)
                  return (
                    <CommandItem
                      key={item}
                      value={item}
                      data-checked={checked}
                      onSelect={() => toggle(item)}
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{itemLabel(item)}</span>
                        {description !== undefined && description !== null && (
                          <span className="truncate text-ui-2xs text-muted-foreground">
                            {description}
                          </span>
                        )}
                      </span>
                    </CommandItem>
                  )
                })}
                {hiddenCount > 0 && (
                  <div className="px-2 py-1.5 text-ui-2xs text-muted-foreground">
                    {overflowText(hiddenCount)}
                  </div>
                )}
              </CommandGroup>
              {canCreate && createLabel !== undefined && (
                <CommandGroup>
                  <CommandItem value={`__create__${draft}`} onSelect={() => { void createAndAdd(draft) }}>
                    <PlusIcon className="size-3.5 shrink-0" aria-hidden />
                    <span className="truncate">{createLabel(draft.trim())}</span>
                  </CommandItem>
                </CommandGroup>
              )}
            </CommandList>
          </Command>
          {(summaryText !== undefined || doneText !== undefined) && (
            <div className="flex items-center justify-between border-t p-2">
              <span className="text-ui-2xs text-muted-foreground">
                {summaryText?.(value.length)}
              </span>
              {doneText !== undefined && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => handleOpenChange(false)}
                >
                  {doneText}
                </Button>
              )}
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  )
}
