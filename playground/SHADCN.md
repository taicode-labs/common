# Shadcn + Tailwind v4 配置

Playground 已完成 shadcn 和 Tailwind CSS v4 的配置。

## 已完成的配置

### 1. **Tailwind CSS v4**
- ✅ 已安装 `tailwindcss@4.1.14`
- ✅ 已安装 `@tailwindcss/vite@4.1.14`
- ✅ CSS 变量配置在 [pages/index.css](pages/index.css)

### 2. **shadcn 配置**
- ✅ 创建 [components.json](components.json)
- ✅ 创建 [lib/utils.ts](lib/utils.ts) 工具函数
- ✅ 安装 `clsx` 和 `tailwind-merge`
- ✅ 配置路径别名 `@/components` 和 `@/lib`

### 3. **路径别名**

在 [tsconfig.json](tsconfig.json) 中：
```json
{
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["./*"],
      "@/components/*": ["./components/*"],
      "@/lib/*": ["./lib/*"]
    }
  }
}
```

在 [vite.config.ts](vite.config.ts) 中：
```typescript
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './'),
      '@/components': path.resolve(__dirname, './components'),
      '@/lib': path.resolve(__dirname, './lib')
    }
  }
})
```

### 4. **组件更新**
- ✅ 移除了 Catalyst Button 依赖
- ✅ ToasterDemo 使用 LoadingButton 替代
- ✅ 所有组件使用 shadcn CSS 变量

## 使用 shadcn CLI

现在你可以使用 shadcn CLI 添加组件：

```bash
# 进入 playground 目录
cd playground

# 添加 button 组件
npx shadcn@latest add button

# 添加 dialog 组件
npx shadcn@latest add dialog

# 添加其他组件
npx shadcn@latest add card
npx shadcn@latest add input
npx shadcn@latest add label
```

组件将被添加到 `components/ui/` 目录。

## 使用示例

### 1. 使用工具函数

```tsx
import { cn } from '@/lib/utils'

function MyComponent({ className }: { className?: string }) {
  return (
    <div className={cn('base-class', className)}>
      内容
    </div>
  )
}
```

### 2. 使用 CSS 变量

```tsx
function MyButton() {
  return (
    <button className="rounded-[var(--radius)] bg-primary text-primary-foreground">
      点击我
    </button>
  )
}
```

### 3. 使用 shadcn 组件

添加组件后：

```tsx
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

function MyPage() {
  return (
    <Card>
      <Button>点击我</Button>
    </Card>
  )
}
```

## CSS 变量

所有 shadcn CSS 变量已在 [pages/index.css](pages/index.css) 中定义：

- `--background` - 背景色
- `--foreground` - 前景色/文字色
- `--primary` - 主题色
- `--primary-foreground` - 主题色前景色
- `--secondary` - 次要色
- `--muted` - 弱化色
- `--accent` - 强调色
- `--destructive` - 危险/删除色
- `--border` - 边框色
- `--input` - 输入框边框色
- `--ring` - Focus 环颜色
- `--radius` - 圆角大小

支持深色模式（`.dark` 类）。

## 自定义主题

修改 [pages/index.css](pages/index.css) 中的 CSS 变量：

```css
:root {
  /* 修改主题色为蓝色 */
  --primary: 221.2 83.2% 53.3%; /* blue-600 */
  
  /* 修改圆角 */
  --radius: 0.75rem;
}
```

## 注意事项

1. **不要**直接修改 `components/ui/` 中的组件，这些是 shadcn 生成的
2. 需要自定义时，创建新组件包装 shadcn 组件
3. 使用 `cn()` 函数合并类名
4. 优先使用 CSS 变量而不是硬编码颜色

## 目录结构

```
playground/
├── components/          # shadcn 组件目录
│   └── ui/             # 通过 CLI 添加的组件
├── lib/                # 工具函数
│   └── utils.ts        # cn() 等工具
├── pages/              # 页面组件
│   └── index.css       # CSS 变量定义
├── components.json     # shadcn 配置
├── tsconfig.json       # TypeScript 配置
└── vite.config.ts      # Vite 配置
```

## 相关链接

- [shadcn/ui 文档](https://ui.shadcn.com)
- [Tailwind CSS v4 文档](https://tailwindcss.com/docs/v4-beta)
- [CSS 变量配置](pages/index.css)
