export type CodeLanguage = 'typescript' | 'go' | 'json' | 'text'

type TokenKind = 'plain' | 'keyword' | 'string' | 'number' | 'comment' | 'function' | 'type'

export interface CodeToken {
  readonly kind: TokenKind
  readonly value: string
}

const KEYWORDS: Record<CodeLanguage, ReadonlySet<string>> = {
  typescript: new Set([
    'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue',
    'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally',
    'for', 'from', 'function', 'if', 'implements', 'import', 'in', 'instanceof',
    'interface', 'let', 'new', 'null', 'of', 'return', 'static', 'super', 'switch',
    'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'var', 'void',
    'while', 'yield',
  ]),
  go: new Set([
    'break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else',
    'fallthrough', 'for', 'func', 'go', 'goto', 'if', 'import', 'interface', 'map',
    'package', 'range', 'return', 'select', 'struct', 'switch', 'type', 'var',
  ]),
  json: new Set(['true', 'false', 'null']),
  text: new Set(),
}

const IDENTIFIER_START = /[A-Za-z_$]/
const IDENTIFIER_PART = /[\w$]/
const NUMBER_PART = /[\w.]/

function isIdentifierStart(value: string): boolean {
  return IDENTIFIER_START.test(value)
}

function isIdentifierPart(value: string): boolean {
  return IDENTIFIER_PART.test(value)
}

/**
 * 轻量语法高亮：只识别代码块里真正影响阅读的词法单元。
 * 不追求完整语法解析，避免为一个预览组件引入大型高亮依赖。
 */
export function tokenizeCode(code: string, language: CodeLanguage): CodeToken[] {
  const keywords = KEYWORDS[language]
  const tokens: CodeToken[] = []
  let plain = ''
  let index = 0

  const flushPlain = (): void => {
    if (plain.length === 0) return
    tokens.push({ kind: 'plain', value: plain })
    plain = ''
  }

  const push = (kind: TokenKind, value: string): void => {
    flushPlain()
    tokens.push({ kind, value })
  }

  while (index < code.length) {
    const current = code[index] ?? ''
    const next = code[index + 1] ?? ''

    if (current === '/' && next === '/') {
      const end = code.indexOf('\n', index)
      const stop = end === -1 ? code.length : end
      push('comment', code.slice(index, stop))
      index = stop
      continue
    }

    if (current === '/' && next === '*') {
      const end = code.indexOf('*/', index + 2)
      const stop = end === -1 ? code.length : end + 2
      push('comment', code.slice(index, stop))
      index = stop
      continue
    }

    if (current === '"' || current === '\'' || current === '`') {
      const quote = current
      let stop = index + 1
      while (stop < code.length) {
        const char = code[stop]
        if (char === '\\') {
          stop += 2
          continue
        }
        if (char === quote) {
          stop += 1
          break
        }
        stop += 1
      }
      push('string', code.slice(index, stop))
      index = stop
      continue
    }

    if (/[0-9]/.test(current)) {
      let stop = index + 1
      while (stop < code.length && NUMBER_PART.test(code[stop] ?? '')) stop += 1
      push('number', code.slice(index, stop))
      index = stop
      continue
    }

    if (isIdentifierStart(current)) {
      let stop = index + 1
      while (stop < code.length && isIdentifierPart(code[stop] ?? '')) stop += 1
      const word = code.slice(index, stop)

      let lookahead = stop
      while (lookahead < code.length && /\s/.test(code[lookahead] ?? '')) lookahead += 1
      const followedByCall = code[lookahead] === '('

      if (keywords.has(word)) push('keyword', word)
      else if (followedByCall) push('function', word)
      else if (/^[A-Z]/.test(word)) push('type', word)
      else plain += word

      index = stop
      continue
    }

    plain += current
    index += 1
  }

  flushPlain()
  return tokens
}

/** 按行切分 token，换行符本身不进入渲染，行号由调用方补齐。 */
export function splitTokensByLine(tokens: readonly CodeToken[]): CodeToken[][] {
  const lines: CodeToken[][] = [[]]

  for (const token of tokens) {
    const segments = token.value.split('\n')
    segments.forEach((segment, segmentIndex) => {
      if (segmentIndex > 0) lines.push([])
      if (segment.length === 0) return
      const line = lines[lines.length - 1]
      if (!line) return
      line.push({ kind: token.kind, value: segment })
    })
  }

  return lines
}
