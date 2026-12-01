import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  AlertCircleIcon,
  BracesIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  ListTreeIcon,
  WandSparklesIcon,
} from 'lucide-react'

import { Button } from '../../ui/button.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface JsonViewProps {
  value?: unknown
  onChange?: (value: unknown) => void
  /** 源码文本变化（包含非法 JSON 的中间态），供需要自行校验的调用方使用 */
  onTextChange?: (text: string) => void
  readonly?: boolean
  className?: string
  minHeight?: number
}

type JsonMode = 'tree' | 'code'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isContainer(value: unknown): value is Record<string, unknown> | unknown[] {
  return typeof value === 'object' && value !== null
}

function toText(value: unknown): string {
  try {
    return JSON.stringify(value ?? null, null, 2)
  } catch {
    return 'null'
  }
}

function primitiveClass(value: unknown): string {
  if (value === null) return 'text-muted-foreground'
  if (typeof value === 'number') return 'text-[var(--cf-primary)]'
  if (typeof value === 'boolean') return 'text-[var(--cf-warning)]'
  return 'text-[var(--cf-success)]'
}

function defaultExpanded(value: unknown): Set<string> {
  const expanded = new Set<string>([''])
  if (!isRecord(value)) return expanded
  for (const key of Object.keys(value)) {
    if (isRecord(value[key])) expanded.add(`/${key}`)
  }
  return expanded
}

interface JsonTreeProps {
  value: unknown
  expanded: Set<string>
  onToggle: (path: string) => void
}

function JsonTree(props: JsonTreeProps) {
  const { value, expanded, onToggle } = props
  return (
    <div className="px-2 py-1.5 font-mono text-ui-xs leading-5">
      <JsonNode name={null} path="" value={value} depth={0} expanded={expanded} onToggle={onToggle} />
    </div>
  )
}

interface JsonNodeProps {
  name: string | null
  path: string
  value: unknown
  depth: number
  expanded: Set<string>
  onToggle: (path: string) => void
}

function JsonNode(props: JsonNodeProps) {
  const { name, path, value, depth, expanded, onToggle } = props
  const container = isContainer(value)
  const open = expanded.has(path)
  const entries: Array<[string, unknown]> = Array.isArray(value)
    ? value.map((item, index) => [String(index), item])
    : isRecord(value)
      ? Object.entries(value)
      : []
  const isArray = Array.isArray(value)

  return (
    <div>
      <div
        className="group flex items-start rounded-(--radius-ui-xs) py-px pr-1 hover:bg-muted/50"
        style={{ paddingLeft: depth * 14 }}
      >
        {container ? (
          <button
            type="button"
            className="mr-0.5 mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={open ? 'Collapse' : 'Expand'}
            aria-expanded={open}
            onClick={() => onToggle(path)}
          >
            {open
              ? <ChevronDownIcon className="size-3" aria-hidden="true" />
              : <ChevronRightIcon className="size-3" aria-hidden="true" />}
          </button>
        ) : (
          <span className="mr-0.5 inline-block size-4 shrink-0" aria-hidden="true" />
        )}

        {name !== null && (
          <>
            <span className="shrink-0 text-foreground/75">{name}</span>
            <span className="mr-1 shrink-0 text-muted-foreground/60">:</span>
          </>
        )}

        {container ? (
          <span className="min-w-0 truncate text-muted-foreground/70">
            {isArray ? `[${entries.length}]` : `{${entries.length}}`}
            {!open && entries.length > 0 && (
              <span className="ml-1 text-muted-foreground/40">
                {isArray ? '[…]' : '{…}'}
              </span>
            )}
          </span>
        ) : (
          <span className={mergeClassNames('min-w-0 break-all', primitiveClass(value))}>
            {JSON.stringify(value)}
          </span>
        )}
      </div>

      {container && open && entries.map(([childName, childValue]) => (
        <JsonNode
          key={`${path}/${childName}`}
          name={childName}
          path={`${path}/${childName}`}
          value={childValue}
          depth={depth + 1}
          expanded={expanded}
          onToggle={onToggle}
        />
      ))}
    </div>
  )
}

function highlightJsonLine(line: string): ReactNode[] {
  const tokenPattern = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g
  const nodes: ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = tokenPattern.exec(line)) !== null) {
    if (match.index > lastIndex) nodes.push(line.slice(lastIndex, match.index))

    const [token, stringToken, colon, numberToken, literalToken] = match
    if (stringToken !== undefined) {
      const isKey = colon !== undefined
      nodes.push(
        <span key={key++} className={isKey ? 'text-foreground/80' : 'text-[var(--cf-success)]'}>
          {stringToken}
        </span>,
      )
      if (colon !== undefined) nodes.push(colon)
    } else if (numberToken !== undefined) {
      nodes.push(<span key={key++} className="text-[var(--cf-primary)]">{token}</span>)
    } else if (literalToken !== undefined) {
      nodes.push(<span key={key++} className="text-[var(--cf-warning)]">{token}</span>)
    }

    lastIndex = match.index + token.length
  }

  if (lastIndex < line.length) nodes.push(line.slice(lastIndex))
  return nodes
}

function CodeBlock(props: { text: string }) {
  const lines = props.text.split('\n')
  return (
    <div className="min-w-full py-1.5 font-mono text-ui-xs leading-5">
      {lines.map((line, index) => (
        <div key={index} className="flex px-1 hover:bg-muted/40">
          <span className="w-9 shrink-0 select-none pr-3 text-right text-ui-2xs tabular-nums text-muted-foreground/35">
            {index + 1}
          </span>
          <span className="whitespace-pre text-foreground/85">{highlightJsonLine(line)}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * 统一的 JSON 面板（只读查看 / 可编辑源码）。
 *
 * 默认让人先看懂结构，而不是一上来面对裸代码编辑器：
 * - 结构模式：可折叠树、类型着色、节点数量摘要
 * - 源码模式：行号 + 语法着色；可编辑时提供格式化与有效性提示
 */
export function JsonView(props: JsonViewProps) {
  const { value, onChange, onTextChange, readonly = false, className, minHeight = 160 } = props
  const editable = !readonly && typeof onChange === 'function'
  const [mode, setMode] = useState<JsonMode>(readonly ? 'tree' : 'code')
  const [expanded, setExpanded] = useState<Set<string>>(() => defaultExpanded(value))
  const [text, setText] = useState(() => toText(value))
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [focused, setFocused] = useState(false)

  const valueText = useMemo(() => toText(value), [value])

  useEffect(() => {
    setExpanded(defaultExpanded(value))
    // 以序列化文本为边界：父组件每次渲染都新建对象时，不应重置用户的折叠状态
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueText])

  useEffect(() => {
    if (!focused) setText(valueText)
  }, [valueText, focused])

  const toggle = (path: string) => {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const allExpanded = useMemo(() => {
    const paths = new Set<string>()
    const walk = (node: unknown, path: string) => {
      if (!isContainer(node)) return
      paths.add(path)
      for (const [key, child] of Object.entries(node)) walk(child, `${path}/${key}`)
    }
    walk(value, '')
    return paths
  }, [value])

  const toggleAll = () => {
    setExpanded(current => current.size >= allExpanded.size ? new Set() : allExpanded)
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(valueText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch {
      setCopied(false)
    }
  }

  const handleCodeChange = (nextText: string) => {
    setText(nextText)
    onTextChange?.(nextText)
    if (nextText.trim() === '') {
      setError('JSON 不能为空')
      return
    }
    try {
      const parsed = JSON.parse(nextText)
      setError(null)
      onChange?.(parsed)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'JSON 格式不正确')
    }
  }

  const handleFormat = () => {
    try {
      const parsed = JSON.parse(text)
      const next = JSON.stringify(parsed, null, 2)
      setText(next)
      onTextChange?.(next)
      setError(null)
      onChange?.(parsed)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'JSON 格式不正确')
    }
  }

  return (
    <div
      className={mergeClassNames(
        'flex min-h-0 flex-col overflow-hidden rounded-(--radius-ui-md) bg-card text-ui-xs ring-1 ring-(--cf-line-overlay)',
        className,
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/70 px-2 py-1.5">
        <div className="inline-flex items-center rounded-(--radius-ui-sm) bg-(--cf-surface-recessed) p-0.5">
          <button
            type="button"
            className={mergeClassNames(
              'inline-flex items-center gap-1 rounded-(--radius-ui-xs) px-2 py-1 text-ui-2xs font-medium transition-colors',
              mode === 'tree' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setMode('tree')}
          >
            <ListTreeIcon className="size-3" aria-hidden="true" />
            结构
          </button>
          <button
            type="button"
            className={mergeClassNames(
              'inline-flex items-center gap-1 rounded-(--radius-ui-xs) px-2 py-1 text-ui-2xs font-medium transition-colors',
              mode === 'code' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setMode('code')}
          >
            <BracesIcon className="size-3" aria-hidden="true" />
            JSON
          </button>
        </div>

        <div className="flex items-center gap-1">
          {mode === 'tree' && (
            <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-ui-2xs text-muted-foreground" onClick={toggleAll}>
              {expanded.size >= allExpanded.size ? '收起全部' : '展开全部'}
            </Button>
          )}
          {mode === 'code' && editable && (
            <Button type="button" variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-ui-2xs text-muted-foreground" onClick={handleFormat}>
              <WandSparklesIcon className="size-3" aria-hidden="true" />
              格式化
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-ui-2xs text-muted-foreground" onClick={() => { void handleCopy() }}>
            {copied
              ? <CheckIcon className="size-3 text-[var(--cf-success)]" aria-hidden="true" />
              : <CopyIcon className="size-3" aria-hidden="true" />}
            {copied ? '已复制' : '复制'}
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto" style={{ minHeight }}>
        {mode === 'tree'
          ? <JsonTree value={value ?? null} expanded={expanded} onToggle={toggle} />
          : editable
            ? (
              <textarea
                className="block h-full min-h-full w-full resize-none bg-transparent px-3 py-2 font-mono text-ui-xs leading-5 text-foreground outline-none"
                style={{ minHeight }}
                spellCheck={false}
                value={text}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onChange={(event) => handleCodeChange(event.target.value)}
              />
            )
            : <CodeBlock text={valueText} />}
      </div>

      {mode === 'code' && editable && (
        <div className="flex shrink-0 items-center gap-1.5 border-t border-border/70 px-3 py-1 text-ui-2xs text-muted-foreground">
          {error ? (
            <>
              <AlertCircleIcon className="size-3 text-[var(--cf-danger)]" aria-hidden="true" />
              <span className="min-w-0 truncate text-[var(--cf-danger)]">{error}</span>
            </>
          ) : (
            <>
              <CheckIcon className="size-3 text-[var(--cf-success)]" aria-hidden="true" />
              <span>JSON 有效</span>
              <span className="ml-auto tabular-nums">{valueText.length} 字符</span>
            </>
          )}
        </div>
      )}
    </div>
  )
}
