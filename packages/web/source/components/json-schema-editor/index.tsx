import * as React from 'react'
import {
  AlertCircleIcon,
  BracesIcon,
  CheckCircle2Icon,
  CheckIcon,
  ListTreeIcon,
  Minimize2Icon,
  PlusIcon,
  SparklesIcon,
  Trash2Icon,
} from 'lucide-react'

import { Button } from '../../ui/button.js'
import { Input } from '../../ui/input.js'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js'
import { Textarea } from '../../ui/textarea.js'
import { useTranslate, type Translate } from '../../core/use-translate.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

type JsonSchemaIssue = {
  readonly message: string
  readonly line?: number
  readonly column?: number
}

type JsonSchemaParseResult =
  | { readonly value: Record<string, unknown>; readonly issue: null }
  | { readonly value: null; readonly issue: JsonSchemaIssue }

type EditorMode = 'visual' | 'json'

type SchemaNodeType = 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array'

interface SchemaNode {
  readonly id: string
  readonly name: string
  readonly type: SchemaNodeType
  readonly description: string
  readonly required: boolean
  /** 每行一个枚举值；空字符串表示不限制 */
  readonly enumText: string
  readonly children: SchemaNode[]
  readonly itemType: SchemaNodeType
  readonly itemChildren: SchemaNode[]
  /** 数组元素的枚举值，每行一个 */
  readonly itemEnumText: string
  /** 不支持的 items 写法（如 tuple）原样保留 */
  readonly itemRaw: unknown
  /** type / description / properties / required / items 之外的字段原样保留 */
  readonly extra: Record<string, unknown>
}

interface SchemaRoot {
  readonly nodes: SchemaNode[]
  readonly extra: Record<string, unknown>
}

export interface JsonSchemaEditorProps {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly onBlur?: () => void
  readonly id?: string
  readonly name?: string
  readonly disabled?: boolean
  readonly placeholder?: string
  readonly className?: string
  readonly minHeight?: number
  readonly 'aria-describedby'?: string
  readonly 'aria-invalid'?: boolean
}

const messages = {
  'zh-CN': {
    type_string: '字符串',
    type_number: '数字',
    type_integer: '整数',
    type_boolean: '布尔',
    type_object: '对象',
    type_array: '数组',
    error_double_quoted: '属性名必须使用双引号',
    error_unclosed: 'JSON 内容尚未闭合',
    error_missing_comma: '属性值后需要逗号或右花括号',
    error_missing_colon: '属性名后需要冒号',
    error_invalid_character: '存在无法解析的字符',
    error_root_object: 'Schema 根节点必须是一个 JSON 对象（Object）',
    field_name: '字段名',
    delete_field: '删除字段 {name}',
    required: '必填',
    field_description_placeholder: '字段描述（可选）',
    field_description: '字段描述',
    enum: '枚举',
    enum_values: '枚举值',
    enum_placeholder_json: '每行一个 JSON 枚举值',
    enum_placeholder: '每行一个枚举值',
    array_item_type: '数组元素类型',
    item_enum: '元素枚举',
    item_enum_values: '数组元素枚举值',
    item_enum_placeholder: '每行一个元素枚举值',
    add_field: '添加字段',
    format_json: '格式化 JSON',
    format: '格式化',
    compact_json: '压缩 JSON',
    schema_edit_mode: 'Schema 编辑模式',
    visual_edit: '可视化编辑',
    visual_unavailable: 'JSON 有效后才能切换到可视化',
    visual: '可视化',
    fields_summary: '{count} 个字段 · 根节点 Object',
    json_valid: 'JSON 有效 · 根节点 Object',
    chars: '{count} 字符',
    issue_location: '（第 {line} 行，第 {column} 列）',
  },
  'en-US': {
    type_string: 'String',
    type_number: 'Number',
    type_integer: 'Integer',
    type_boolean: 'Boolean',
    type_object: 'Object',
    type_array: 'Array',
    error_double_quoted: 'Property names must use double quotes',
    error_unclosed: 'The JSON document is not closed',
    error_missing_comma: 'Expected a comma or closing brace after the property value',
    error_missing_colon: 'Expected a colon after the property name',
    error_invalid_character: 'The JSON contains an unparseable character',
    error_root_object: 'The Schema root must be a JSON object',
    field_name: 'Field name',
    delete_field: 'Delete field {name}',
    required: 'Required',
    field_description_placeholder: 'Field description (optional)',
    field_description: 'Field description',
    enum: 'Enum',
    enum_values: 'Enum values',
    enum_placeholder_json: 'One JSON enum value per line',
    enum_placeholder: 'One enum value per line',
    array_item_type: 'Array item type',
    item_enum: 'Item enum',
    item_enum_values: 'Array item enum values',
    item_enum_placeholder: 'One item enum value per line',
    add_field: 'Add field',
    format_json: 'Format JSON',
    format: 'Format',
    compact_json: 'Minify JSON',
    schema_edit_mode: 'Schema edit mode',
    visual_edit: 'Visual editor',
    visual_unavailable: 'Switch to the visual editor after the JSON is valid',
    visual: 'Visual',
    fields_summary: '{count} fields · Root Object',
    json_valid: 'Valid JSON · Root Object',
    chars: '{count} characters',
    issue_location: ' (line {line}, column {column})',
  },
} as const

type SchemaEditorMessageKey = keyof typeof messages['zh-CN']
type SchemaEditorTranslate = Translate<SchemaEditorMessageKey>

const translateDefault: SchemaEditorTranslate = (key, params) => {
  const template = messages['zh-CN'][key]
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined ? match : String(value)
  })
}

const NODE_TYPES: ReadonlyArray<{ readonly value: SchemaNodeType; readonly labelKey: SchemaEditorMessageKey }> = [
  { value: 'string', labelKey: 'type_string' },
  { value: 'number', labelKey: 'type_number' },
  { value: 'integer', labelKey: 'type_integer' },
  { value: 'boolean', labelKey: 'type_boolean' },
  { value: 'object', labelKey: 'type_object' },
  { value: 'array', labelKey: 'type_array' },
]

const NODE_TYPE_SET = new Set<SchemaNodeType>(NODE_TYPES.map(item => item.value))

let nodeSequence = 0

function createNode(patch: Partial<SchemaNode> = {}): SchemaNode {
  nodeSequence += 1
  return {
    id: `schema-node-${nodeSequence}`,
    name: '',
    type: 'string',
    description: '',
    required: false,
    enumText: '',
    children: [],
    itemType: 'string',
    itemChildren: [],
    itemEnumText: '',
    itemRaw: undefined,
    extra: {},
    ...patch,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function resolveNodeType(schema: Record<string, unknown>): SchemaNodeType {
  const type = schema.type
  if (typeof type === 'string' && NODE_TYPE_SET.has(type as SchemaNodeType)) {
    return type as SchemaNodeType
  }
  if (isRecord(schema.properties)) return 'object'
  if (schema.items !== undefined) return 'array'
  return 'string'
}

function formatEnumText(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return value
    .map(item => typeof item === 'string' ? item : JSON.stringify(item))
    .filter(item => item !== undefined)
    .join('\n')
}

function parseEnumText(text: string, type: SchemaNodeType): unknown[] | undefined {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean)
  if (lines.length === 0) return undefined

  if (type === 'number' || type === 'integer') {
    const values = lines
      .map(line => Number(line))
      .filter(value => Number.isFinite(value) && (type === 'number' || Number.isInteger(value)))
    return values.length > 0 ? values : undefined
  }

  if (type === 'boolean') {
    const values = lines
      .map(line => line === 'true' ? true : line === 'false' ? false : undefined)
      .filter((value): value is boolean => value !== undefined)
    return values.length > 0 ? values : undefined
  }

  if (type === 'array' || type === 'object') {
    const values: unknown[] = []
    for (const line of lines) {
      try {
        values.push(JSON.parse(line))
      } catch {
        return undefined
      }
    }
    return values
  }

  return lines
}

function nodesFromProperties(properties: Record<string, unknown>, required: readonly string[]): SchemaNode[] {
  return Object.entries(properties).map(([name, raw]) => {
    const schema = isRecord(raw) ? raw : {}
    const type = resolveNodeType(schema)
    const {
      type: _type,
      description,
      properties: childProperties,
      required: childRequired,
      items,
      enum: rawEnum,
      ...extra
    } = schema

    const requiredList = Array.isArray(childRequired) ? childRequired.filter(item => typeof item === 'string') : []
    const children = isRecord(childProperties) ? nodesFromProperties(childProperties, requiredList) : []

    let itemType: SchemaNodeType = 'string'
    let itemChildren: SchemaNode[] = []
    let itemEnumText = ''
    let itemRaw: unknown
    if (isRecord(items)) {
      itemType = resolveNodeType(items)
      itemEnumText = formatEnumText(items.enum)
      if (isRecord(items.properties)) {
        const itemRequired = Array.isArray(items.required) ? items.required.filter(item => typeof item === 'string') : []
        itemChildren = nodesFromProperties(items.properties, itemRequired)
      }
    } else if (items !== undefined) {
      itemRaw = items
    }

    return createNode({
      name,
      type,
      description: typeof description === 'string' ? description : '',
      required: required.includes(name),
      enumText: formatEnumText(rawEnum),
      children,
      itemType,
      itemChildren,
      itemEnumText,
      itemRaw,
      extra,
    })
  })
}

function schemaToRoot(schema: Record<string, unknown>): SchemaRoot {
  const {
    type: _type,
    properties,
    required,
    ...extra
  } = schema
  const requiredList = Array.isArray(required) ? required.filter(item => typeof item === 'string') : []
  return {
    nodes: isRecord(properties) ? nodesFromProperties(properties, requiredList) : [],
    extra,
  }
}

function uniquePropertyName(raw: string, used: Set<string>): string {
  const base = raw.trim() || 'field'
  if (!used.has(base)) return base
  let index = 2
  while (used.has(`${base}_${index}`)) index += 1
  return `${base}_${index}`
}

function nodeToSchema(node: SchemaNode): Record<string, unknown> {
  const schema: Record<string, unknown> = { ...node.extra, type: node.type }
  if (node.description.trim()) schema.description = node.description.trim()

  const enumValues = parseEnumText(node.enumText, node.type)
  if (enumValues) schema.enum = enumValues

  if (node.type === 'object') {
    const { properties, required } = propertiesToSchema(node.children)
    schema.properties = properties
    if (required.length > 0) schema.required = required
  }

  if (node.type === 'array') {
    if (node.itemType === 'object') {
      const { properties, required } = propertiesToSchema(node.itemChildren)
      schema.items = { type: 'object', properties, ...(required.length > 0 ? { required } : {}) }
    } else if (node.itemRaw !== undefined) {
      schema.items = node.itemRaw
    } else {
      const itemEnumValues = parseEnumText(node.itemEnumText, node.itemType)
      schema.items = { type: node.itemType, ...(itemEnumValues ? { enum: itemEnumValues } : {}) }
    }
  }

  return schema
}

function propertiesToSchema(nodes: readonly SchemaNode[]): {
  properties: Record<string, unknown>
  required: string[]
} {
  const properties: Record<string, unknown> = {}
  const required: string[] = []
  const used = new Set<string>()

  for (const node of nodes) {
    const name = uniquePropertyName(node.name || `field_${nodes.indexOf(node) + 1}`, used)
    used.add(name)
    properties[name] = nodeToSchema(node)
    if (node.required) required.push(name)
  }

  return { properties, required }
}

function rootToSchema(root: SchemaRoot): Record<string, unknown> {
  const { properties, required } = propertiesToSchema(root.nodes)
  return {
    ...root.extra,
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  }
}

function updateNode(nodes: readonly SchemaNode[], id: string, updater: (node: SchemaNode) => SchemaNode): SchemaNode[] {
  return nodes.map((node) => {
    if (node.id === id) return updater(node)
    return {
      ...node,
      children: updateNode(node.children, id, updater),
      itemChildren: updateNode(node.itemChildren, id, updater),
    }
  })
}

function removeNode(nodes: readonly SchemaNode[], id: string): SchemaNode[] {
  return nodes.filter(node => node.id !== id).map(node => ({
    ...node,
    children: removeNode(node.children, id),
    itemChildren: removeNode(node.itemChildren, id),
  }))
}

function countNodes(nodes: readonly SchemaNode[]): number {
  return nodes.reduce(
    (total, node) => total + 1 + countNodes(node.children) + countNodes(node.itemChildren),
    0,
  )
}

function positionFromError(message: string, source: string): Pick<JsonSchemaIssue, 'line' | 'column'> {
  const lineColumn = message.match(/line\s+(\d+)\s+column\s+(\d+)/i)
  if (lineColumn) {
    return { line: Number(lineColumn[1]), column: Number(lineColumn[2]) }
  }

  const position = message.match(/position\s+(\d+)/i)
  if (!position) return {}

  const offset = Math.min(Number(position[1]), source.length)
  const before = source.slice(0, offset)
  const lines = before.split('\n')
  return { line: lines.length, column: lines[lines.length - 1].length + 1 }
}

function friendlyJsonError(message: string, t: SchemaEditorTranslate): string {
  if (/double-quoted property name|property name/i.test(message)) return t('error_double_quoted')
  if (/unexpected end|unterminated/i.test(message)) return t('error_unclosed')
  if (/expected ','|after property value/i.test(message)) return t('error_missing_comma')
  if (/expected ':'|after property key/i.test(message)) return t('error_missing_colon')
  if (/unexpected token|unexpected character/i.test(message)) return t('error_invalid_character')
  return message.replace(/\s*in JSON at position \d+.*$/i, '')
}

function parseSchema(source: string, t: SchemaEditorTranslate = translateDefault): JsonSchemaParseResult {
  if (!source.trim()) return { value: {}, issue: null }

  let parsed: unknown
  try {
    parsed = JSON.parse(source)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      value: null,
      issue: {
        message: friendlyJsonError(message, t),
        ...positionFromError(message, source),
      },
    }
  }

  if (!isRecord(parsed)) {
    return {
      value: null,
      issue: { message: t('error_root_object') },
    }
  }

  return { value: parsed, issue: null }
}

/** 校验并返回可提交的 JSON 对象；非法时返回 null。 */
export function parseJsonSchema(source: string): Record<string, unknown> | null {
  return parseSchema(source).value
}

interface NodeCardProps {
  readonly node: SchemaNode
  readonly index: number
  readonly disabled?: boolean
  readonly t: SchemaEditorTranslate
  readonly onBlur?: () => void
  readonly onChange: (patch: Partial<SchemaNode>) => void
  readonly onRemove: () => void
}

function NodeCard(props: NodeCardProps) {
  const { node, index, disabled, t, onBlur, onChange, onRemove } = props
  const [enumOpen, setEnumOpen] = React.useState(false)
  const [itemEnumOpen, setItemEnumOpen] = React.useState(false)
  const placeholder = `field_${index + 1}`
  const isContainer = node.type === 'object' || node.type === 'array'
  const supportsEnum = node.type !== 'object'
  const supportsItemEnum = node.itemType !== 'object'
  const enumVisible = enumOpen || Boolean(node.enumText)
  const itemEnumVisible = itemEnumOpen || Boolean(node.itemEnumText)

  return (
    <div className="rounded-(--radius-ui-md) bg-card p-2 shadow-[0_0_0_1px_var(--cf-line-overlay)]">
      <div className="flex items-center gap-1.5">
        <Input
          value={node.name}
          onChange={event => onChange({ name: event.target.value })}
          onBlur={onBlur}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={t('field_name')}
          spellCheck={false}
          className="h-7 min-w-0 flex-1 bg-(--cf-surface-fill) px-2 font-mono text-ui-xs shadow-none"
        />
        <Select
          value={node.type}
          disabled={disabled}
          onValueChange={value => onChange({ type: value as SchemaNodeType })}
        >
          <SelectTrigger size="sm" className="h-7 w-[96px] shrink-0 px-2 text-ui-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {NODE_TYPES.map(type => (
              <SelectItem key={type.value} value={type.value} className="text-ui-xs">
                {t(type.labelKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={disabled}
          onClick={onRemove}
          aria-label={t('delete_field', { name: node.name || placeholder })}
          className="shrink-0 text-muted-foreground hover:text-destructive"
        >
          <Trash2Icon />
        </Button>
      </div>

      <div className="mt-1.5 flex items-center gap-1.5">
        <button
          type="button"
          aria-pressed={node.required}
          disabled={disabled}
          onClick={() => onChange({ required: !node.required })}
          className={mergeClassNames(
            'inline-flex h-7 shrink-0 items-center gap-1 rounded-(--radius-ui-sm) px-2 text-ui-2xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
            node.required
              ? 'bg-(--cf-primary-soft) text-[var(--cf-info)]'
              : 'bg-(--cf-surface-fill) text-muted-foreground hover:text-foreground',
          )}
        >
          {node.required && <CheckIcon className="size-3" aria-hidden="true" />}
          {t('required')}
        </button>
        <Input
          value={node.description}
          onChange={event => onChange({ description: event.target.value })}
          onBlur={onBlur}
          disabled={disabled}
          placeholder={t('field_description_placeholder')}
          aria-label={t('field_description')}
          className="h-7 min-w-0 flex-1 bg-(--cf-surface-fill) px-2 text-ui-xs shadow-none"
        />
        {supportsEnum && (
          <button
            type="button"
            aria-pressed={enumVisible}
            disabled={disabled}
            onClick={() => setEnumOpen(open => !open)}
            className={mergeClassNames(
              'inline-flex h-7 shrink-0 items-center rounded-(--radius-ui-sm) px-2 text-ui-2xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              enumVisible
                ? 'bg-(--cf-primary-soft) text-[var(--cf-info)]'
                : 'bg-(--cf-surface-fill) text-muted-foreground hover:text-foreground',
            )}
          >
            {t('enum')}
          </button>
        )}
      </div>

      {enumVisible && (
        <Textarea
          value={node.enumText}
          onChange={event => onChange({ enumText: event.target.value })}
          onBlur={onBlur}
          disabled={disabled}
          placeholder={node.type === 'array' || node.type === 'object'
            ? t('enum_placeholder_json')
            : t('enum_placeholder')}
          aria-label={t('enum_values')}
          spellCheck={false}
          className="mt-1.5 min-h-14 bg-(--cf-surface-fill) px-2 py-1.5 font-mono text-ui-xs shadow-none"
        />
      )}

      {isContainer && (
        <div className="mt-2 rounded-(--radius-ui-sm) border border-dashed border-border bg-(--cf-surface-recessed) p-2">
          {node.type === 'array' && (
            <div className="mb-2 flex items-center gap-2">
              <span className="text-ui-2xs text-muted-foreground">{t('array_item_type')}</span>
              <Select
                value={node.itemType}
                disabled={disabled}
                onValueChange={value => onChange({ itemType: value as SchemaNodeType })}
              >
                <SelectTrigger size="sm" className="h-7 w-[96px] px-2 text-ui-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NODE_TYPES.map(type => (
                    <SelectItem key={type.value} value={type.value} className="text-ui-xs">
                      {t(type.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {supportsItemEnum && (
                <button
                  type="button"
                  aria-pressed={itemEnumVisible}
                  disabled={disabled}
                  onClick={() => setItemEnumOpen(open => !open)}
                  className={mergeClassNames(
                    'inline-flex h-7 shrink-0 items-center rounded-(--radius-ui-sm) px-2 text-ui-2xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                    itemEnumVisible
                      ? 'bg-(--cf-primary-soft) text-[var(--cf-info)]'
                      : 'bg-(--cf-surface-fill) text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t('item_enum')}
                </button>
              )}
            </div>
          )}
          {node.type === 'array' && itemEnumVisible && (
            <Textarea
              value={node.itemEnumText}
              onChange={event => onChange({ itemEnumText: event.target.value })}
              onBlur={onBlur}
              disabled={disabled}
              placeholder={t('item_enum_placeholder')}
              aria-label={t('item_enum_values')}
              spellCheck={false}
              className="mb-2 min-h-14 bg-(--cf-surface-fill) px-2 py-1.5 font-mono text-ui-xs shadow-none"
            />
          )}
          {(node.type === 'object' || node.itemType === 'object') && (
            <NodeList
              nodes={node.type === 'array' ? node.itemChildren : node.children}
              disabled={disabled}
              t={t}
              onBlur={onBlur}
              onChange={children => onChange(node.type === 'array' ? { itemChildren: children } : { children })}
            />
          )}
        </div>
      )}
    </div>
  )
}

interface NodeListProps {
  readonly nodes: readonly SchemaNode[]
  readonly disabled?: boolean
  readonly t: SchemaEditorTranslate
  readonly onBlur?: () => void
  readonly onChange: (nodes: SchemaNode[]) => void
}

function NodeList(props: NodeListProps) {
  const { nodes, disabled, t, onBlur, onChange } = props

  return (
    <div className="space-y-1.5">
      {nodes.map((node, index) => (
        <NodeCard
          key={node.id}
          node={node}
          index={index}
          disabled={disabled}
          t={t}
          onBlur={onBlur}
          onChange={(patch) => {
            onChange(nodes.map(item => item.id === node.id ? { ...item, ...patch } : item))
          }}
          onRemove={() => onChange(removeNode(nodes, node.id))}
        />
      ))}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={() => onChange([...nodes, createNode()])}
        className="h-7 gap-1.5 px-2 text-ui-xs text-muted-foreground hover:text-foreground"
      >
        <PlusIcon className="size-3.5" aria-hidden="true" />
        {t('add_field')}
      </Button>
    </div>
  )
}

interface JsonModeProps {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly onBlur?: () => void
  readonly id?: string
  readonly name?: string
  readonly disabled?: boolean
  readonly placeholder?: string
  readonly minHeight: number
  readonly t: SchemaEditorTranslate
  readonly parseResult: JsonSchemaParseResult
  readonly ariaDescribedBy?: string
  readonly ariaInvalid?: boolean
}

function JsonModeEditor(props: JsonModeProps) {
  const {
    value,
    onChange,
    onBlur,
    id,
    name,
    disabled,
    placeholder,
    minHeight,
    t,
    parseResult,
    ariaDescribedBy,
    ariaInvalid,
  } = props
  const gutterRef = React.useRef<HTMLDivElement>(null)
  const lineCount = Math.max(value.split('\n').length, 1)

  const runTransform = (mode: 'format' | 'compact') => {
    if (!parseResult.value) return
    onChange(
      mode === 'format'
        ? JSON.stringify(parseResult.value, null, 2)
        : JSON.stringify(parseResult.value),
    )
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Tab' || event.metaKey || event.ctrlKey || event.altKey) return

    event.preventDefault()
    const target = event.currentTarget
    const start = target.selectionStart
    const end = target.selectionEnd
    const next = `${value.slice(0, start)}  ${value.slice(end)}`
    onChange(next)
    requestAnimationFrame(() => {
      target.selectionStart = start + 2
      target.selectionEnd = start + 2
    })
  }

  return (
    <>
      <div className="relative flex" style={{ minHeight }}>
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="pointer-events-none w-10 shrink-0 select-none overflow-hidden border-r border-border bg-(--cf-surface-recessed)/55 py-3 text-right font-mono text-ui-xs leading-5 text-muted-foreground/55"
        >
          {Array.from({ length: lineCount }, (_, index) => (
            <div key={index} className="pr-2">{index + 1}</div>
          ))}
        </div>
        <textarea
          id={id}
          name={name}
          value={value}
          onChange={event => onChange(event.target.value)}
          onBlur={onBlur}
          onKeyDown={handleKeyDown}
          onScroll={(event) => {
            if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop
          }}
          disabled={disabled}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder={placeholder}
          aria-describedby={ariaDescribedBy}
          aria-invalid={ariaInvalid || !parseResult.value ? true : undefined}
          className="min-h-full w-full resize-y bg-transparent px-3 py-3 font-mono text-ui-sm leading-5 text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
          style={{ minHeight }}
        />
      </div>
      <div className="flex shrink-0 items-center gap-1 px-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={disabled || Boolean(parseResult.issue)}
          onClick={() => runTransform('format')}
          title={t('format_json')}
          className="gap-1"
        >
          <SparklesIcon />
          {t('format')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={disabled || Boolean(parseResult.issue)}
          onClick={() => runTransform('compact')}
          aria-label={t('compact_json')}
          title={t('compact_json')}
        >
          <Minimize2Icon />
        </Button>
      </div>
    </>
  )
}

/**
 * JSON Schema 编辑器：可视化字段构建 + JSON 双模式。
 *
 * - 可视化模式按字段声明（名称 / 类型 / 必填 / 描述 / 嵌套对象 / 数组元素），
 *   没有字段名或重名时按 `field_N` 规则稳定补全；
 * - JSON 模式保留完整原文能力（格式化、压缩、错误定位），用于高级关键字；
 * - 两个模式共用同一份字符串值，切换时双向同步；JSON 非法时停留
 *   在 JSON 模式并给出定位提示。
 */
export function JsonSchemaEditor(props: JsonSchemaEditorProps) {
  const {
    value,
    onChange,
    onBlur,
    id,
    name,
    disabled,
    placeholder,
    className,
    minHeight = 188,
    'aria-describedby': ariaDescribedBy,
    'aria-invalid': ariaInvalid,
  } = props
  const t = useTranslate(messages)

  const parseResult = React.useMemo(() => parseSchema(value, t), [t, value])
  const [mode, setMode] = React.useState<EditorMode>('visual')
  const [root, setRoot] = React.useState<SchemaRoot>(() => schemaToRoot(parseResult.value ?? {}))
  const lastValueRef = React.useRef(value)

  // 外部重置（表单 reset / 回填）时重建可视化树；自己发出的值不重复解析
  React.useEffect(() => {
    if (value === lastValueRef.current) return
    const result = parseSchema(value, t)
    if (result.value) setRoot(schemaToRoot(result.value))
    lastValueRef.current = value
  }, [t, value])

  const commit = (next: SchemaRoot) => {
    setRoot(next)
    const json = JSON.stringify(rootToSchema(next), null, 2)
    lastValueRef.current = json
    onChange(json)
  }

  const invalid = Boolean(parseResult.issue) || Boolean(ariaInvalid)
  const canSwitchToVisual = parseResult.value !== null

  return (
    <div
      data-slot="json-schema-editor"
      data-mode={mode}
      data-invalid={invalid ? '' : undefined}
      className={mergeClassNames(
        'overflow-hidden rounded-(--radius-ui-md) bg-card ring-1 transition-shadow duration-(--motion-fast) ring-(--cf-line-overlay) focus-within:ring-2 focus-within:ring-ring',
        invalid && 'ring-(--destructive) focus-within:ring-(--destructive)',
        disabled && 'cursor-not-allowed opacity-60',
        className,
      )}
    >
      <div className="flex h-10 items-center justify-between gap-2 border-b border-border bg-(--cf-surface-recessed) px-2 pl-3">
        <span className="flex min-w-0 items-center gap-2 text-ui-xs font-medium text-muted-foreground">
          <BracesIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">JSON Schema</span>
          <span className="hidden text-ui-2xs font-normal text-muted-foreground/75 sm:inline">Object</span>
        </span>
        <div
          role="group"
          aria-label={t('schema_edit_mode')}
          className="flex shrink-0 items-center gap-0.5 rounded-(--radius-ui-sm) bg-(--cf-surface-fill) p-0.5"
        >
          <button
            type="button"
            aria-pressed={mode === 'visual'}
            disabled={disabled || (!canSwitchToVisual && mode !== 'visual')}
            onClick={() => setMode('visual')}
            title={canSwitchToVisual ? t('visual_edit') : t('visual_unavailable')}
            className={mode === 'visual'
              ? 'inline-flex h-6 items-center gap-1 rounded-(--radius-ui-2xs) bg-background px-2 text-ui-2xs font-medium text-foreground shadow-[0_0_0_1px_var(--cf-line-overlay)]'
              : 'inline-flex h-6 items-center gap-1 rounded-(--radius-ui-2xs) px-2 text-ui-2xs text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50'}
          >
            <ListTreeIcon className="size-3" aria-hidden="true" />
            {t('visual')}
          </button>
          <button
            type="button"
            aria-pressed={mode === 'json'}
            disabled={disabled}
            onClick={() => setMode('json')}
            className={mode === 'json'
              ? 'inline-flex h-6 items-center gap-1 rounded-(--radius-ui-2xs) bg-background px-2 text-ui-2xs font-medium text-foreground shadow-[0_0_0_1px_var(--cf-line-overlay)]'
              : 'inline-flex h-6 items-center gap-1 rounded-(--radius-ui-2xs) px-2 text-ui-2xs text-muted-foreground transition-colors hover:text-foreground'}
          >
            <BracesIcon className="size-3" aria-hidden="true" />
            JSON
          </button>
        </div>
      </div>

      {mode === 'visual' ? (
        <div className="max-h-[340px] overflow-y-auto p-3">
          <NodeList
            nodes={root.nodes}
            disabled={disabled}
            t={t}
            onBlur={onBlur}
            onChange={nodes => commit({ ...root, nodes: updateNodesTree(root.nodes, nodes) })}
          />
        </div>
      ) : (
        <JsonModeEditor
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          id={id}
          name={name}
          disabled={disabled}
          placeholder={placeholder}
          minHeight={minHeight}
          t={t}
          parseResult={parseResult}
          ariaDescribedBy={ariaDescribedBy}
          ariaInvalid={ariaInvalid}
        />
      )}

      <div
        className={mergeClassNames(
          'flex min-h-8 items-center gap-2 border-t border-border px-3 py-1.5 text-ui-xs',
          invalid ? 'bg-destructive/5 text-destructive' : 'bg-(--cf-surface-elevated) text-muted-foreground',
        )}
        role={invalid ? 'alert' : 'status'}
      >
        {parseResult.issue ? (
          <>
            <AlertCircleIcon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">
              {parseResult.issue.message}
              {parseResult.issue.line
                ? t('issue_location', {
                    line: parseResult.issue.line,
                    column: parseResult.issue.column ?? 0,
                  })
                : ''}
            </span>
          </>
        ) : (
          <>
            <CheckCircle2Icon className="size-3.5 shrink-0 text-[var(--success)]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {mode === 'visual'
                ? t('fields_summary', { count: countNodes(root.nodes) })
                : t('json_valid')}
            </span>
            {mode === 'json' && <span className="shrink-0 tabular-nums">{t('chars', { count: value.length })}</span>}
          </>
        )}
      </div>
    </div>
  )
}

/**
 * NodeList 内部只替换当前层，嵌套层通过 id 递归更新；
 * 这里把「当前层的新数组」合并回完整树，保持嵌套节点不丢。
 */
function updateNodesTree(current: readonly SchemaNode[], next: readonly SchemaNode[]): SchemaNode[] {
  if (current.length !== next.length) return [...next]
  const nextById = new Map(next.map(node => [node.id, node]))
  return current.map((node) => {
    const updated = nextById.get(node.id)
    if (!updated) return node
    return {
      ...updated,
      children: updateNodesTree(node.children, updated.children),
      itemChildren: updateNodesTree(node.itemChildren, updated.itemChildren),
    }
  })
}
