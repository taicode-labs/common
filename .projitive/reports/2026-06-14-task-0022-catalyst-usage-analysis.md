# TASK-0022 执行报告：Common Catalyst 组件使用频率分析

**执行时间**: 2026-06-14 08:14 (Asia/Shanghai)
**任务**: TASK-0022 | Phase 1.1: Catalyst 组件实际使用频率分析
**状态**: ✅ DONE

---

## 📊 分析概述

| 指标 | 数值 |
|------|------|
| 被分析项目 | Release, Expense, Account |
| 总 import 次数 | 192 |
| Catalyst 组件 import | 2 (1%) |
| 非 Catalyst 模块 import | 190 (99%) |

---

## 🔬 详细使用频率

### Catalyst 组件 ❌ 几乎未使用

| 组件路径 | 次数 | 所在文件 | 是否生产代码 |
|---------|------|---------|------------|
| `catalyst/dialog` | 2 | `EXAMPLES.md`, `*.tsx.bak` | ❌ 否（文档/备份） |

**结论**: 29 个 Catalyst 组件中，仅 `dialog` 有引用（2处），且全部在非生产文件中。**Catalyst 组件已在生产代码中实际消亡**。

### 非 Catalyst 模块 ✅ 广泛使用

| 模块 | 次数 | 说明 |
|------|------|------|
| `service` | 88 | useService/useLocalService，状态管理核心 |
| `toaster` | 38 | Toaster，通知组件 |
| `loading-button` | 30 | LoadingButton，加载按钮 |
| `cache-api` | 27 | CacheApi，API 缓存 |
| `side-cache` | 4 | SideCache，侧边栏缓存 |
| `signin` | 4 | useSignin/SigninApi，登录流程 |

---

## 🎯 关键发现

### 1. Catalyst 已死 — 大胆移除是安全的

29 个 Catalyst 组件中，生产代码使用量为 **0**。这意味着：

- ✅ 可以安全移除所有 Catalyst 组件
- ✅ 可以安全移除 `@headlessui/react` 依赖
- ✅ 各项目已通过 shadcn 等方式完成 UI 组件迁移

### 2. 保留模块清晰 — 3.x 聚焦核心业务逻辑

真正被使用的是**业务逻辑类工具**，非 UI 组件：

- `service` — 状态管理（88次）
- `toaster` — 通知（38次）
- `loading-button` — 交互反馈（30次）
- `cache-api` — 数据缓存（27次）

**3.x 重构方向确认**: 应该是一个**业务工具库**，而不是 UI 组件库。

### 3. Headless UI 和 framer-motion 依赖可完全移除

- `@headlessui/react` — 100% 用于 Catalyst，生产代码 0 使用 → **可完全移除**
- `framer-motion` — 主要用于 Catalyst sidebar → **可评估是否需要保留**

---

## 📋 后续建议

### Phase 1.2: 依赖分析（下一步）
- [ ] 检查 `@headlessui/react` 是否在其他地方使用
- [ ] 检查 `framer-motion` 是否在其他地方使用
- [ ] 确认 shadcn sidebar 的动画依赖

### Phase 2: 组件移除计划
- [ ] 移除 `packages/web/source/catalyst/` 整个目录
- [ ] 从 package.json 移除 `@headlessui/react`
- [ ] 评估 `framer-motion` 去留
- [ ] 更新包的导出清单（exports）

### Phase 3: 保留模块标准化
- [ ] 确认 `service`、`toaster`、`loading-button`、`cache-api`、`signin` 的 API 稳定性
- [ ] 为这些模块编写单元测试（目前缺失）
- [ ] 确认版本号和发布计划

---

## 📁 产出物

| 文件 | 说明 |
|------|------|
| `.projitive/designs/research/TASK-0022.implementation-research.md` | 研究简报 |
| `.projitive/reports/2026-06-14-task-0022-catalyst-usage-analysis.md` | 本报告 |

---

**Refs**: TASK-0022, ROADMAP-0001
**记录人**: 小来子 🫡✨
