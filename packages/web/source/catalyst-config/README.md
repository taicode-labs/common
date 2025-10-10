# Catalyst Config

Catalyst 配置管理模块，用于统一管理对 Catalyst UI 库的扩展和自定义配置。

## 设计说明

希望把对 catalyst 的扩展和改造做成额外的配置汇总在这里，有以下几个好处：

1. **升级友好**：后续升级 catalyst 不会遗漏，可以直接覆盖后检查这里的配置对应实现
2. **关注分离**：除了必要实现，分离改动的声明和类型配置等信息
3. **配置集中**：汇总配置本身就更容易聚焦和发现问题

## 功能特性

- 🎯 类型安全的配置接口
- 🔄 支持配置合并和覆盖
- 🔧 统一的 Catalyst 组件配置管理
- 📦 基于 React Context 的配置传递

## 安装使用

```tsx
import { CatalystConfigProvider, useCatalystConfig } from '@taicode/web'

// 在应用根组件中配置
function App() {
  return (
    <CatalystConfigProvider
      config={{
        link: {
          forceAs: 'a',
          defaultAs: 'span'
        }
      }}
    >
      <YourApp />
    </CatalystConfigProvider>
  )
}

// 在组件中使用配置
function MyComponent() {
  const config = useCatalystConfig()
  
  // 使用配置...
  return <div>...</div>
}
```

## 配置选项

### CatalystConfig

```typescript
interface CatalystConfig {
  link?: {
    forceAs?: React.ElementType    // 强制指定 Link 组件的渲染元素类型
    defaultAs?: React.ElementType  // 默认的 Link 组件渲染元素类型
  }
}
```

## API 参考

### CatalystConfigProvider

配置提供者组件，用于向子组件传递 Catalyst 配置。

**Props:**

- `children: React.ReactNode` - 子组件
- `config?: Partial<CatalystConfig>` - 配置对象，支持部分配置

### useCatalystConfig()

获取当前 Catalyst 配置的 Hook。

**返回值:**

- `CatalystConfig` - 当前的配置对象

## 使用场景

1. **链接组件定制**：统一配置 Link 组件的渲染行为
2. **主题适配**：为不同主题配置不同的组件默认行为
3. **框架集成**：与路由库或其他 UI 框架集成时的配置管理

## 注意事项

- 配置会在运行时合并，子配置会覆盖父配置
- 建议在应用的根组件处进行配置
- 配置变更会影响所有使用该配置的子组件
