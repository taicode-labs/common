"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { SearchXIcon } from 'lucide-react'

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '../../ui/command.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

import type { CommandPaletteAction } from './types.js'

interface CommandPaletteContextValue {
  readonly isOpen: boolean
  open(): void
  close(): void
  toggle(): void
  register(id: string, commands: readonly CommandPaletteAction[]): void
  unregister(id: string): void
}

interface RegisteredCommands {
  readonly commands: readonly CommandPaletteAction[]
  readonly signature: string
}

const CommandPaletteContext = createContext<CommandPaletteContextValue | null>(null)

function signatureOf(commands: readonly CommandPaletteAction[]): string {
  return commands
    .map((command) => [
      command.id,
      command.title,
      command.description ?? '',
      command.group,
      command.shortcut ?? '',
      command.disabled === true ? '1' : '0',
      command.keywords?.join('\u001f') ?? '',
    ].join('\u001e'))
    .join('\u001d')
}

export interface CommandPaletteProviderProps {
  children: ReactNode
  /** 应用级命令，例如所有一级页面导航 */
  commands?: readonly CommandPaletteAction[]
  title?: string
  description?: string
  placeholder?: string
  emptyText?: string
  hint?: string
}

/**
 * 命令面板运行时。
 *
 * 页面通过 `useRegisterCommands` 注册自己的动作；应用壳通过 `commands`
 * 注入全局导航。两类命令最终合并成一个可搜索列表。
 */
export function CommandPaletteProvider(props: CommandPaletteProviderProps): ReactNode {
  const {
    children,
    commands = [],
    title = '命令搜索',
    description = '搜索页面或执行当前页面的操作',
    placeholder = '搜索页面和操作...',
    emptyText = '没有找到匹配的页面或操作',
    hint = '↑↓ 选择 · Enter 打开 · Esc 关闭',
  } = props

  const [isOpen, setIsOpen] = useState(false)
  const [registryVersion, setRegistryVersion] = useState(0)
  const registryRef = useRef(new Map<string, RegisteredCommands>())

  const open = useCallback(() => { setIsOpen(true) }, [])
  const close = useCallback(() => { setIsOpen(false) }, [])
  const toggle = useCallback(() => { setIsOpen((current) => !current) }, [])

  const register = useCallback((id: string, registered: readonly CommandPaletteAction[]) => {
    const signature = signatureOf(registered)
    const previous = registryRef.current.get(id)
    registryRef.current.set(id, { commands: registered, signature })
    // 每个渲染都可能产生新闭包；只有可见内容变化时才触发面板重渲染。
    if (previous?.signature !== signature) {
      setRegistryVersion((version) => version + 1)
    }
  }, [])

  const unregister = useCallback((id: string) => {
    if (!registryRef.current.delete(id)) return
    setRegistryVersion((version) => version + 1)
  }, [])

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLocaleLowerCase() !== 'k') return
      event.preventDefault()
      setIsOpen((current) => !current)
    }

    window.addEventListener('keydown', handleShortcut)
    return () => { window.removeEventListener('keydown', handleShortcut) }
  }, [])

  const allCommands = useMemo(() => {
    const merged = new Map<string, CommandPaletteAction>()
    for (const command of commands) merged.set(command.id, command)
    for (const registration of registryRef.current.values()) {
      for (const command of registration.commands) merged.set(command.id, command)
    }
    return Array.from(merged.values())
    // registryVersion 是注册表内容变化的显式版本号。
  }, [commands, registryVersion])

  const groups = useMemo(() => {
    const grouped = new Map<string, CommandPaletteAction[]>()
    for (const command of allCommands) {
      const items = grouped.get(command.group)
      if (items === undefined) grouped.set(command.group, [command])
      else items.push(command)
    }
    return Array.from(grouped.entries())
  }, [allCommands])

  const execute = (command: CommandPaletteAction): void => {
    if (command.disabled === true) return
    setIsOpen(false)
    // 等当前弹层先完成关闭，再打开页面动作自己的 Dialog，避免焦点恢复互相抢占。
    window.setTimeout(() => {
      void Promise.resolve(command.run()).catch((error: unknown) => {
        console.error('[command-palette] command failed', error)
      })
    }, 0)
  }

  const contextValue = useMemo<CommandPaletteContextValue>(() => ({
    isOpen,
    open,
    close,
    toggle,
    register,
    unregister,
  }), [close, isOpen, open, register, toggle, unregister])

  return (
    <CommandPaletteContext.Provider value={contextValue}>
      {children}
      <CommandDialog
        open={isOpen}
        onOpenChange={setIsOpen}
        title={title}
        description={description}
        className="top-[12vh] bottom-auto left-1/2 w-[calc(100%-2rem)] max-w-[42rem] -translate-x-1/2 sm:top-[12vh] sm:max-w-[42rem]"
      >
        <Command loop className="rounded-none! bg-transparent! p-0!">
          <CommandInput placeholder={placeholder} aria-label={placeholder} />
          <CommandList className="max-h-[min(56vh,28rem)] px-2 py-2">
            <CommandEmpty className="flex flex-col items-center gap-2 px-4 py-8 text-ui-md text-muted-foreground">
              <SearchXIcon className="size-4" aria-hidden="true" />
              <span>{emptyText}</span>
            </CommandEmpty>
            {groups.map(([group, items]) => (
              <CommandGroup
                key={group}
                heading={group}
                className="p-0! [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-ui-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {items.map((command) => (
                  <CommandItem
                    key={command.id}
                    value={[
                      command.title,
                      command.description ?? '',
                      command.group,
                      ...(command.keywords ?? []),
                    ].join(' ')}
                    disabled={command.disabled}
                    onSelect={() => { execute(command) }}
                    className={mergeClassNames(
                      'group h-(--control-md) gap-2 rounded-(--radius-ui-md) px-2 py-1.5 text-ui-md',
                      'data-selected:bg-(--cf-surface-recessed)',
                    )}
                  >
                    {command.icon === undefined ? null : (
                      <command.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{command.title}</span>
                    {command.shortcut === undefined ? null : (
                      <CommandShortcut>{command.shortcut}</CommandShortcut>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
          <div className="flex h-(--control-sm) shrink-0 items-center border-t border-border px-3 text-ui-xs text-muted-foreground">
            {hint}
          </div>
        </Command>
      </CommandDialog>
    </CommandPaletteContext.Provider>
  )
}

function useCommandPaletteContext(): CommandPaletteContextValue {
  const context = useContext(CommandPaletteContext)
  if (context === null) {
    throw new Error('useCommandPalette must be used within CommandPaletteProvider')
  }
  return context
}

/** 打开 / 关闭命令面板。侧栏的快速搜索按钮也通过它触发。 */
export function useCommandPalette(): Pick<CommandPaletteContextValue, 'isOpen' | 'open' | 'close' | 'toggle'> {
  const { isOpen, open, close, toggle } = useCommandPaletteContext()
  return { isOpen, open, close, toggle }
}

/**
 * 注册当前页面的动作。
 *
 * 调用方通常在页面顶层调用一次；数组内容变化时会自动刷新面板，卸载时自动清理。
 */
export function useRegisterCommands(commands: readonly CommandPaletteAction[]): void {
  const { register, unregister } = useCommandPaletteContext()
  const registrationId = useId()

  useEffect(() => {
    register(registrationId, commands)
    return () => { unregister(registrationId) }
  }, [commands, register, registrationId, unregister])
}
