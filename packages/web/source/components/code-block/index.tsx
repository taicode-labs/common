import { useMemo, type ComponentProps } from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { splitTokensByLine, tokenizeCode } from './highlight.js'

import type { CodeLanguage, CodeToken } from './highlight.js'

export type { CodeLanguage, CodeToken } from './highlight.js'
export { splitTokensByLine, tokenizeCode } from './highlight.js'

const TOKEN_CLASS: Record<CodeToken['kind'], string> = {
  plain: '',
  keyword: 'text-[var(--cf-violet)]',
  string: 'text-[var(--cf-success)]',
  number: 'text-[var(--cf-warning)]',
  comment: 'text-muted-foreground italic',
  function: 'text-[var(--cf-info)]',
  type: 'text-[var(--cf-teal)]',
}

export interface CodeBlockProps {
  readonly code: string
  readonly language?: CodeLanguage
  readonly showLineNumbers?: boolean
  readonly className?: string
}

export type CodeSurfaceProps = ComponentProps<'pre'>

/**
 * 代码 / 正文的只读表面。
 *
 * 与 `CodeBlock` 共用同一套灰面、圆角、等宽字体和换行规则；需要在文本里叠加
 * 搜索高亮等自定义节点时用它包住内容，避免业务页面自己重画一层 `<pre>`。
 */
export function CodeSurface(props: CodeSurfaceProps) {
  const { className, ...rest } = props
  return (
    <pre
      className={mergeClassNames(
        'overflow-auto rounded-(--radius-ui-md) bg-(--cf-surface-recessed) px-3 py-2.5 font-mono text-ui-xs leading-5 whitespace-pre-wrap break-all text-muted-foreground',
        className,
      )}
      {...rest}
    />
  )
}

/**
 * 只读代码块：轻量高亮、可横向 / 纵向滚动、可选行号。
 *
 * 调用方通过父级高度决定可滚动区域；组件内部始终保留 `min-h-0`，
 * 避免在 flex / dialog 布局里被内容撑破。
 */
export function CodeBlock(props: CodeBlockProps) {
  const { code, language = 'text', showLineNumbers = false, className } = props
  const lines = useMemo(() => splitTokensByLine(tokenizeCode(code, language)), [code, language])

  return (
    <div className={mergeClassNames('min-h-0 overflow-auto', className)}>
      <div className="flex w-max min-w-full items-stretch">
        {showLineNumbers && (
          <div
            aria-hidden="true"
            className="sticky left-0 z-10 shrink-0 select-none border-r border-(--cf-line-overlay) bg-(--cf-surface-recessed) px-3 py-3 text-right font-mono text-ui-sm leading-5 text-muted-foreground/60"
          >
            {lines.map((_, lineIndex) => (
              <div key={lineIndex}>{lineIndex + 1}</div>
            ))}
          </div>
        )}
        <pre className="min-w-0 flex-1 px-4 py-3 font-mono text-ui-sm leading-5 text-foreground/90 [tab-size:2]">
          <code>
            {lines.map((line, lineIndex) => (
              <div key={lineIndex} className="whitespace-pre">
                {line.length === 0
                  ? '\u200b'
                  : line.map((token, tokenIndex) => (
                    <span key={tokenIndex} className={TOKEN_CLASS[token.kind]}>{token.value}</span>
                  ))}
              </div>
            ))}
          </code>
        </pre>
      </div>
    </div>
  )
}
