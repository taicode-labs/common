import { z } from 'zod'

import type {
  SetupCheckRequest,
  SetupCheckResult,
  SetupCheckSummary,
  SetupField,
  SetupFieldOption,
  SetupFieldRule,
  SetupIssue,
  SetupManifest,
  SetupSection,
} from '@taicode/common-base'

/**
 * Setup / 系统配置检查的响应契约。
 *
 * 与 `@taicode/common-base` 的纯类型用 `satisfies z.ZodType<...>` 绑定：
 * 任何一边改了字段，这里编译期就会报错，不需要靠人记。
 */

export const setupIssueSeveritySchema = z.enum(['error', 'warning', 'info'])

export const setupIssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number().int()])).describe('问题字段路径，例如 ["account","private","secretKey"]'),
  severity: setupIssueSeveritySchema.describe('error 阻断提交；warning 仅提示；info 补充说明'),
  code: z.string().min(1).describe('稳定错误码，供前端翻译'),
  params: z.record(z.string(), z.unknown()).optional().describe('文案插值参数'),
  hint: z.string().optional().describe('修复提示的错误码或文案键'),
}).strict() satisfies z.ZodType<SetupIssue>

export const setupCheckSummarySchema = z.object({
  id: z.string().min(1).describe('检查项标识，例如 account.auth'),
  status: z.enum(['passed', 'failed', 'skipped']),
  durationMs: z.number().nonnegative().optional(),
}).strict() satisfies z.ZodType<SetupCheckSummary>

export const setupCheckResultSchema = z.object({
  initialized: z.boolean().describe('服务当前是否已初始化'),
  canSubmit: z.boolean().describe('提交闸门：没有 error 级问题时为 true'),
  checkedAt: z.string().describe('检查完成时间（ISO）'),
  fingerprint: z.string().optional().describe('被检查值的规范化指纹'),
  issues: z.array(setupIssueSchema),
  checks: z.array(setupCheckSummarySchema).optional(),
}).strict() satisfies z.ZodType<SetupCheckResult>

export const setupCheckRequestSchema = z.object({
  mode: z.enum(['initialize', 'update']).describe('initialize=首次初始化；update=后续保存'),
  values: z.unknown().describe('待检查的配置值；形状由各服务的业务 schema 再校验'),
  keys: z.array(z.string().min(1)).optional().describe('update 场景要检查的配置键子集'),
  useStoredSecrets: z.boolean().optional().describe('密钥未改动时使用库中旧值参与检查'),
}).strict() satisfies z.ZodType<SetupCheckRequest>

// ─── 表单清单（由服务端声明，前端 SetupPage 通用渲染） ───

export const setupFieldKindSchema = z.enum(['text', 'url', 'password', 'number', 'textarea', 'switch', 'select'])

export const setupFieldRuleSchema = z.object({
  required: z.boolean().optional(),
  minLength: z.number().int().nonnegative().optional(),
  maxLength: z.number().int().nonnegative().optional(),
  pattern: z.string().optional().describe('正则源码'),
  min: z.number().optional(),
  max: z.number().optional(),
  sameAs: z.array(z.string().min(1)).optional().describe('必须与另一路径的值相同'),
  url: z.boolean().optional().describe('必须是 http(s) 绝对地址'),
}) satisfies z.ZodType<SetupFieldRule>

export const setupFieldOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
  labelKey: z.string().optional(),
}) satisfies z.ZodType<SetupFieldOption>

export const setupFieldSchema = z.object({
  path: z.array(z.string().min(1)).min(1).describe('提交载荷中的字段路径'),
  kind: setupFieldKindSchema,
  label: z.string(),
  labelKey: z.string().optional(),
  description: z.string().optional(),
  descriptionKey: z.string().optional(),
  placeholder: z.string().optional(),
  placeholderKey: z.string().optional(),
  rule: setupFieldRuleSchema.optional(),
  options: z.array(setupFieldOptionSchema).optional(),
  defaultValue: z.unknown().optional(),
}) satisfies z.ZodType<SetupField>

export const setupSectionSchema = z.object({
  key: z.string().min(1).describe('与 issue.path[0] 对应'),
  title: z.string(),
  titleKey: z.string().optional(),
  description: z.string().optional(),
  descriptionKey: z.string().optional(),
  fields: z.array(setupFieldSchema),
}) satisfies z.ZodType<SetupSection>

export const setupManifestSchema = z.object({
  version: z.number().int().nonnegative(),
  title: z.string(),
  titleKey: z.string().optional(),
  description: z.string().optional(),
  descriptionKey: z.string().optional(),
  badge: z.string().optional(),
  badgeKey: z.string().optional(),
  submitLabel: z.string().optional(),
  submitLabelKey: z.string().optional(),
  sections: z.array(setupSectionSchema),
  values: z.record(z.string(), z.unknown()).optional(),
  successRedirect: z.string().optional(),
}) satisfies z.ZodType<SetupManifest>

/** 由 issues 推导闸门，避免各服务各写一遍 */
export function resolveCanSubmit(issues: readonly SetupIssue[]): boolean {
  return !issues.some(issue => issue.severity === 'error')
}
