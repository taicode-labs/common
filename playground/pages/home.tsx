import { PageHeader, Section, DemoBox } from './App'
import { Text } from '@taicode/common-web/catalyst/text'
import { Button } from '@taicode/common-web/catalyst/button'

export function HomePage() {
  return (
    <div>
      <PageHeader
        title="欢迎来到 @taicode/common-web Playground"
        description="这是一个用于测试和展示 @taicode/common-web 包中所有组件和功能的交互式演示平台"
      />

      <Section
        title="关于这个项目"
        description="探索和测试各种 UI 组件、Hooks 和工具函数"
      >
        <DemoBox>
          <Text>
            <strong>@taicode/common-web</strong> 是一个功能丰富的 React 组件库,包含:
          </Text>
          <ul className="list-disc list-inside space-y-2 text-zinc-700 dark:text-zinc-300">
            <li>
              <strong>Catalyst UI 组件</strong> - 29 个精心设计的 UI 组件,基于 Headless UI 和 Tailwind CSS
            </li>
            <li>
              <strong>React Hooks</strong> - 实用的自定义 Hooks,如 useObserver
            </li>
            <li>
              <strong>缓存工具</strong> - Cache API 和 Side Cache 实现
            </li>
            <li>
              <strong>Toaster</strong> - 优雅的通知系统
            </li>
            <li>
              <strong>Service</strong> - 服务层抽象
            </li>
          </ul>
        </DemoBox>
      </Section>

      <Section title="快速开始">
        <DemoBox title="如何使用">
          <Text className="mb-4">
            使用左侧导航栏浏览不同的组件和功能。每个页面都包含:
          </Text>
          <ul className="list-disc list-inside space-y-2 text-zinc-700 dark:text-zinc-300">
            <li>实时交互演示</li>
            <li>可复制的代码示例</li>
            <li>详细的使用说明</li>
            <li>最佳实践建议</li>
          </ul>
          <div className="mt-6">
            <Button href="#" color="blue">
              开始探索
            </Button>
          </div>
        </DemoBox>
      </Section>

      <Section title="技术栈">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <DemoBox title="核心技术">
            <ul className="space-y-2 text-zinc-700 dark:text-zinc-300">
              <li>⚛️ React 18+</li>
              <li>🎨 Tailwind CSS</li>
              <li>🎭 Headless UI</li>
              <li>📦 TypeScript</li>
            </ul>
          </DemoBox>

          <DemoBox title="开发工具">
            <ul className="space-y-2 text-zinc-700 dark:text-zinc-300">
              <li>⚡ Vite</li>
              <li>🧪 Vitest</li>
              <li>📝 ESLint</li>
              <li>🎯 Prettier</li>
            </ul>
          </DemoBox>
        </div>
      </Section>
    </div>
  )
}
