# Common 3.x 常见问题 (FAQ)

关于 `@taicode/common-web` 3.x 的常见问题解答。

---

## 📋 目录

- [升级相关](#升级相关)
- [组件替换](#组件替换)
- [shadcn UI](#shadcn-ui)
- [构建和打包](#构建和打包)
- [类型和 TypeScript](#类型和-typescript)
- [性能优化](#性能优化)
- [故障排查](#故障排查)

---

## 升级相关

### Q: 为什么要升级到 3.x？

**A**: 主要原因：
1. **包体积优化** - 减少 40-50% 体积
2. **移除 Catalyst 依赖** - 减少依赖复杂度
3. **现代化 UI** - 基于 Radix UI（更好的可访问性）
4. **统一技术栈** - 与 Account、Release、Expense 项目一致
5. **更好的开发体验** - shadcn 组件更灵活、可定制

### Q: 2.x 还会维护吗？

**A**: 不会。

- ❌ 2.x 已停止维护
- ✅ 3.x 是当前稳定版本
- 🆕 未来新功能只会在 3.x 上开发

**建议**: 尽快升级到 3.x。

### Q: 升级会破坏现有功能吗？

**A**: 取决于你的使用方式。

**不会受影响的**：
- ✅ 业务组件（LoadingButton, Signin, Toaster 等）
- ✅ Hooks（useSizeProvider, useObserver 等）
- ✅ 工具函数（CacheAPI, SideCache 等）

**需要替换的**：
- ❌ Catalyst UI 组件（Button, Input, Table 等）

**时间成本**：
- 小项目：1-2 小时
- 中项目：半天
- 大项目：1-2 天

### Q: 可以先升级部分功能吗？

**A**: 可以，渐进式升级。

**步骤**：
1. 升级 `@taicode/common-web` 到 3.x
2. 临时安装 `@headlessui/react` 保持 Catalyst 可用
3. 逐个页面替换组件
4. 完成后移除 Catalyst 残留

**示例**：
```bash
# 1. 升级 common-web
npm install @taicode/common-web@3.x

# 2. 临时保留 Catalyst 依赖
npm install @headlessui/react

# 3. 逐步替换组件...

# 4. 最后移除
npm uninstall @headlessui/react
```

---

## 组件替换

### Q: Catalyst Button 用什么替换？

**A**: 使用 shadcn Button。

```bash
# 安装
npx shadcn@latest add button
```

```tsx
// 替换前
import { Button } from '@taicode/common-web/catalyst'
<Button color="primary">提交</Button>

// 替换后
import { Button } from '@/components/ui/button'
<Button variant="default">提交</Button>
```

**Props 对照**：
- `color="primary"` → `variant="default"`
- `color="secondary"` → `variant="secondary"`
- `outline` → `variant="outline"`

### Q: Catalyst Table 怎么迁移？

**A**: shadcn Table 结构略有不同。

```bash
# 安装
npx shadcn@latest add table
```

**关键变化**：
- `TableHead`（组件）→ `TableHeader`
- `TableCell`（表头）→ `TableHead`

```tsx
// 替换前
import { Table, TableHead, TableBody, TableRow, TableCell } from '@taicode/common-web/catalyst'
<Table>
  <TableHead>
    <TableRow>
      <TableCell>名称</TableCell>
    </TableRow>
  </TableHead>
  <TableBody>...</TableBody>
</Table>

// 替换后
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table'
<Table>
  <TableHeader>
    <TableRow>
      <TableHead>名称</TableHead>
    </TableRow>
  </TableHeader>
  <TableBody>...</TableBody>
</Table>
```

### Q: Catalyst Select 为什么变复杂了？

**A**: shadcn Select 是组合式组件，更灵活但代码更长。

```tsx
// 替换前
<Select name="type">
  <option value="1">选项1</option>
  <option value="2">选项2</option>
</Select>

// 替换后
<Select name="type">
  <SelectTrigger>
    <SelectValue placeholder="请选择" />
  </SelectTrigger>
  <SelectContent>
    <SelectItem value="1">选项1</SelectItem>
    <SelectItem value="2">选项2</SelectItem>
  </SelectContent>
</Select>
```

**优势**：
- 更好的可访问性
- 更灵活的样式定制
- 更好的键盘导航

### Q: Heading 和 Text 组件呢？

**A**: 直接使用 HTML 标签 + Tailwind CSS。

```tsx
// 替换前
<Heading level={1}>标题</Heading>
<Text>内容</Text>

// 替换后
<h1 className="text-2xl font-bold">标题</h1>
<p className="text-gray-700">内容</p>
```

**推荐样式类**：
```css
/* 标题 */
.h1 { @apply text-3xl font-bold }
.h2 { @apply text-2xl font-semibold }
.h3 { @apply text-xl font-medium }

/* 文本 */
.text-primary { @apply text-gray-900 dark:text-gray-100 }
.text-secondary { @apply text-gray-600 dark:text-gray-400 }
```

---

## shadcn UI

### Q: shadcn 和 Radix UI 是什么关系？

**A**: shadcn 基于 Radix UI。

- **Radix UI** - 无样式组件库（headless UI）
- **shadcn/ui** - 基于 Radix + Tailwind 的样式组件

**关系**：
```
shadcn/ui = Radix UI + Tailwind CSS + 自定义样式
```

### Q: shadcn 组件会被安装到 node_modules 吗？

**A**: 不会！

shadcn 组件会被**复制**到你的项目中：

```
src/
└── components/
    └── ui/
        ├── button.tsx
        ├── input.tsx
        └── table.tsx
```

**优势**：
- ✅ 完全控制组件代码
- ✅ 可以自由修改样式
- ✅ 不依赖外部包版本

### Q: 如何定制 shadcn 组件样式？

**A**: 直接修改组件文件。

```tsx
// src/components/ui/button.tsx
export function Button({ className, ...props }) {
  return (
    <button
      className={cn(
        "bg-primary text-white",  // 修改默认样式
        "hover:bg-primary/90",    // 添加新样式
        className
      )}
      {...props}
    />
  )
}
```

### Q: shadcn 组件可以在多个项目间共享吗？

**A**: 不推荐。

**原因**：
- shadcn 设计为**项目级别**使用
- 每个项目有自己的设计系统

**如果真的需要共享**：
1. 在 common 中封装业务逻辑
2. 每个项目独立管理 shadcn UI

---

## 构建和打包

### Q: 升级后包体积变大了？

**A**: 检查是否有残留依赖。

```bash
# 1. 检查是否还有 Catalyst 导入
grep -r "catalyst" src/

# 2. 检查依赖
npm list @headlessui/react

# 3. 移除残留
npm uninstall @headlessui/react

# 4. 清理缓存
rm -rf node_modules package-lock.json
npm install

# 5. 重新构建
npm run build
```

### Q: 如何验证包体积优化效果？

**A**: 对比构建产物。

```bash
# 构建
npm run build

# 查看体积
ls -lh dist/

# 详细分析（如果使用 Vite）
npm run build -- --mode production
```

**预期效果**：
- Release: 1.53MB → 745KB (-51%)
- Expense: 2.15MB → 1.15MB (-46%)

### Q: shadcn 会增加包体积吗？

**A**: 会，但比 Catalyst 更小。

**对比**：
- Catalyst: 基于 @headlessui/react（~50KB）
- shadcn: 基于 @radix-ui（组件按需引入，总计 ~30KB）

**优化建议**：
- ✅ 只安装需要的组件
- ✅ 使用 Tree Shaking
- ✅ 启用代码分割

---

## 类型和 TypeScript

### Q: 为什么 shadcn 组件类型报错？

**A**: 常见原因和解决方案。

**原因 1: 路径配置错误**

```json
// tsconfig.json
{
  "compilerOptions": {
    "paths": {
      "@/*": ["./src/*"]  // 确保路径正确
    }
  }
}
```

**原因 2: 缺少 @radix-ui 类型**

```bash
npm install -D @types/react @types/react-dom
```

**原因 3: Props 类型不匹配**

```tsx
// 使用显式类型
import type { ButtonProps } from '@/components/ui/button'

const MyButton = (props: ButtonProps) => {
  return <Button {...props} />
}
```

### Q: 如何为自定义组件添加类型？

**A**: 扩展 shadcn 组件类型。

```tsx
import { Button, type ButtonProps } from '@/components/ui/button'

interface LoadingButtonProps extends ButtonProps {
  loading?: boolean
}

export function LoadingButton({ loading, children, ...props }: LoadingButtonProps) {
  return (
    <Button {...props} disabled={loading || props.disabled}>
      {loading ? '加载中...' : children}
    </Button>
  )
}
```

---

## 性能优化

### Q: 升级后页面加载变慢了？

**A**: 检查代码分割。

**问题**：可能所有 shadcn 组件都被打包到一个文件。

**解决**：使用路由级代码分割。

```tsx
// 使用 React.lazy
const UserPage = lazy(() => import('./pages/UserPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))

// 路由配置
<Routes>
  <Route path="/users" element={
    <Suspense fallback={<Loading />}>
      <UserPage />
    </Suspense>
  } />
</Routes>
```

### Q: 如何优化 shadcn 组件性能？

**A**: 几个建议。

**1. 使用 memo 缓存组件**

```tsx
import { memo } from 'react'
import { Button } from '@/components/ui/button'

export const MemoizedButton = memo(Button)
```

**2. 避免内联函数**

```tsx
// ❌ 不好
<Button onClick={() => handleClick(id)}>点击</Button>

// ✅ 好
const onClick = useCallback(() => handleClick(id), [id])
<Button onClick={onClick}>点击</Button>
```

**3. 使用 CSS 变量**

```css
/* 使用 CSS 变量减少样式计算 */
:root {
  --primary: 222.2 47.4% 11.2%;
  --secondary: 210 40% 96.1%;
}
```

---

## 故障排查

### Q: 构建失败，提示找不到模块？

**A**: 检查导入路径。

```bash
# 错误示例
import { Button } from '@taicode/common-web/catalyst'  # ❌ 3.x 中不存在

# 正确示例
import { Button } from '@/components/ui/button'  # ✅
```

**解决步骤**：
1. 全局搜索 `catalyst` 导入
2. 替换为 shadcn 导入
3. 重新构建

### Q: 样式丢失或显示异常？

**A**: 检查 Tailwind 配置。

**确保导入了 shadcn 样式**：

```css
/* src/index.css */
@tailwind base;
@tailwind components;
@tailwind utilities;
```

**确保 Tailwind 扫描 shadcn 组件**：

```js
// tailwind.config.js
module.exports = {
  content: [
    "./src/**/*.{js,ts,jsx,tsx}",
    "./src/components/**/*.{js,ts,jsx,tsx}",  // shadcn 组件
  ]
}
```

### Q: 升级后出现运行时错误？

**A**: 常见错误和解决方案。

**错误 1: `Cannot read property 'useState' of undefined`**

**原因**: React 版本冲突

**解决**:
```bash
npm install react@18 react-dom@18
```

**错误 2: `Invalid hook call`**

**原因**: 多个 React 副本

**解决**:
```bash
npm dedupe
```

**错误 3: `Module not found: @radix-ui/...`**

**原因**: 缺少 Radix UI 依赖

**解决**:
```bash
npx shadcn@latest add button  # 重新安装组件
```

### Q: 测试失败？

**A**: 更新测试配置。

**问题**: shadcn 组件可能依赖浏览器 API。

**解决**: 模拟浏览器环境。

```ts
// vitest.config.ts
export default defineConfig({
  test: {
    environment: 'jsdom',  // 使用 jsdom
    setupFiles: ['./test/setup.ts']
  }
})
```

```ts
// test/setup.ts
import { expect, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => {
  cleanup()
})
```

---

## 更多问题？

### 参考文档
- [迁移指南](./MIGRATION-3.x.md)
- [shadcn/ui 文档](https://ui.shadcn.com/)
- [Radix UI 文档](https://www.radix-ui.com/)

### 联系支持
- 📧 邮件：support@taicode.com
- 💬 内部讨论：Taicode 开发群

---

**文档版本**: 1.0.0  
**更新时间**: 2026-02-10  
**维护人**: 小来子 🫡
