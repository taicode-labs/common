# LoadingButton 组件

通用的 Loading Button 组件，支持任意第三方组件，自动处理异步操作的加载状态。

## 特性

- ✅ **自动 Loading 检测**: 自动识别 async/await 操作并显示 loading 状态
- ✅ **多态组件支持**: 通过 `as` prop 支持任意按钮组件
- ✅ **完全可定制**: 自定义 loading 图标、文本和样式
- ✅ **TypeScript 支持**: 完整的类型推导和类型安全
- ✅ **shadcn 风格**: 使用 CSS 变量，易于主题定制

## 安装

```bash
npm install @taicode/common-web
```

## 基础用法

### 自动 Loading

组件会自动检测 `onClick` 返回的 Promise，在异步操作期间显示 loading 状态：

```tsx
import { LoadingButton } from '@taicode/common-web/components/loading-button'

function MyComponent() {
  const handleSave = async () => {
    await fetch('/api/save', { method: 'POST' })
  }

  return (
    <LoadingButton onClick={handleSave}>
      保存
    </LoadingButton>
  )
}
```

### 使用自定义组件 (as prop)

通过 `as` 参数支持任意按钮组件，保持原组件的样式和功能：

```tsx
import { LoadingButton } from '@taicode/common-web/components/loading-button'
import { Button } from '@/components/ui/button' // 你的按钮组件

function MyComponent() {
  return (
    <LoadingButton as={Button} onClick={async () => await save()}>
      保存
    </LoadingButton>
  )
}
```

### 手动控制 Loading

通过 `loading` prop 手动控制加载状态：

```tsx
import { LoadingButton } from '@taicode/common-web/components/loading-button'

function MyComponent() {
  const [loading, setLoading] = useState(false)

  const handleClick = () => {
    setLoading(true)
    // ... your logic
    setLoading(false)
  }

  return (
    <LoadingButton loading={loading} onClick={handleClick}>
      提交
    </LoadingButton>
  )
}
```

### 自定义 Loading 显示

自定义 loading 图标和文本：

```tsx
<LoadingButton
  loadingIcon={<MySpinner />}
  loadingText="处理中..."
  onClick={async () => await process()}
>
  处理数据
</LoadingButton>
```

## 更多示例

### 使用不同的 HTML 元素

```tsx
<LoadingButton
  as="a"
  href="#"
  onClick={async () => await download()}
>
  下载文件
</LoadingButton>
```

### 表单提交

```tsx
<form onSubmit={(e) => e.preventDefault()}>
  <LoadingButton type="submit" onClick={async () => await submitForm()}>
    提交表单
  </LoadingButton>
</form>
```

### 带确认的删除操作

```tsx
<LoadingButton
  onClick={async () => {
    if (confirm('确定要删除吗？')) {
      await deleteItem()
    }
  }}
  className="bg-destructive text-destructive-foreground"
>
  删除
</LoadingButton>
```

### 与第三方 UI 库集成

#### 使用 Radix UI

```tsx
import * as Dialog from '@radix-ui/react-dialog'
import { LoadingButton } from '@taicode/common-web/components/loading-button'

<Dialog.Root>
  <Dialog.Trigger asChild>
    <LoadingButton>打开对话框</LoadingButton>
  </Dialog.Trigger>
</Dialog.Root>
```

#### 使用 Chakra UI

```tsx
import { Button as ChakraButton } from '@chakra-ui/react'
import { LoadingButton } from '@taicode/common-web/components/loading-button'

<LoadingButton
  as={ChakraButton}
  colorScheme="blue"
  onClick={async () => await save()}
>
  保存
</LoadingButton>
```

#### 使用 Material-UI

```tsx
import { Button as MuiButton } from '@mui/material'
import { LoadingButton } from '@taicode/common-web/components/loading-button'

<LoadingButton
  as={MuiButton}
  variant="contained"
  color="primary"
  onClick={async () => await save()}
>
  保存
</LoadingButton>
```

## API 参考

### Props

| 属性 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `as` | `ElementType` | `"button"` | 要渲染的组件类型 |
| `loading` | `boolean` | `auto` | 手动控制 loading 状态，不传则自动检测 |
| `loadingText` | `string` | `children` | loading 时显示的文本 |
| `loadingIcon` | `ReactNode` | 默认 spinner | 自定义 loading 图标 |
| `onClick` | `(e) => void \| Promise<void>` | - | 点击处理函数，支持同步和异步 |
| `disabled` | `boolean` | `false` | 是否禁用按钮 |
| `className` | `string` | `""` | 自定义类名 |
| ...rest | - | - | 其他 props 会传递给底层组件 |

### 默认样式

当不使用 `as` prop 时（即使用默认 button），组件会应用以下 shadcn 风格样式：

- 使用 `--primary` 和 `--primary-foreground` CSS 变量
- 使用 `--radius` 圆角变量
- 使用 `--ring` focus 环变量
- loading 和 disabled 状态有对应的视觉反馈

### 样式定制

在全局 CSS 中定义 shadcn 变量：

```css
:root {
  --radius: 0.625rem;
  --primary: oklch(0.205 0 0);
  --primary-foreground: oklch(0.985 0 0);
  --ring: oklch(0.708 0 0);
}
```

或者通过 className 完全自定义：

```tsx
<LoadingButton
  className="rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
  onClick={async () => await save()}
>
  自定义样式
</LoadingButton>
```

## TypeScript 支持

组件完全支持 TypeScript，会根据 `as` prop 正确推导类型：

```tsx
// 使用默认 button，获得 ButtonHTMLAttributes
<LoadingButton onClick={(e) => console.log(e.currentTarget)} />

// 使用 anchor，获得 AnchorHTMLAttributes
<LoadingButton as="a" href="#" target="_blank" />

// 使用自定义组件，获得该组件的 props
<LoadingButton as={CustomButton} customProp="value" />
```

## 注意事项

1. **异步检测**: 组件通过检测 `onClick` 返回值是否为 Promise 来自动管理 loading 状态
2. **禁用冒泡**: loading 期间会阻止点击事件，防止重复提交
3. **错误处理**: 异步操作失败不会影响 loading 状态重置
4. **TypeScript**: 强烈建议使用 TypeScript 以获得完整的类型安全

## 最佳实践

### 1. 异步操作使用 async/await

```tsx
// ✅ 推荐
<LoadingButton onClick={async () => {
  await api.save()
}}>保存</LoadingButton>

// ❌ 不推荐（loading 状态不会自动管理）
<LoadingButton onClick={() => {
  api.save() // 没有 await
}}>保存</LoadingButton>
```

### 2. 错误处理

```tsx
<LoadingButton onClick={async () => {
  try {
    await api.save()
    toast.success('保存成功')
  } catch (error) {
    toast.error('保存失败')
    // error 会导致 loading 状态自动重置
  }
}}>保存</LoadingButton>
```

### 3. 条件渲染

```tsx
<LoadingButton
  onClick={async () => {
    if (!validate()) return // 不会触发 loading
    await save()            // 只有实际执行异步操作时才 loading
  }}
>
  保存
</LoadingButton>
```

### 4. 与状态管理配合

```tsx
// 结合 React Query
const mutation = useMutation(saveData)

<LoadingButton
  loading={mutation.isPending}
  onClick={() => mutation.mutate()}
>
  保存
</LoadingButton>
```

## 迁移指南

### 从旧版本迁移

如果你之前使用的是带 `color` 和 `outline` 等样式 props 的版本，新版本更加灵活：

```tsx
// 旧版本
<LoadingButton color="blue" outline onClick={handleSave}>
  保存
</LoadingButton>

// 新版本 - 使用 className
<LoadingButton
  className="border-2 border-primary bg-transparent text-primary hover:bg-primary hover:text-primary-foreground"
  onClick={handleSave}
>
  保存
</LoadingButton>

// 或者使用自定义组件
<LoadingButton as={YourOutlineButton} onClick={handleSave}>
  保存
</LoadingButton>
```

## 相关链接

- [Playground 演示](../../../playground/pages/loading-button/LoadingButtonDemo.tsx)
- [源代码](./index.tsx)
