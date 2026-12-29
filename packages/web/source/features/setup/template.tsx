import type { ReactNode } from 'react'
import { getSetupIssuePathKey } from '@taicode/common-base'

import { Badge } from '../../ui/badge.js'
import { Button } from '../../ui/button.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

import type { SetupIssue } from '@taicode/common-base'
import type { SetupCheckStatus } from './use-setup-check.js'

export interface SetupSectionDescriptor {
  /** 与 issue.path[0] 对应，用于把问题归到分区 */
  readonly key: string
  readonly title: string
  readonly description?: string
  readonly icon?: ReactNode
  readonly children: ReactNode
}

export interface SetupTemplateTexts {
  readonly checklist: string
  readonly check: string
  readonly checking: string
  readonly submit: string
  readonly submitting: string
  readonly ready: string
  readonly notChecked: string
  readonly stale: string
  readonly failed: string
  readonly blocking: string
  readonly status: Readonly<Record<SetupCheckStatus, string>>
}

const DEFAULT_TEXTS: SetupTemplateTexts = {
  checklist: '配置清单',
  check: '检查配置',
  checking: '正在检查…',
  submit: '提交',
  submitting: '提交中…',
  ready: '检查通过，可以提交',
  notChecked: '提交前请先检查关键配置',
  stale: '配置已变更，请重新检查',
  failed: '检查请求失败，请重试',
  blocking: '存在配置错误，修正后才能提交',
  status: {
    idle: '未检查',
    checking: '检查中',
    valid: '检查通过',
    invalid: '存在错误',
    stale: '已失效',
    failed: '检查失败',
  },
}

export interface SetupTemplateProps {
  readonly title: string
  readonly description?: ReactNode
  readonly badge?: ReactNode
  /** 配置分区；只有一项且没有 asideExtra 时自动隐藏左侧清单 */
  readonly sections: readonly SetupSectionDescriptor[]
  readonly status: SetupCheckStatus
  readonly issues?: readonly SetupIssue[]
  readonly canSubmit: boolean
  readonly submitting?: boolean
  readonly onCheck?: () => void
  readonly onSubmit?: () => void
  readonly texts?: Partial<SetupTemplateTexts>
  /** 问题文案渲染；默认展示 hint 或 code，业务侧传入翻译函数 */
  readonly renderIssue?: (issue: SetupIssue) => ReactNode
  /** 左侧清单下方的补充内容，例如「开始前准备」 */
  readonly asideExtra?: ReactNode
  readonly className?: string
}

type SectionStatus = 'pending' | 'valid' | 'warning' | 'invalid'

const SECTION_STATUS_CLASSES: Record<SectionStatus, string> = {
  pending: 'border-border bg-card text-muted-foreground',
  valid: 'border-(--cf-success)/30 bg-(--cf-success-soft) text-(--cf-success)',
  warning: 'border-(--cf-warning)/30 bg-(--cf-warning-soft) text-(--cf-warning)',
  invalid: 'border-(--cf-danger)/30 bg-(--cf-danger-soft) text-(--cf-danger)',
}

const STATUS_PILL_CLASSES: Record<SetupCheckStatus, string> = {
  idle: 'border-border bg-(--cf-surface-recessed) text-muted-foreground',
  checking: 'border-(--cf-brand)/30 bg-(--cf-brand-soft) text-(--cf-brand-hover)',
  valid: 'border-(--cf-success)/30 bg-(--cf-success-soft) text-(--cf-success)',
  invalid: 'border-(--cf-danger)/30 bg-(--cf-danger-soft) text-(--cf-danger)',
  stale: 'border-(--cf-warning)/30 bg-(--cf-warning-soft) text-(--cf-warning)',
  failed: 'border-(--cf-danger)/30 bg-(--cf-danger-soft) text-(--cf-danger)',
}

function resolveSectionIssues(issues: readonly SetupIssue[], key: string): readonly SetupIssue[] {
  return issues.filter(issue => String(issue.path[0] ?? '') === key)
}

function resolveSectionStatus(
  sectionIssues: readonly SetupIssue[],
  overallStatus: SetupCheckStatus,
): SectionStatus {
  if (sectionIssues.some(issue => issue.severity === 'error')) return 'invalid'
  if (sectionIssues.some(issue => issue.severity === 'warning')) return 'warning'
  if (overallStatus === 'valid') return 'valid'
  return 'pending'
}

function resolveFooterHint(status: SetupCheckStatus, canSubmit: boolean, texts: SetupTemplateTexts): string {
  if (canSubmit) return texts.ready
  switch (status) {
    case 'invalid': return texts.blocking
    case 'stale': return texts.stale
    case 'failed': return texts.failed
    default: return texts.notChecked
  }
}

/**
 * 统一的 setup / 配置页骨架。
 *
 * 只负责四件事：页面头部、左侧状态清单、表单分区、底部提交区。
 * 不接管字段定义与表单状态——把 `children` 交给业务页面，
 * 校验结论通过 `status / issues / canSubmit` 传入。
 */
export function SetupTemplate(props: SetupTemplateProps) {
  const {
    title,
    description,
    badge,
    sections,
    status,
    canSubmit,
    submitting = false,
    onCheck,
    onSubmit,
    renderIssue,
    asideExtra,
    className,
  } = props

  const texts: SetupTemplateTexts = { ...DEFAULT_TEXTS, ...props.texts }
  const issues = props.issues ?? []
  const showAside = sections.length > 1 || asideExtra !== undefined
  const blockingCount = issues.filter(issue => issue.severity === 'error').length

  return (
    <div className={mergeClassNames('mx-auto w-full max-w-6xl', className)}>
      <header className="mb-8 flex flex-col gap-5 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-3">
          {badge === undefined ? null : (
            <Badge variant="secondary" className="w-fit rounded-full px-3 py-1 text-ui-xs">{badge}</Badge>
          )}
          <div className="space-y-2">
            <h1 className="text-3xl font-semibold tracking-[-0.02em] text-foreground">{title}</h1>
            {description === undefined ? null : (
              <p className="max-w-2xl text-ui-md leading-6 text-muted-foreground">{description}</p>
            )}
          </div>
        </div>
        <span
          role="status"
          className={mergeClassNames(
            'inline-flex w-fit items-center gap-2 rounded-full border px-3 py-1 text-ui-xs font-medium',
            STATUS_PILL_CLASSES[status],
          )}
        >
          <span className="inline-flex size-1.5 rounded-full bg-current" aria-hidden="true" />
          {texts.status[status]}
        </span>
      </header>

      <div className={showAside ? 'grid gap-8 lg:grid-cols-[17rem_minmax(0,1fr)]' : undefined}>
        {showAside ? (
          <aside className="space-y-4 lg:sticky lg:top-8 lg:self-start">
            <section className="rounded-(--radius-ui-lg) border border-border bg-(--cf-surface-recessed) p-4">
              <h2 className="text-ui-sm font-semibold text-foreground">{texts.checklist}</h2>
              <ol className="mt-4 space-y-4">
                {sections.map((section, index) => {
                  const sectionStatus = resolveSectionStatus(resolveSectionIssues(issues, section.key), status)
                  return (
                    <li key={section.key} className="flex gap-3">
                      <a
                        href={`#setup-section-${section.key}`}
                        className={mergeClassNames(
                          'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-ui-2xs font-semibold',
                          SECTION_STATUS_CLASSES[sectionStatus],
                        )}
                        aria-label={section.title}
                      >
                        {index + 1}
                      </a>
                      <span className="min-w-0">
                        <a
                          href={`#setup-section-${section.key}`}
                          className="block text-ui-sm font-medium text-foreground hover:underline"
                        >
                          {section.title}
                        </a>
                        {section.description === undefined ? null : (
                          <span className="mt-0.5 block text-ui-xs leading-5 text-muted-foreground">{section.description}</span>
                        )}
                      </span>
                    </li>
                  )
                })}
              </ol>
            </section>
            {asideExtra}
          </aside>
        ) : null}

        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (!canSubmit || submitting) return
            onSubmit?.()
          }}
          className="overflow-hidden rounded-(--radius-ui-lg) border border-border bg-card"
        >
          {sections.map((section, index) => {
            const sectionIssues = resolveSectionIssues(issues, section.key)
            const sectionStatus = resolveSectionStatus(sectionIssues, status)
            const isLast = index === sections.length - 1

            return (
              <section
                key={section.key}
                id={`setup-section-${section.key}`}
                aria-invalid={sectionStatus === 'invalid' || undefined}
                className={mergeClassNames(
                  'px-5 py-5 sm:px-7',
                  isLast ? '' : 'border-b border-border',
                  sectionStatus === 'invalid' ? 'bg-(--cf-danger-soft)/40' : '',
                )}
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-(--radius-ui-sm) bg-(--cf-brand-soft) text-(--cf-brand-hover)" aria-hidden="true">
                    {section.icon ?? <span className="text-ui-sm font-semibold">{index + 1}</span>}
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-ui-lg font-semibold text-foreground">{section.title}</h2>
                    {section.description === undefined ? null : (
                      <p className="mt-1 text-ui-sm leading-5 text-muted-foreground">{section.description}</p>
                    )}
                  </div>
                </div>

                <div className="mt-5">{section.children}</div>

                {sectionIssues.length === 0 ? null : (
                  <ul className="mt-4 space-y-1.5">
                    {sectionIssues.map(issue => (
                      <li
                        key={`${getSetupIssuePathKey(issue.path)}:${issue.code}`}
                        className={mergeClassNames(
                          'flex items-start gap-2 text-ui-xs leading-5',
                          issue.severity === 'error'
                            ? 'text-(--cf-danger)'
                            : issue.severity === 'warning'
                              ? 'text-(--cf-warning)'
                              : 'text-muted-foreground',
                        )}
                      >
                        <span className="mt-1.5 inline-flex size-1 shrink-0 rounded-full bg-current" aria-hidden="true" />
                        <span>{renderIssue ? renderIssue(issue) : issue.hint ?? issue.code}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )
          })}

          <footer className="flex flex-col gap-3 border-t border-border bg-(--cf-surface-recessed) px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <p className="text-ui-xs text-muted-foreground" aria-live="polite">
              {blockingCount > 0 ? `${texts.blocking}（${blockingCount}）` : resolveFooterHint(status, canSubmit, texts)}
            </p>
            <div className="flex items-center gap-2">
              {onCheck === undefined ? null : (
                <Button type="button" variant="outline" onClick={onCheck} disabled={submitting || status === 'checking'}>
                  {status === 'checking' ? texts.checking : texts.check}
                </Button>
              )}
              <Button type="submit" disabled={!canSubmit || submitting} className="sm:min-w-40">
                {submitting ? texts.submitting : texts.submit}
              </Button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  )
}
