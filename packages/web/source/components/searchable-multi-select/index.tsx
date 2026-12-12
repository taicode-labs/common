import type { KeyboardEvent, ReactNode } from 'react'
import { useCallback, useId, useMemo, useState } from 'react'
import { PlusIcon, XIcon } from 'lucide-react'

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from '../../ui/command.js'
import { Input } from '../../ui/input.js'
import { Badge } from '../../ui/badge.js'
import { Button } from '../../ui/button.js'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../../ui/popover.js'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip.js'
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
  /** 候选项与 chip 的补充说明，走统一的 tooltip */
  itemDescription?: (item: string) => string | undefined
  /** 最多渲染多少条匹配项 */
  maxVisibleOptions?: number
  className?: string
}

/**
 * 可搜索多选器
 *
 * 输入框既承担搜索也承担新增：用户发现字典里没有想要的词时，可以在原地输入并回车
 * 创建，不需要跳去另一个页面再回来。已选项以 chip 形式排在输入框下方，可单独移除。
 *
 * 业务只负责提供字典、说明和创建接口，Popover / Command / chip 的表面与交互都由这里统一。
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
    itemDescription,
    maxVisibleOptions = 50,
    className,
  } = props

  const listId = useId()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')

  const search = useMemo(
    () => createFuzzySearch(options.map(name => ({ item: name, text: name }))),
    [options],
  )
  const matched = useMemo(
    () => draft.trim() === '' ? [...options] : search(draft),
    [draft, options, search],
  )
  const visible = matched.slice(0, maxVisibleOptions)
  const hiddenCount = matched.length - visible.length
  const atLimit = value.length >= max

  const add = useCallback((name: string) => {
    const trimmed = name.trim()
    if (trimmed === '' || value.includes(trimmed) || value.length >= max) return
    onChange([...value, trimmed])
    setDraft('')
  }, [max, onChange, value])

  const createAndAdd = useCallback(async (name: string) => {
    const trimmed = name.trim()
    if (trimmed === '' || onCreate === undefined) return
    await onCreate(trimmed)
    add(trimmed)
  }, [add, onCreate])

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.key !== 'Enter') return
    const trimmed = draft.trim()
    if (trimmed === '') return
    event.preventDefault()
    if (options.includes(trimmed)) {
      add(trimmed)
      return
    }
    if (matched.length === 1) {
      add(matched[0])
      return
    }
    if (onCreate !== undefined) void createAndAdd(trimmed)
  }, [add, createAndAdd, draft, matched, onCreate, options])

  const canCreate = draft.trim() !== ''
    && onCreate !== undefined
    && !options.includes(draft.trim())
    && !value.includes(draft.trim())

  return (
    <div className={mergeClassNames('space-y-1.5', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <div className="relative">
            <PlusIcon
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id={id}
              role="combobox"
              aria-expanded={open}
              aria-controls={open ? listId : undefined}
              value={draft}
              disabled={disabled || atLimit}
              onChange={event => {
                setDraft(event.target.value)
                if (!open) setOpen(true)
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={onKeyDown}
              placeholder={atLimit ? limitText(max) : placeholder}
              className="pl-8"
            />
          </div>
        </PopoverTrigger>
        <PopoverContent
          className="w-[var(--radix-popover-trigger-width)] min-w-64 p-0"
          align="start"
          onOpenAutoFocus={event => event.preventDefault()}
        >
          <Command shouldFilter={false}>
            <CommandList id={listId}>
              <CommandEmpty>{emptyText}</CommandEmpty>
              <CommandGroup>
                {visible.map(name => {
                  const checked = value.includes(name)
                  const description = itemDescription?.(name)
                  return (
                    <CommandItem
                      key={name}
                      value={name}
                      data-checked={checked}
                      onSelect={() => add(name)}
                    >
                      <span className="truncate">{name}</span>
                      {description !== undefined && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="ml-auto shrink-0 text-ui-2xs text-muted-foreground underline decoration-dotted">
                              ?
                            </span>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-64 text-pretty whitespace-normal leading-relaxed">
                            {description}
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </CommandItem>
                  )
                })}
                {hiddenCount > 0 && (
                  <div className="px-2 py-1.5 text-ui-2xs text-muted-foreground">
                    {`还有 ${hiddenCount} 项，请继续输入`}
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
        </PopoverContent>
      </Popover>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {value.map(name => {
            const description = itemDescription?.(name)
            const chip = (
              <Badge key={name} variant="secondary" className="gap-1 pr-1 text-ui-xs font-normal">
                {name}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={disabled}
                  aria-label={`移除 ${name}`}
                  className="text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                  onClick={() => onChange(value.filter(item => item !== name))}
                >
                  <XIcon className="size-3" />
                </Button>
              </Badge>
            )
            if (description === undefined) return chip
            return (
              <Tooltip key={name}>
                <TooltipTrigger asChild>{chip}</TooltipTrigger>
                <TooltipContent className="max-w-64 text-pretty whitespace-normal leading-relaxed">
                  {description}
                </TooltipContent>
              </Tooltip>
            )
          })}
        </div>
      )}
    </div>
  )
}
