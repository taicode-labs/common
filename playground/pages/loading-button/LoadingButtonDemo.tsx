import React, { useState } from 'react'
import { LoadingButton } from '@taicode/common-web/loading-button'

/**
 * 自定义按钮组件示例
 */
const CustomButton = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement>
>(({ children, className = '', ...props }, ref) => {
  return (
    <button
      ref={ref}
      className={`inline-flex items-center gap-2 rounded-lg border-2 border-primary bg-transparent px-6 py-3 font-semibold text-primary transition hover:bg-primary hover:text-primary-foreground ${className}`}
      {...props}
    >
      {children}
    </button>
  )
})
CustomButton.displayName = 'CustomButton'

/**
 * LoadingButton 组件演示
 */
export function LoadingButtonDemo() {
  const [result, setResult] = useState<string>('')
  const [manualLoading, setManualLoading] = useState(false)

  // 模拟异步保存操作
  const handleSave = async () => {
    setResult('正在保存...')
    await new Promise(resolve => setTimeout(resolve, 2000))
    setResult('保存成功!')
  }

  // 模拟可能失败的操作
  const handleDelete = async () => {
    setResult('正在删除...')
    await new Promise(resolve => setTimeout(resolve, 1500))
    
    // 模拟随机失败
    if (Math.random() > 0.5) {
      setResult('删除成功!')
    } else {
      setResult('删除失败!')
      throw new Error('删除失败')
    }
  }

  // 同步操作
  const handleClick = () => {
    setResult('立即点击!')
  }

  // 手动控制 loading
  const handleManualLoading = () => {
    setManualLoading(true)
    setTimeout(() => {
      setManualLoading(false)
      setResult('手动 loading 完成!')
    }, 2000)
  }

  return (
    <div className="min-h-screen bg-background p-8">
      <div className="mx-auto max-w-6xl space-y-8">
        {/* 标题 */}
        <div className="border-b border-border pb-6">
          <h1 className="text-3xl font-bold text-foreground">LoadingButton 组件</h1>
          <p className="mt-2 text-muted-foreground">
            通用的 Loading Button 组件，支持任意第三方组件，自动处理异步操作的加载状态
          </p>
        </div>

        {/* 结果显示 */}
        {result && (
          <div className="rounded-[var(--radius)] border border-primary/20 bg-primary/5 p-4">
            <p className="text-sm font-medium text-foreground">{result}</p>
          </div>
        )}

        {/* 基础用法 */}
        <section className="space-y-4">
          <div>
            <h2 className="text-2xl font-semibold text-foreground">基础用法</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              自动检测 onClick 返回的 Promise，在异步操作期间显示 loading 状态
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <LoadingButton onClick={handleSave}>
              保存数据
            </LoadingButton>
            
            <LoadingButton onClick={handleDelete}>
              删除数据
            </LoadingButton>

            <LoadingButton onClick={handleClick}>
              同步操作
            </LoadingButton>
          </div>
          <pre className="overflow-x-auto rounded-[var(--radius)] bg-muted p-4 text-sm">
            <code className="text-foreground">{`<LoadingButton onClick={async () => await save()}>
  保存数据
</LoadingButton>`}</code>
          </pre>
        </section>

        {/* 使用第三方组件 */}
        <section className="space-y-4">
          <div>
            <h2 className="text-2xl font-semibold text-foreground">使用自定义组件 (as prop)</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              通过 <code className="rounded bg-muted px-1.5 py-0.5">as</code> 参数支持任意按钮组件，保持原组件的样式和功能
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <LoadingButton as={CustomButton} onClick={handleSave}>
              使用自定义按钮
            </LoadingButton>
            
            <LoadingButton
              as="a"
              href="#"
              onClick={handleSave}
              className="inline-flex items-center gap-2 rounded-[var(--radius)] bg-accent px-4 py-2 text-sm font-medium text-accent-foreground no-underline hover:opacity-90"
            >
              使用 anchor 标签
            </LoadingButton>
          </div>
          <pre className="overflow-x-auto rounded-[var(--radius)] bg-muted p-4 text-sm">
            <code className="text-foreground">{`<LoadingButton as={CustomButton} onClick={async () => await save()}>
  使用自定义按钮
</LoadingButton>

<LoadingButton as="a" href="#" onClick={async () => await save()}>
  使用 anchor 标签
</LoadingButton>`}</code>
          </pre>
        </section>

        {/* 手动控制 loading */}
        <section className="space-y-4">
          <div>
            <h2 className="text-2xl font-semibold text-foreground">手动控制 Loading 状态</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              通过 <code className="rounded bg-muted px-1.5 py-0.5">loading</code> 参数手动控制加载状态
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <LoadingButton loading={manualLoading} onClick={handleManualLoading}>
              手动控制 Loading
            </LoadingButton>
          </div>
          <pre className="overflow-x-auto rounded-[var(--radius)] bg-muted p-4 text-sm">
            <code className="text-foreground">{`const [loading, setLoading] = useState(false)

<LoadingButton loading={loading} onClick={() => setLoading(true)}>
  手动控制 Loading
</LoadingButton>`}</code>
          </pre>
        </section>

        {/* 自定义 loading 图标 */}
        <section className="space-y-4">
          <div>
            <h2 className="text-2xl font-semibold text-foreground">自定义 Loading 图标</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              使用 <code className="rounded bg-muted px-1.5 py-0.5">loadingIcon</code> 和 <code className="rounded bg-muted px-1.5 py-0.5">loadingText</code> 自定义加载状态显示
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <LoadingButton
              onClick={handleSave}
              loadingIcon={
                <svg className="size-4 animate-bounce" fill="currentColor" viewBox="0 0 20 20">
                  <path d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z" />
                </svg>
              }
              loadingText="处理中..."
            >
              自定义图标
            </LoadingButton>

            <LoadingButton
              onClick={handleSave}
              loadingText="请稍候..."
            >
              自定义文本
            </LoadingButton>
          </div>
          <pre className="overflow-x-auto rounded-[var(--radius)] bg-muted p-4 text-sm">
            <code className="text-foreground">{`<LoadingButton
  loadingIcon={<CustomIcon />}
  loadingText="处理中..."
  onClick={async () => await save()}
>
  自定义图标和文本
</LoadingButton>`}</code>
          </pre>
        </section>

        {/* 禁用状态 */}
        <section className="space-y-4">
          <div>
            <h2 className="text-2xl font-semibold text-foreground">禁用状态</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              loading 期间自动禁用，也可以手动禁用
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <LoadingButton disabled>
              已禁用
            </LoadingButton>

            <LoadingButton loading>
              Loading 状态
            </LoadingButton>
          </div>
        </section>

        {/* 组合示例 */}
        <section className="space-y-4">
          <div>
            <h2 className="text-2xl font-semibold text-foreground">实际应用场景</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              表单提交、数据操作等真实场景示例
            </p>
          </div>
          <div className="rounded-[var(--radius)] border border-border bg-card p-6">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                handleSave()
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-sm font-medium text-foreground">
                  用户名
                </label>
                <input
                  type="text"
                  className="mt-1 w-full rounded-[var(--radius)] border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="请输入用户名"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground">
                  邮箱
                </label>
                <input
                  type="email"
                  className="mt-1 w-full rounded-[var(--radius)] border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="请输入邮箱"
                />
              </div>
              <div className="flex gap-3">
                <LoadingButton type="submit" onClick={handleSave}>
                  保存更改
                </LoadingButton>
                <LoadingButton
                  type="button"
                  onClick={handleDelete}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  删除账户
                </LoadingButton>
              </div>
            </form>
          </div>
        </section>

        {/* API 文档 */}
        <section className="space-y-4">
          <h2 className="text-2xl font-semibold text-foreground">API 参考</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-4 py-3 text-left font-medium text-foreground">属性</th>
                  <th className="px-4 py-3 text-left font-medium text-foreground">类型</th>
                  <th className="px-4 py-3 text-left font-medium text-foreground">默认值</th>
                  <th className="px-4 py-3 text-left font-medium text-foreground">说明</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr>
                  <td className="px-4 py-3 font-mono text-xs text-foreground">as</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">ElementType</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">"button"</td>
                  <td className="px-4 py-3 text-muted-foreground">要渲染的组件类型</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-mono text-xs text-foreground">loading</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">boolean</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">auto</td>
                  <td className="px-4 py-3 text-muted-foreground">手动控制 loading 状态</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-mono text-xs text-foreground">loadingText</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">string</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">children</td>
                  <td className="px-4 py-3 text-muted-foreground">加载时显示的文本</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-mono text-xs text-foreground">loadingIcon</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">ReactNode</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">默认 spinner</td>
                  <td className="px-4 py-3 text-muted-foreground">自定义加载图标</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-mono text-xs text-foreground">onClick</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">Function</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">-</td>
                  <td className="px-4 py-3 text-muted-foreground">点击处理函数，支持 Promise</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-mono text-xs text-foreground">disabled</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">boolean</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">false</td>
                  <td className="px-4 py-3 text-muted-foreground">是否禁用按钮</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}
