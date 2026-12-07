import { useMemo, useState } from 'react'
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
import CodeMirror, {
  EditorSelection,
  EditorState,
  EditorView,
  keymap,
} from '@uiw/react-codemirror'
import { json } from '@codemirror/lang-json'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'

import { Button } from '../../ui/button.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

const messages = {
  'zh-CN': {
    tree: '结构',
    code: 'JSON',
    expand_all: '展开全部',
    collapse_all: '收起全部',
    format: '格式化',
    copy: '复制',
    copied: '已复制',
    valid: 'JSON 有效',
    invalid_empty: 'JSON 不能为空',
    invalid_format: 'JSON 格式不正确',
    char_count: '{count} 字符',
    collapse: '收起',
    expand: '展开',
  },
  'en-US': {
    tree: 'Tree',
    code: 'JSON',
    expand_all: 'Expand all',
    collapse_all: 'Collapse all',
    format: 'Format',
    copy: 'Copy',
    copied: 'Copied',
    valid: 'Valid JSON',
    invalid_empty: 'JSON cannot be empty',
    invalid_format: 'Invalid JSON',
    char_count: '{count} chars',
    collapse: 'Collapse',
    expand: 'Expand',
  },
} as const

export interface JsonViewProps {
  value?: unknown
  onChange?: (value: unknown) => void
  /** 当前源码是否为合法 JSON；可编辑模式下用于阻止调用方提交无效中间态 */
  onValidityChange?: (valid: boolean) => void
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
  const t = useTranslate(messages)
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
            aria-label={open ? t('collapse') : t('expand')}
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

const jsonEditorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    color: 'var(--foreground)',
    fontSize: 'var(--text-ui-xs, 12px)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-content': {
    caretColor: 'var(--foreground)',
    fontFamily: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace)',
    padding: '8px 0',
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    borderRight: '1px solid var(--border)',
    color: 'color-mix(in srgb, var(--muted-foreground) 45%, transparent)',
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--muted) 45%, transparent)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
  },
  '.cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--primary) 18%, transparent) !important',
  },
  '.cm-scroller': {
    overflow: 'auto',
  },
})

function selectNextOccurrence(view: EditorView): boolean {
  const { state } = view
  let ranges = [...state.selection.ranges]
  let primary = state.selection.main

  if (primary.empty) {
    const word = state.wordAt(primary.head)
    if (!word) return false
    primary = EditorSelection.range(word.from, word.to)
    ranges = [primary]
  }

  const selectedText = state.sliceDoc(primary.from, primary.to)
  if (!selectedText) return false

  const occupied = new Set(ranges.map(range => `${range.from}:${range.to}`))
  const searchStart = ranges.reduce((last, range) => Math.max(last, range.to), 0)
  const documentText = state.doc.toString()
  let nextFrom = documentText.indexOf(selectedText, searchStart)
  if (nextFrom < 0) nextFrom = state.sliceDoc(0, searchStart).indexOf(selectedText)
  if (nextFrom < 0) return false

  const nextRange = EditorSelection.range(nextFrom, nextFrom + selectedText.length)
  if (occupied.has(`${nextRange.from}:${nextRange.to}`)) return false

  view.dispatch({
    selection: EditorSelection.create([...ranges, nextRange], ranges.length),
    scrollIntoView: true,
    userEvent: 'select',
  })
  return true
}

const multiSelectionExtension = [
  EditorState.allowMultipleSelections.of(true),
  keymap.of([
    { key: 'Mod-d', run: selectNextOccurrence },
  ]),
]

/** 跟随主题变量的 JSON 语法高亮，避免默认亮色主题在深色弹窗里白底红字 */
const jsonHighlightStyle = HighlightStyle.define([
  { tag: tags.propertyName, color: 'var(--foreground)' },
  { tag: tags.string, color: 'var(--cf-success)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--cf-primary)' },
  { tag: [tags.brace, tags.squareBracket, tags.punctuation, tags.separator], color: 'var(--muted-foreground)' },
])

/**
 * 统一的 JSON 面板（只读查看 / 可编辑源码）。
 *
 * 默认让人先看懂结构，而不是一上来面对裸代码编辑器：
 * - 结构模式：可折叠树、类型着色、节点数量摘要
 * - 源码模式：行号 + 语法着色；可编辑时提供格式化与有效性提示
 */
export function JsonView(props: JsonViewProps) {
  const {
    value,
    onChange,
    onValidityChange,
    onTextChange,
    readonly = false,
    className,
    minHeight = 160,
  } = props
  const t = useTranslate(messages)
  const editable = !readonly && typeof onChange === 'function'
  const [mode, setMode] = useState<JsonMode>(readonly ? 'tree' : 'code')
  const [expandedState, setExpandedState] = useState(() => ({
    source: toText(value),
    paths: defaultExpanded(value),
  }))
  const [textState, setTextState] = useState(() => ({
    source: toText(value),
    text: toText(value),
  }))
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [focused, setFocused] = useState(false)

  const valueText = useMemo(() => toText(value), [value])
  const expanded = expandedState.source === valueText
    ? expandedState.paths
    : defaultExpanded(value)
  const text = focused ? textState.text : valueText

  const toggle = (path: string) => {
    setExpandedState(() => {
      const next = new Set(expanded)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return { source: valueText, paths: next }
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
  }, [valueText])

  const toggleAll = () => {
    setExpandedState(() => ({
      source: valueText,
      paths: expanded.size >= allExpanded.size ? new Set() : allExpanded,
    }))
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
    setTextState({ source: valueText, text: nextText })
    onTextChange?.(nextText)
    if (nextText.trim() === '') {
      setError(t('invalid_empty'))
      onValidityChange?.(false)
      return
    }
    try {
      const parsed = JSON.parse(nextText)
      setError(null)
      onValidityChange?.(true)
      onChange?.(parsed)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('invalid_format'))
      onValidityChange?.(false)
    }
  }

  const handleFormat = () => {
    try {
      const parsed = JSON.parse(text)
      const next = JSON.stringify(parsed, null, 2)
      setTextState({ source: toText(parsed), text: next })
      onTextChange?.(next)
      setError(null)
      onValidityChange?.(true)
      onChange?.(parsed)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('invalid_format'))
      onValidityChange?.(false)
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
            {t('tree')}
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
            {t('code')}
          </button>
        </div>

        <div className="flex items-center gap-1">
          {mode === 'tree' && (
            <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-ui-2xs text-muted-foreground" onClick={toggleAll}>
              {expanded.size >= allExpanded.size ? t('collapse_all') : t('expand_all')}
            </Button>
          )}
          {mode === 'code' && editable && (
            <Button type="button" variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-ui-2xs text-muted-foreground" onClick={handleFormat}>
              <WandSparklesIcon className="size-3" aria-hidden="true" />
              {t('format')}
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-ui-2xs text-muted-foreground" onClick={() => { void handleCopy() }}>
            {copied
              ? <CheckIcon className="size-3 text-[var(--cf-success)]" aria-hidden="true" />
              : <CopyIcon className="size-3" aria-hidden="true" />}
            {copied ? t('copied') : t('copy')}
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto" style={{ minHeight }}>
        {mode === 'tree'
          ? <JsonTree value={value ?? null} expanded={expanded} onToggle={toggle} />
          : (
            <CodeMirror
              value={editable ? text : valueText}
              height="100%"
              minHeight={`${minHeight}px`}
              editable={editable}
              basicSetup={{
                lineNumbers: true,
                highlightActiveLine: true,
                highlightActiveLineGutter: false,
                foldGutter: false,
                autocompletion: editable,
                bracketMatching: true,
                closeBrackets: editable,
                history: editable,
              }}
              theme="none"
              extensions={[
                json(),
                jsonEditorTheme,
                syntaxHighlighting(jsonHighlightStyle),
                EditorView.lineWrapping,
                multiSelectionExtension,
              ]}
              className="h-full [&_.cm-editor]:h-full [&_.cm-scroller]:h-full"
              onFocus={() => {
                setTextState({ source: valueText, text })
                setFocused(true)
              }}
              onBlur={() => setFocused(false)}
              onChange={(nextText) => {
                if (editable) handleCodeChange(nextText)
              }}
            />
          )}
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
              <span>{t('valid')}</span>
              <span className="ml-auto tabular-nums">{t('char_count', { count: text.length })}</span>
            </>
          )}
        </div>
      )}
    </div>
  )
}
