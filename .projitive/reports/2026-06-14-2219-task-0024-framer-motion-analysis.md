# TASK-0024 执行报告：framer-motion 生产使用频率分析

**执行时间**: 2026-06-14 22:19 (Asia/Shanghai)
**任务**: TASK-0024 | Phase 1.2: framer-motion 生产使用频率分析
**状态**: ✅ DONE

---

## 📊 分析概述

| 指标 | 数值 |
|------|------|
| 引用 framer-motion 的源文件 | 1 个 |
| `motion` 组件使用次数 | 33 处 |
| `AnimatePresence` 使用 | 1 处 |
| 所在模块 | `signin/index.tsx`（登录页） |

---

## 🔬 详细分析

### 使用文件

**`packages/web/source/signin/index.tsx`** (473 行)
- `motion.div` — 页面结构动画（~30 处）
- `motion.p` — 文本动画（~2 处）
- `motion.svg` — SVG 动画（1 处）
- `AnimatePresence mode="wait"` — 登录页切换过渡（1 处）

### 依赖来源

```
common-web/package.json: "framer-motion": "^12.34.3"
```

---

## 🎯 结论：framer-motion 应保留

### 与 Catalyst 的本质区别

| 对比项 | Catalyst 组件 | framer-motion (signin) |
|--------|--------------|------------------------|
| 使用场景 | 全局 UI 组件库 | 单个登录页 |
| 引用文件数 | 0 个（生产代码） | 1 个 |
| 功能重要性 | 可完全移除 | 登录页交互动画 |
| 替代难度 | 低（shadcn 已替代） | 中（需 CSS 重写） |

### 保留理由

1. **使用范围极小** — 仅在 signin 页，其他地方 0 使用
2. **承担关键 UX** — 登录页是产品第一印象，动画影响用户体验
3. **没有现成替代** — shadcn 的动画能力有限，需要大量 CSS 重写
4. **风险收益比差** — 为节省一个依赖影响核心 UX 不值得

### 后续建议

- ✅ **保留 framer-motion 依赖**，signin 模块维持现状
- ❌ **不需要创建移除 framer-motion 的任务**
- 📝 **未来如需精简**：可将 signin 动画降级为 CSS animation（低优先级）

---

## 📁 产出物

| 文件 | 说明 |
|------|------|
| `.projitive/designs/research/TASK-0024.implementation-research.md` | 研究简报 |
| `.projitive/reports/2026-06-14-2219-task-0024-framer-motion-analysis.md` | 本报告 |

---

**Refs**: TASK-0024, ROADMAP-0001
**记录人**: 小来子 🫡✨
