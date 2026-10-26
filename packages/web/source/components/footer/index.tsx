import type { ReactNode } from 'react'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface FooterProps {
  /** 版权文本 */
  copyright?: ReactNode
  /** 联系邮箱（显示为 mailto 链接） */
  contactEmail?: string
  /** 联系链接文本 */
  contactText?: ReactNode
  /** 自定义 className */
  className?: string
  /** 自定义右侧内容（覆盖 contactEmail/contactText） */
  children?: ReactNode
}

/**
 * 通用页面底部组件
 *
 * @example
 * ```tsx
 * <Footer
 *   copyright="© 2024 Taicode Labs. All rights reserved."
 *   contactEmail="contact@example.com"
 *   contactText="Contact Us"
 * />
 * ```
 */
export function Footer(params: FooterProps) {
  const { copyright, contactEmail, contactText, className, children } = params

  return (
    <footer className={mergeClassNames('border-t border-border', className)}>
      <div className="mx-auto max-w-7xl px-6 py-8 lg:px-8">
        <div className="flex flex-col items-center justify-center gap-4 sm:flex-row sm:justify-between">
          {copyright && (
            <p className="text-sm text-muted-foreground">{copyright}</p>
          )}
          {children ?? (contactEmail && (
            <a
              href={`mailto:${contactEmail}`}
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              {contactText ?? contactEmail}
            </a>
          ))}
        </div>
      </div>
    </footer>
  )
}
