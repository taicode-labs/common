# @taicode/common-base

基础工具库，提供常用的工具函数和类。

## 📦 安装

```bash
npm install @taicode/common-base
```

## 🚀 使用方式

### 完整导入

```javascript
// 导入所有工具
import { catchIt, logger, debounce, throttle, Disposer } from '@taicode/common-base'
```

### 按需导入

```javascript
// 只导入需要的工具
import { catchIt } from '@taicode/common-base/catch'
import { logger } from '@taicode/common-base/logger'
import { debounce } from '@taicode/common-base/debounce'
import { throttle } from '@taicode/common-base/throttle'
import { Disposer } from '@taicode/common-base/disposer'
```

## 🔧 快速开始

### 错误捕获示例

```javascript
import { catchIt } from '@taicode/common-base/catch'

// 捕获 Promise 错误
const result = await catchIt(() => fetch('/api/data'))
if (result.isError()) {
  console.error('请求失败:', result.error)
} else {
  console.log('数据:', result.value)
}
```

`catchIt` 返回 `{ value, error, isError() }`，不是 `[value, error]` 元组；同步函数与
Promise 都可以直接传入。

### 其他工具

更多工具和详细用法请查看各模块的类型定义或源码。

## 🛡️ 导出控制

为确保 API 稳定性，包使用 `exports` 字段控制模块导出：

### 使用方式

✅ **允许**：

```javascript
// 完整导入
import { catchIt, logger } from '@taicode/common-base'

// 按需导入
import { catchIt } from '@taicode/common-base/catch'
```

❌ **禁止**：

```javascript
// 直接访问内部文件
import { catchIt } from '@taicode/common-base/catch/catch'  // ❌
```

### 配置

每个公共子路径都显式声明，避免新增内部目录后自动变成公共 API：

```json
{
  "exports": {
    ".": "./output/index.js",
    "./catch": "./output/catch/index.js",
    "./date-range": "./output/date-range/index.js",
    "./logger": "./output/logger/index.js"
  }
}
```

模块图内核通过 `@taicode/common-base/module` 正式导出，供 common 的 server / web
内核共用；未登记在 `exports` 中的源码目录不属于公共 API。

## 🏗️ 开发

### 构建命令

```bash
npm run build    # 构建项目
npm run dev      # 开发模式（监听文件变化）
npm test         # 运行测试
```

### 添加新模块

1. 在 `source/` 下创建新模块目录
2. 创建模块的 `index.ts` 文件导出公共接口
3. 在 `source/index.ts` 中添加模块导出
4. 如需按需子路径，在 `package.json` 的 `exports` 中显式登记
5. 编写单元测试

> 未登记到 `exports` 的目录不会成为公共入口。

## 📄 许可证

ISC

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

在提交代码前，请确保：

1. 代码通过所有测试
2. 添加了相应的单元测试
3. 更新了相关文档
4. 遵循现有的代码风格
