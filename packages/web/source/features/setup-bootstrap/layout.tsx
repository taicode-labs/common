import type { ReactNode } from 'react'

import { ThemeSwitcher } from '../../ui/theme-switcher.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface SetupBootstrapLayoutProps {
  /** 统一页壳中的表单或自定义内容 */
  readonly children: ReactNode
  /** 品牌标识，同时用于移动端头部与桌面端侧栏 */
  readonly brand?: ReactNode
  readonly title: string
  readonly description?: ReactNode
  /** 桌面端侧栏的主标语 */
  readonly taglinePrimary?: string
  readonly taglineSecondary?: string
  readonly asideDescription?: ReactNode
  /** 桌面端侧栏主内容；传了之后替换内置标语区 */
  readonly aside?: ReactNode
  /** 桌面端侧栏底部文案；传 `null` 隐藏 */
  readonly footer?: ReactNode
  /** 头部右侧动作；默认只有主题切换 */
  readonly headerActions?: ReactNode
  readonly className?: string
}

/**
 * 初始化页的统一视觉壳。
 *
 * 只负责布局、品牌位、头部动作和桌面端说明侧栏，不关心表单字段与提交逻辑。
 * 标准管理员账号创建用 `BootstrapSetupPage`；需要自定义初始化内容时，用这个
 * 壳搭配 `BootstrapSetupForm` 和业务自己的字段。
 */
export function SetupBootstrapLayout(props: SetupBootstrapLayoutProps) {
  const {
    children,
    brand,
    title,
    description,
    taglinePrimary,
    taglineSecondary,
    asideDescription,
    aside,
    footer,
    headerActions,
    className,
  } = props

  return (
    <section className={mergeClassNames('min-h-dvh bg-background', className)}>
      <div className="lg:grid lg:min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(24rem,40rem)]">
        <div className="flex min-h-dvh flex-col px-4 py-5 sm:px-6 lg:px-10 xl:px-16">
          <div className="mx-auto flex w-full max-w-[var(--dialog-width-signin)] flex-1 flex-col">
            <header className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 lg:hidden">{brand}</div>
              <div className="ml-auto flex items-center gap-1">
                {headerActions === undefined ? <ThemeSwitcher /> : headerActions}
              </div>
            </header>

            <div className="flex flex-1 items-start justify-center py-10 sm:items-center">
              <div className="w-full min-w-0">
                <div className="mb-6">
                  <h1 className="text-balance text-2xl font-semibold leading-tight text-foreground">
                    {title}
                  </h1>
                  {description === undefined ? null : (
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                      {description}
                    </p>
                  )}
                </div>
                {children}
              </div>
            </div>
          </div>
        </div>

        <aside className="hidden min-h-dvh flex-col border-l border-border bg-muted/30 px-12 py-12 lg:flex xl:px-16">
          <div className="flex items-center gap-3">{brand}</div>

          <div className="flex flex-1 items-center">
            {aside === undefined ? (
              <div className="max-w-md">
                {taglinePrimary === undefined ? null : (
                  <p className="text-balance text-4xl font-semibold leading-[1.15] text-foreground xl:text-5xl">
                    {taglinePrimary}
                    {taglineSecondary === undefined ? null : (
                      <>
                        <br />
                        <span className="text-muted-foreground">{taglineSecondary}</span>
                      </>
                    )}
                  </p>
                )}
                {asideDescription === undefined ? null : (
                  <p className="mt-6 max-w-xs text-sm leading-6 text-muted-foreground">
                    {asideDescription}
                  </p>
                )}
              </div>
            ) : aside}
          </div>

          {footer === undefined || footer === null ? null : (
            <p className="text-xs text-muted-foreground">{footer}</p>
          )}
        </aside>
      </div>
    </section>
  )
}
