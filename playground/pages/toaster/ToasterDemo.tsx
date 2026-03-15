import { PageHeader, Section, DemoBox } from '../App'
import { LoadingButton } from '@taicode/common-web/loading-button'
import { Toaster } from '@taicode/common-web/toaster'
import { SystemError, UserError } from '@taicode/common-base/error'
import {
  WifiIcon,
  ExclamationTriangleIcon,
  ClockIcon,
  InformationCircleIcon,
  CheckCircleIcon,
  ExclamationCircleIcon
} from '@heroicons/react/24/outline'

export function ToasterDemo() {
  const handleThrowUserError = () => {
    throw new UserError('NETWORK_ERROR', undefined, '网络连接失败')
  }

  const handleThrowSystemError = () => {
    throw new SystemError('INTERNAL_SERVER_ERROR', undefined, '服务器内部错误')
  }

  const handleAsyncError = async () => {
    await new Promise(resolve => setTimeout(resolve, 1000))
    throw new UserError('VALIDATION_ERROR', undefined, '数据验证失败')
  }

  const handleShowInfo = () => {
    Toaster.info(
      <span>这是一条信息提示</span>
    )
  }

  const handleShowSuccess = () => {
    Toaster.success(
      <span>操作成功完成！</span>
    )
  }

  const handleShowWarning = () => {
    Toaster.warning(
      <span>请注意：这是一条警告信息</span>
    )
  }

  return (
    <Toaster
      messages={{
        'NETWORK_ERROR': '网络连接失败,请检查您的网络设置',
        'VALIDATION_ERROR': '输入数据验证失败,请检查您的输入',
        'INTERNAL_SERVER_ERROR': '服务器内部错误,请稍后重试',
      }}
      defaultMessage="发生了一个错误"
    >
      <div>
        <PageHeader
          title="Toaster 通知"
          description="优雅的错误提示和通知系统,自动捕获和展示错误"
        />

        <Section title="手动通知" description="使用 Toaster 的静态方法显示各种类型的通知">
          <DemoBox>
            <div className="space-y-4">
              <div>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 mb-2">
                  点击下面的按钮显示不同类型的通知:
                </p>
                <div className="flex flex-wrap gap-4">
                  <LoadingButton
                    onClick={handleShowInfo}
                    className="bg-blue-600 hover:bg-blue-700"
                  >
                    <InformationCircleIcon className="w-4 h-4" />
                    信息通知
                  </LoadingButton>
                  <LoadingButton
                    onClick={handleShowSuccess}
                    className="bg-green-600 hover:bg-green-700"
                  >
                    <CheckCircleIcon className="w-4 h-4" />
                    成功通知
                  </LoadingButton>
                  <LoadingButton
                    onClick={handleShowWarning}
                    className="bg-yellow-600 hover:bg-yellow-700"
                  >
                    <ExclamationCircleIcon className="w-4 h-4" />
                    警告通知
                  </LoadingButton>
                </div>
              </div>
            </div>
          </DemoBox>
        </Section>

        <Section title="自动错误捕获" description="Toaster 会自动捕获应用中的错误并显示友好的提示">
          <DemoBox>
            <div className="space-y-4">
              <div>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 mb-2">
                  点击下面的按钮触发不同类型的错误:
                </p>
                <div className="flex flex-wrap gap-4">
                  <LoadingButton
                    onClick={handleThrowUserError}
                    className="bg-red-600 hover:bg-red-700"
                  >
                    <WifiIcon className="w-4 h-4" />
                    触发用户错误 (网络)
                  </LoadingButton>
                  <LoadingButton
                    onClick={handleThrowSystemError}
                    className="bg-red-600 hover:bg-red-700"
                  >
                    <ExclamationTriangleIcon className="w-4 h-4" />
                    触发系统错误
                  </LoadingButton>
                  <LoadingButton
                    onClick={handleAsyncError}
                    className="bg-red-600 hover:bg-red-700"
                  >
                    <ClockIcon className="w-4 h-4" />
                    触发异步错误
                  </LoadingButton>
                </div>
              </div>
            </div>
          </DemoBox>
        </Section>

        <Section title="使用方式">
          <DemoBox>
            <div className="prose dark:prose-invert max-w-none">
              <h4 className="text-lg font-semibold mb-2">1. 自动错误捕获</h4>
              <p className="text-zinc-600 dark:text-zinc-400 mb-4">
                Toaster 组件会在应用的顶层监听全局错误事件和未处理的 Promise 拒绝。
                当检测到 <code>UserError</code> 或 <code>SystemError</code> 时,
                会自动显示相应的错误提示。
              </p>

              <h4 className="text-lg font-semibold mb-2">2. 手动调用通知</h4>
              <p className="text-zinc-600 dark:text-zinc-400 mb-2">
                使用静态方法显示各种类型的通知:
              </p>
              <ul className="list-disc list-inside space-y-1 text-sm text-zinc-600 dark:text-zinc-400 mb-4">
                <li><code>Toaster.info(content)</code> - 显示信息通知</li>
                <li><code>Toaster.success(content)</code> - 显示成功通知</li>
                <li><code>Toaster.warning(content)</code> - 显示警告通知</li>
              </ul>

              <h4 className="text-lg font-semibold mt-4 mb-2">特点:</h4>
              <ul className="list-disc list-inside space-y-2 text-zinc-600 dark:text-zinc-400">
                <li>🎯 自动捕获同步和异步错误</li>
                <li>💬 可自定义错误消息</li>
                <li>🎨 优雅的 UI 设计</li>
                <li>⚡ 自动消失或手动关闭</li>
                <li>📍 可配置显示位置</li>
                <li>🔔 支持 info、success、warning 等多种类型</li>
              </ul>
            </div>
          </DemoBox>
        </Section>

        <Section title="错误类型">
          <DemoBox>
            <div className="space-y-4">
              <div>
                <h4 className="font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
                  UserError (用户错误)
                </h4>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 mb-2">
                  由用户操作引起的错误,通常可以通过修改输入或操作来解决:
                </p>
                <ul className="list-disc list-inside space-y-1 text-sm text-zinc-600 dark:text-zinc-400">
                  <li>NetworkError - 网络连接错误</li>
                  <li>ValidationError - 数据验证错误</li>
                  <li>Unauthorized - 未授权访问</li>
                  <li>NotFound - 资源未找到</li>
                </ul>
              </div>
              <div>
                <h4 className="font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
                  SystemError (系统错误)
                </h4>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 mb-2">
                  由系统或服务端引起的错误,通常需要开发者介入:
                </p>
                <ul className="list-disc list-inside space-y-1 text-sm text-zinc-600 dark:text-zinc-400">
                  <li>InternalServerError - 服务器内部错误</li>
                  <li>DatabaseError - 数据库错误</li>
                  <li>ServiceUnavailable - 服务不可用</li>
                </ul>
              </div>
            </div>
          </DemoBox>
        </Section>
      </div>
    </Toaster>
  )
}
