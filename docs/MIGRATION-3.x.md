# Common 3.x 迁移指南

从 `@taicode/common-web` 2.x 迁移到 3.x 的完整指南。

---

## 📋 目录

- [概述](#概述)
- [主要变化](#主要变化)
- [迁移步骤](#迁移步骤)
- [组件替换对照表](#组件替换对照表)
- [常见问题](#常见问题)
- [示例代码](#示例代码)

---

## 概述

### 为什么要升级到 3.x？

**3.x 的核心改进**：
- ✅ **零 Catalyst 依赖** - 移除所有 Catalyst 组件（27 个）
- ✅ **包体积优化** - 平均减少 40-50% 体积
- ✅ **现代化 UI** - 基于 shadcn UI（Radix UI + Tailwind CSS）
- ✅ **更好的类型安全** - 改进 TypeScript 类型定义
- ✅ **统一设计语言** - 与 Account、Release、Expense 项目统一

### 升级时机

**推荐升级**：
- 🆕 新项目 - 直接使用 3.x
- 🔄 正在进行 UI 重构 - 配合重构一起升级
- 📦 需要优化包体积 - 立即升级

**可以等待**：
- ✅ 项目稳定运行 - 不着急升级
- 🕐 资源有限 - 等有空闲时间再升级

---

## 主要变化

### Breaking Changes

#### 1. 移除所有 Catalyst 组件

**移除的组件（27 个）**：

**布局组件 (3)**:
- `auth-layout`, `sidebar-layout`, `stacked-layout`

**表单组件 (9)**:
- `input`, `textarea`, `select`, `combobox`, `listbox`
- `checkbox`, `radio`, `switch`, `fieldset`

**导航组件 (3)**:
- `sidebar`, `navbar`, `pagination`

**交互组件 (5)**:
- `button`, `dropdown`, `dialog`, `link`, `badge`

**展示组件 (7)**:
- `alert`, `avatar`, `table`, `description-list`, `heading`
- `text`, `divider`

**替代方案**: 使用 [shadcn/ui](https://ui.shadcn.com/)

#### 2. 保留的业务组件（8 个）

这些组件在 3.x 中继续保留：

| 组件 | 说明 | 变化 |
|------|------|------|
| `LoadingButton` | 带加载状态的按钮 | ✅ 无变化 |
| `Signin` | 登录流程组件 | ✅ 无变化 |
| `Toaster` | 通知组件 | 🔄 基于 sonner |
| `Service` | 服务状态管理 | ✅ 无变化 |
| `SizeProvider` | 尺寸监听 Hook | ✅ 无变化 |
| `CacheAPI` | 浏览器缓存工具 | ✅ 无变化 |
| `SideCache` | 副作用缓存 | ✅ 无变化 |
| `useObserver` | MobX observer hook | ✅ 无变化 |

**这些组件可以直接使用，无需修改！**

#### 3. 依赖变化

**移除的依赖**:
- `@headlessui/react` - Catalyst 底层依赖

**新增的依赖**:
- `sonner` - Toast 通知库
- `@radix-ui/*` - shadcn UI 底层（通过 shadcn 安装）

---

## 迁移步骤

### 步骤 1: 升级 common-web

```bash
# 升级到 3.x
npm install @taicode/common-web@3.x

# 或指定具体版本
npm install @taicode/common-web@3.0.0
```

### 步骤 2: 初始化 shadcn UI

如果项目还没有安装 shadcn，执行初始化：

```bash
# 初始化 shadcn
npx shadcn@latest init
```

**配置选项**（推荐）：
```
✔ Which style would you like to use? › Default
✔ Which color would you like to use as base color? › Zinc
✔ Would you like to use CSS variables for colors? › yes
✔ Where is your global CSS file? › src/index.css
✔ Would you like to use CSS variables for colors? › yes
✔ Are you using a custom tailwind prefix eg. tw-? › (leave blank)
✔ Where is your tailwind.config.js located? › tailwind.config.js
✔ Configure the import alias for components: › @/components
✔ Configure the import alias for utils: › @/lib/utils
✔ Are you using React Server Components? › no
```

### 步骤 3: 安装需要的 shadcn 组件

根据项目使用的 Catalyst 组件，安装对应的 shadcn 组件：

```bash
# 常用组件
npx shadcn@latest add button
npx shadcn@latest add input
npx shadcn@latest add select
npx shadcn@latest add table
npx shadcn@latest add dialog
npx shadcn@latest add badge
npx shadcn@latest add form

# 一次性安装多个
npx shadcn@latest add button input select table dialog badge form
```

### 步骤 4: 替换组件导入

**替换前（2.x）**:
```typescript
import { Button, Input, Table } from '@taicode/common-web/catalyst'
```

**替换后（3.x）**:
```typescript
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table } from '@/components/ui/table'
```

### 步骤 5: 更新组件 Props

shadcn 组件的 API 可能与 Catalyst 略有不同，需要调整 props。

**示例：Button 组件**

**Catalyst (2.x)**:
```tsx
<Button color="primary" onClick={handleClick}>
  提交
</Button>
```

**shadcn (3.x)**:
```tsx
<Button variant="default" onClick={handleClick}>
  提交
</Button>
```

详细的 props 对照请参考[组件替换对照表](#组件替换对照表)。

### 步骤 6: 测试和验证

```bash
# 运行类型检查
npm run typecheck

# 运行构建
npm run build

# 运行测试
npm test

# 启动开发服务器
npm run dev
```

---

## 组件替换对照表

### 表单组件

#### Button

**Catalyst → shadcn**:
```tsx
// 2.x
import { Button } from '@taicode/common-web/catalyst'
<Button color="primary">提交</Button>
<Button color="secondary">取消</Button>
<Button outline>轮廓</Button>

// 3.x
import { Button } from '@/components/ui/button'
<Button variant="default">提交</Button>
<Button variant="secondary">取消</Button>
<Button variant="outline">轮廓</Button>
```

**Props 对照**:
| Catalyst (2.x) | shadcn (3.x) |
|---------------|-------------|
| `color="primary"` | `variant="default"` |
| `color="secondary"` | `variant="secondary"` |
| `outline` | `variant="outline"` |
| - | `variant="ghost"` |
| - | `variant="link"` |

#### Input

**Catalyst → shadcn**:
```tsx
// 2.x
import { Input } from '@taicode/common-web/catalyst'
<Input name="email" placeholder="邮箱" />

// 3.x
import { Input } from '@/components/ui/input'
<Input name="email" placeholder="邮箱" />
```

**API 基本兼容**，直接替换即可。

#### Select

**Catalyst → shadcn**:
```tsx
// 2.x
import { Select } from '@taicode/common-web/catalyst'
<Select name="type">
  <option value="1">选项1</option>
  <option value="2">选项2</option>
</Select>

// 3.x
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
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

**⚠️ 注意**: shadcn Select 是组合式组件，API 有较大变化。

#### Checkbox

**Catalyst → shadcn**:
```tsx
// 2.x
import { Checkbox } from '@taicode/common-web/catalyst'
<Checkbox name="agree" />

// 3.x
import { Checkbox } from '@/components/ui/checkbox'
<Checkbox name="agree" />
```

#### Switch

**Catalyst → shadcn**:
```tsx
// 2.x
import { Switch } from '@taicode/common-web/catalyst'
<Switch checked={enabled} onChange={setEnabled} />

// 3.x
import { Switch } from '@/components/ui/switch'
<Switch checked={enabled} onCheckedChange={setEnabled} />
```

**⚠️ Props 变化**:
- `onChange` → `onCheckedChange`

### 展示组件

#### Table

**Catalyst → shadcn**:
```tsx
// 2.x
import { Table, TableHead, TableBody, TableRow, TableCell } from '@taicode/common-web/catalyst'
<Table>
  <TableHead>
    <TableRow>
      <TableCell>名称</TableCell>
    </TableRow>
  </TableHead>
  <TableBody>
    <TableRow>
      <TableCell>数据</TableCell>
    </TableRow>
  </TableBody>
</Table>

// 3.x
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table'
<Table>
  <TableHeader>
    <TableRow>
      <TableHead>名称</TableHead>
    </TableRow>
  </TableHeader>
  <TableBody>
    <TableRow>
      <TableCell>数据</TableCell>
    </TableRow>
  </TableBody>
</Table>
```

**⚠️ 注意**:
- `TableHead`（组件）→ `TableHeader`
- `TableCell`（表头）→ `TableHead`

#### Badge

**Catalyst → shadcn**:
```tsx
// 2.x
import { Badge } from '@taicode/common-web/catalyst'
<Badge color="success">成功</Badge>

// 3.x
import { Badge } from '@/components/ui/badge'
<Badge variant="default">成功</Badge>
<Badge variant="secondary">次要</Badge>
<Badge variant="outline">轮廓</Badge>
```

#### Dialog

**Catalyst → shadcn**:
```tsx
// 2.x
import { Dialog } from '@taicode/common-web/catalyst'
<Dialog open={isOpen} onClose={setIsOpen}>
  <Dialog.Title>标题</Dialog.Title>
  <Dialog.Description>内容</Dialog.Description>
</Dialog>

// 3.x
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
<Dialog open={isOpen} onOpenChange={setIsOpen}>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>标题</DialogTitle>
      <DialogDescription>内容</DialogDescription>
    </DialogHeader>
  </DialogContent>
</Dialog>
```

**⚠️ Props 变化**:
- `onClose` → `onOpenChange`

### 布局组件

#### Sidebar

**Catalyst → shadcn**:
```tsx
// 2.x
import { Sidebar } from '@taicode/common-web/catalyst'
<Sidebar>
  <Sidebar.Item>...</Sidebar.Item>
</Sidebar>

// 3.x
import { Sidebar, SidebarContent, SidebarGroup } from '@/components/ui/sidebar'
<Sidebar>
  <SidebarContent>
    <SidebarGroup>
      ...
    </SidebarGroup>
  </SidebarContent>
</Sidebar>
```

### 其他组件

#### Heading & Text

**Catalyst → HTML 标签**:
```tsx
// 2.x
import { Heading, Text } from '@taicode/common-web/catalyst'
<Heading level={1}>标题</Heading>
<Text>内容</Text>

// 3.x - 直接使用 HTML + Tailwind
<h1 className="text-2xl font-bold">标题</h1>
<p className="text-gray-700">内容</p>
```

#### Divider

**Catalyst → shadcn Separator**:
```tsx
// 2.x
import { Divider } from '@taicode/common-web/catalyst'
<Divider />

// 3.x
import { Separator } from '@/components/ui/separator'
<Separator />
```

---

## 常见问题

### 1. 为什么要移除 Catalyst？

**原因**：
- Catalyst 依赖 @headlessui/react，增加包体积
- 社区生态不如 Radix UI 活跃
- shadcn/ui 提供了更好的开发体验和定制性
- 与 Account、Release、Expense 项目统一技术栈

### 2. 升级会影响现有功能吗？

**业务组件不受影响**：
- `LoadingButton`, `Signin`, `Toaster` 等保留组件 API 不变
- 只需要替换 UI 组件（Button, Input, Table 等）

**时间成本**：
- 小型项目：1-2 小时
- 中型项目：半天
- 大型项目：1-2 天

### 3. 可以渐进式升级吗？

**可以！**

1. **先升级 common-web 到 3.x**
2. **保留 Catalyst（临时兼容）**：
   ```bash
   npm install @headlessui/react
   ```
3. **逐步替换组件**：
   - 一次替换一个页面
   - 一次替换一个组件类型
4. **完成后移除 Catalyst**

### 4. shadcn 配置与项目冲突怎么办？

**调整配置路径**：

```bash
# 自定义路径
npx shadcn@latest init --components-path="src/ui"
```

**修改 `components.json`**:
```json
{
  "aliases": {
    "components": "@/ui",
    "utils": "@/lib/utils"
  }
}
```

### 5. 遇到类型错误怎么办？

**常见原因**：
- shadcn 组件 props 类型不匹配
- 导入路径错误

**解决方案**：
```typescript
// 使用显式类型
import type { ButtonProps } from '@/components/ui/button'

// 或临时使用 any（不推荐）
const button = Button as any
```

### 6. 包体积没有减少？

**检查清单**：
- ✅ 移除了 `@headlessui/react` 依赖？
- ✅ 没有残留的 Catalyst 导入？
- ✅ 运行了 `npm run build`？

**验证**：
```bash
# 分析包体积
npm run build
ls -lh dist/
```

---

## 示例代码

### 完整表单示例

**2.x (Catalyst)**:
```tsx
import { Input, Button, Select } from '@taicode/common-web/catalyst'

function UserForm() {
  return (
    <form>
      <Input name="name" placeholder="姓名" />
      <Select name="role">
        <option value="admin">管理员</option>
        <option value="user">用户</option>
      </Select>
      <Button color="primary" type="submit">提交</Button>
    </form>
  )
}
```

**3.x (shadcn)**:
```tsx
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

function UserForm() {
  return (
    <form>
      <Input name="name" placeholder="姓名" />
      <Select name="role">
        <SelectTrigger>
          <SelectValue placeholder="选择角色" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="admin">管理员</SelectItem>
          <SelectItem value="user">用户</SelectItem>
        </SelectContent>
      </Select>
      <Button variant="default" type="submit">提交</Button>
    </form>
  )
}
```

### 表格示例

**2.x (Catalyst)**:
```tsx
import { Table, TableHead, TableBody, TableRow, TableCell } from '@taicode/common-web/catalyst'

function UserTable({ users }) {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableCell>姓名</TableCell>
          <TableCell>角色</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {users.map(user => (
          <TableRow key={user.id}>
            <TableCell>{user.name}</TableCell>
            <TableCell>{user.role}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
```

**3.x (shadcn)**:
```tsx
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table'

function UserTable({ users }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>姓名</TableHead>
          <TableHead>角色</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map(user => (
          <TableRow key={user.id}>
            <TableCell>{user.name}</TableCell>
            <TableCell>{user.role}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
```

---

## 参考资源

- [shadcn/ui 官方文档](https://ui.shadcn.com/)
- [Radix UI 文档](https://www.radix-ui.com/)
- [Tailwind CSS 文档](https://tailwindcss.com/)
- [Common 3.x 重构计划](../product/designs/3x-reconstruction.md)
- [Catalyst 依赖分析](../product/reports/2026-02-10-catalyst-dependency-analysis.md)

---

## 需要帮助？

**遇到问题**：
1. 查看 [FAQ 文档](./FAQ.md)
2. 查看 [组件分类决策](../product/reports/2026-02-10-component-classification.md)
3. 参考 [Expense 项目迁移案例](../../expense/product/reports/catalyst-to-shadcn-migration-completion.md)

**联系支持**：
- 📧 邮件：support@taicode.com
- 💬 内部讨论：Taicode 开发群

---

**文档版本**: 1.0.0  
**更新时间**: 2026-02-10  
**维护人**: 小来子 🫡
