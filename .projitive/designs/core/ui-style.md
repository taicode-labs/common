# UI Style

> Visual design conventions for @taicode/common-web components
> Based on: shadcn/ui + Radix UI + Tailwind CSS

---

## Visual Language

### Design Principles

1. **纯工具性**：Common Web 组件为底层工具，不带业务语义
2. **可定制性**：通过 Props/Tailwind class 覆盖默认样式
3. **无品牌色**：组件默认无色，避免污染业务主题

### Typography

| 场景 | 规范 |
|------|------|
| 组件内部文字 | 继承上下文 |
| 辅助文字 | `text-xs text-muted-foreground` |

### Spacing

- 组件内间距：Tailwind 默认间距体系
- 组件外间距：由 Consumer 控制在布局中

### Color

使用 Radix Colors，通过 Tailwind CSS 变量引用，组件本身不预设主色：

```
背景: bg-background
边框: border-border
主色: text-foreground
辅色: text-muted-foreground
```

## Components

### 基础组件库

| 组件 | 文件 | 用途 |
|------|------|------|
| LoadingButton | `loading-button/index.tsx` | 带 Loading 状态的多态按钮 |
| SignIn | `signin/index.tsx` | 登录态守卫与弹窗 |
| Toaster | `toaster/index.tsx` | 全局错误捕获 + Toast 通知 |
| SideCache | `side-cache/side-cache.ts` | MobX 响应式内存缓存 |
| CacheApi | `cache-api/cache-api.ts` | API 请求缓存封装 |
| SizeProvider | `size-provider/size-provider.tsx` | 元素尺寸响应式 Provider |
| useObserver | `use-observer/use-observer.ts` | MobX 响应式 Hook |
| service | `service/service.ts` | DI + MobX 服务层集成 |

### 组件行为规范

- **LoadingButton**：接受 `loading` prop，显示 spinner 并禁用交互
- **Toaster**：通过 `toaster.success()` / `toaster.error()` 调用
- **SignIn**：登录守卫，检测未登录自动跳转

---

## Component Detail

### LoadingButton

**用途**：带 Loading 状态的**多态按钮**，支持任意组件作为基础，支持自动 loading 状态管理。

**文件**：`packages/web/source/loading-button/index.tsx`

**Props**：

| Prop | 类型 | 说明 |
|------|------|------|
| `as` | `ElementType` | 多态：渲染为指定组件，默认为 `button` |
| `loading` | `boolean` | 手动控制 loading 状态（可选，不传则自动管理） |
| `loadingText` | `string` | Loading 期间显示的文案，默认为 children |
| `loadingIcon` | `React.ReactNode` | 自定义 loading 图标，默认 SVG spinner |
| `onClick` | `(event) => void \| Promise<void>` | 点击处理器，返回 Promise-like 时自动管理 loading |
| `disabled` | `boolean` | 禁用状态 |

**自动 loading 管理**：当 `onClick` 返回 `PromiseLike` 时，组件自动在 Promise resolve/reject 时切换 loading 状态，异常不捕获（让全局 Toaster 处理）。

**使用示例**：

```tsx
// 默认 button，自动 loading
<LoadingButton onClick={async () => await save()}>
  保存
</LoadingButton>

// 使用自定义组件
<LoadingButton as={MyButton} onClick={async () => await save()}>
  保存
</LoadingButton>

// 手动控制 loading
<LoadingButton loading={isLoading}>
  保存
</LoadingButton>
```

---

### SignIn (SigninDialogProvider / useSignin)

**用途**：OAuth 扫码登录的 React 组件封装，提供登录弹窗状态管理和 Context API。

**文件**：`packages/web/source/signin/index.tsx`

**导出**：
- `SigninDialogProvider` — 根组件，提供登录 Context
- `useSignin` — Hook，获取 `signin` 方法

**SigninDialogProvider Props**：

| Prop | 类型 | 说明 |
|------|------|------|
| `apis` | `SigninApi` | API 配置（OAuth URL 生成、状态查询等） |
| `texts` | `SigninDialogTexts?` | 文案配置（支持 i18n） |

**SigninDialogTexts**（可选）：

| 字段 | 默认值 | 说明 |
|------|--------|------|
| `openingTitle` | "正在打开登录页" | Opening 状态标题 |
| `waitingTitle` | "等待登录" | Waiting 状态标题 |
| `successTitle` | "登录成功" | Success 状态标题 |
| `errorTitle` | "登录失败" | Error 状态标题 |
| `cancelledTitle` | "登录已取消" | Cancelled 状态标题 |
| `expiredTitle` | "登录已过期" | Expired 状态标题 |
| `reopenButton` | "重新打开登录窗口" | 重新打开按钮 |
| `retryButton` | "重新登录" | 重试按钮 |
| `cancelButton` | "取消" | 取消按钮 |
| `closeButton` | "关闭" | 关闭按钮 |

**弹窗状态**：`opening → waiting → success / error / cancelled / expired`

**使用示例**：

```tsx
// App.tsx
<SigninDialogProvider apis={signinApis}>
  <App />
</SigninDialogProvider>

// 任意子组件中触发登录
function LoginButton() {
  const { signin } = useSignin()
  return <button onClick={signin}>登录</button>
}
```

---

### Toaster

**用途**：全局异步错误捕获 + Toast 通知。自动捕获 `SystemError` / `UserError`，并通过 sonner 显示 Toast。

**文件**：`packages/web/source/toaster/index.tsx`

**导出**：`Toaster`（组件 + 静态方法）

**Toaster Props**：

| Prop | 类型 | 说明 |
|------|------|------|
| `children` | `React.ReactNode` | 子组件 |
| `defaultMessage` | `string?` | 兜底错误提示 |
| `messages` | `Record<string, string>` | `error.type` → 显示文案映射 |

**静态方法**：

| 方法 | 说明 |
|------|------|
| `Toaster.info(content)` | 显示 info Toast |
| `Toaster.error(content)` | 显示 error Toast |
| `Toaster.success(content)` | 显示 success Toast |
| `Toaster.warning(content)` | 显示 warning Toast |

**使用示例**：

```tsx
// 包裹 App
<Toaster defaultMessage="操作失败" messages={{ 'AUTH_TOKEN_EXPIRED': '登录已过期，请重新登录' }}>
  <App />
</Toaster>

// 手动调用
Toaster.success('保存成功')
Toaster.error('网络错误')
```

---

### SideCache

**用途**：MobX 响应式内存缓存。以 key 为维度缓存数据，value 变化自动触发 MobX 响应式更新。

**文件**：`packages/web/source/side-cache/side-cache.ts`

**类**：`SideCache<T>`

**核心属性**：

| 属性 | 类型 | 说明 |
|------|------|------|
| `value` | `T \| undefined` | 当前 key 对应的缓存值（computed） |
| `empty` | `boolean` | 是否为空（computed） |

**核心方法**：

| 方法 | 返回值 | 说明 |
|------|--------|------|
| `handle(key, func)` | `T \| Promise<T>` | 读取或执行，key 相同时直接返回缓存 |
| `clear(key?)` | `void` | 清除指定 key 或全部缓存 |

**使用示例**：

```tsx
const cache = new SideCache<User[]>()
const users = cache.handle('all', () => fetchUsers())
// 相同 key 再次调用返回缓存，不会重新请求
```

---

### CacheApi

**用途**：带缓存策略的 API 调用封装。底层使用 `SideCache`，对外暴露 `loading` / `empty` / `value` 响应式状态。

**文件**：`packages/web/source/cache-api/cache-api.ts`

**类**：`CacheApi<P, R>`

**核心属性**：

| 属性 | 类型 | 说明 |
|------|------|------|
| `loading` | `boolean` | 是否有请求正在进行（computed） |
| `empty` | `boolean` | 是否从未请求过或缓存为空（computed） |
| `value` | `R \| undefined` | 最近一次请求的返回值（computed） |

**核心方法**：

| 方法 | 返回值 | 说明 |
|------|--------|------|
| `call(...args)` | `Promise<R>` | 执行 API 调用并缓存结果 |
| `refresh(force?)` | `Promise<R>` | 用最近一次参数刷新，`force=true` 清除缓存 |
| `reset()` | `Promise<void>` | 重置所有状态，清除缓存 |

**使用示例**：

```tsx
const userApi = new CacheApi(fetchUsers)

// React 组件中
const loading = userApi.loading
const users = userApi.value
const users = userApi.empty ? <Empty /> : <List data={users} />

// 加载数据
await userApi.call()

// 刷新
await userApi.refresh()
```

---

### SizeProvider

**用途**：通过 `ResizeObserver` 监听容器尺寸变化，向子组件透传当前 width/height。

**文件**：`packages/web/source/size-provider/size-provider.tsx`

**Props**：

| Prop | 类型 | 说明 |
|------|------|------|
| `className` | `string?` | 容器 className |
| `render` | `(width, height) => ReactNode` | render prop 写法（优先） |
| `children` | `(width, height) => ReactNode` | children as function 写法 |

**使用示例**：

```tsx
// render prop
<SizeProvider render={(width, height) => (
  <Canvas width={width} height={height} />
)} />

// children
<SizeProvider>{(width, height) => (
  <Canvas width={width} height={height} />
)}</SizeProvider>
```

---

### useObserver

**用途**：在 React 中桥接 MobX 响应式数据。指定 `selector` 后，当 selector 返回值变化时触发组件重渲染。

**文件**：`packages/web/source/use-observer/use-observer.ts`

**签名**：

```typescript
useObserver<T>(initialValue: T): T
useObserver<T, U>(initialValue: T, selector: (v: T) => U): U
```

**使用示例**：

```tsx
// 不使用 selector，直接返回
const store = useObserver(myMobxStore)

// 使用 selector，选择性重渲染
const userCount = useObserver(store, s => s.users.length)
const currentUser = useObserver(store, s => s.currentUser)
```

---

### service (ServiceProvider / useService / useLocalService)

**用途**：基于 `@needle-di/core` 依赖注入 + MobX 响应式的 React 服务层集成。

**文件**：`packages/web/source/service/service.ts`

**导出**：
- `ServiceProvider` — 根组件，提供 DI 容器 Context
- `useService` — 从全局容器获取服务，支持 selector 响应式更新
- `useLocalService` — 创建局部服务实例，避免全局状态污染

**ServiceProvider Props**：

| Prop | 类型 | 说明 |
|------|------|------|
| `services` | `Provider[]` | 服务列表，支持类注入或 `{ provide, useValue }` 值注入 |
| `children` | `React.ReactNode` | 子组件 |

**useService 签名**：

```typescript
useService<T>(target: Token<T>): T
useService<T, U>(target: Token<T>, selector: (service: T) => U): U
```

**useLocalService 签名**：

```typescript
useLocalService<T>(ServiceClass: new(...args) => T): T
useLocalService<T, U>(ServiceClass: new(...args) => T, selector: (service: T) => U): U
```

**使用示例**：

```tsx
// 1. 根组件提供服务
<ServiceProvider services={[UserService]}>
  <App />
</ServiceProvider>

// 2. 类注入 — 自动实例化和初始化
function UserList() {
  const users = useService(UserService, s => s.users)
  return <div>{users.length}</div>
}

// 3. 值注入 — 共享局部服务实例
function UserPage() {
  const localService = useMemo(() => {
    const s = new LocalUserService()
    s.init()
    return s
  }, [])
  return (
    <ServiceProvider services={[{ provide: LocalUserService, useValue: localService }]}>
      <UserList />
      <UserDetail />
    </ServiceProvider>
  )
}

// 4. useLocalService — 局部服务实例，自动注入全局依赖
function Dashboard() {
  const stats = useLocalService(DashboardService, s => s.stats)
  return <StatsPanel data={stats} />
}
```

**服务基类约束**（来自 `@taicode/common-base`）：
- 服务需实现 `init()` 方法，返回 `Promise<boolean>`
- `ServiceProvider` 自动在挂载时调用 `init()`
- 值注入的服务需要在传入前手动初始化

## Change Triggers

- shadcn/ui 组件库升级
- React 版本升级（影响 Hooks 兼容性）
- Tailwind CSS 版本升级
- MobX 版本升级（影响 @observable / @action 装饰器）
- @needle-di/core 版本升级（影响 DI 容器 API）
