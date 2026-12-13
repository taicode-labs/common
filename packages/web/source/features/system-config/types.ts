export interface SystemConfigRecord {
  readonly key: string
  readonly value: unknown
  readonly description?: string
  readonly updatedTime?: string
}

export type ConfigPath = readonly string[]

export type ConfigValueMode = 'structured' | 'json'

export type ConfigFieldKind =
  | 'text'
  | 'url'
  | 'password'
  | 'number'
  | 'string-list'
  | 'boolean'

export type ConfigTexts = {
  readonly enabled: string
  readonly disabled: string
  readonly unavailable: string
  readonly configKey: string
  readonly notConfigured: string
  readonly updatedAt: string
  readonly edit: string
  readonly enable: string
  readonly disable: string
  readonly refresh: string
  readonly refreshFailed: string
  readonly refreshFailedDescription: string
  readonly emptyTitle: string
  readonly emptyDescription: string
  readonly editDescription: string
  readonly structuredMode: string
  readonly jsonMode: string
  readonly editMode: string
  readonly cancel: string
  readonly save: string
  readonly saving: string
  readonly saveFailed: string
  readonly invalidJson: string
  readonly value: string
}
