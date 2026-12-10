# Taicode Web 设计目录

这是 `@taicode/common-web` 的独立静态设计目录，当前对应 `4.0.0-beta.113`。
它不再是 Cloudflare 的抽象评估稿，而是对运行时设计语言的可视化镜像：
token、两套产品色板、组件入口、表面容器和后台页面骨架都放在同一处。

运行时唯一事实来源是 [`../styles.css`](../styles.css)。本目录的
[`tokens.css`](./tokens.css) 只用于零构建预览，不参与包构建，也不替代运行时
样式。两者发生冲突时，以 `styles.css` 和实际组件源码为准。

## 文件

| 文件 | 用途 |
| --- | --- |
| `index.html` | 总览、token、色板、排版、控件、组件清单与后台骨架 |
| `tokens.css` | 运行时 public token 的静态快照，含明暗主题与产品色板 |
| `design-system.css` | 仅用于本目录的展示页外壳；组件视觉规则以运行时为准 |
| `README.md` | 同步关系、入口与维护方式 |

## 预览

直接打开 `index.html`，或在仓库根目录启动静态服务：

```bash
python3 -m http.server -d packages/web/design 8080
```

页面支持：

- 明 / 暗主题切换，保存到 `localStorage['taicode-ds-theme']`；
- `Neutral Graphite` / `Cloudflare Blue` 产品色板切换，保存到
  `localStorage['taicode-ds-palette']`；
- `⌘K` / `Ctrl+K` 聚焦目录搜索，按章节文本过滤；
- 组件状态演示：按钮、输入、校验、开关、复选框、分段控件；
- 侧栏与右侧目录随 scroll spy 高亮。

## 当前设计事实

### 产品色板

运行时只提供两套产品色板，默认是中性石墨：

| ID | 名称 | 操作色 | 品牌强调 |
| --- | --- | --- | --- |
| `neutral` | Neutral Graphite | `#1f1f1f` | `#525252` |
| `cloudflare` | Cloudflare Blue | `#619eff` | `#f6821f` |

主题由内核自动挂载的 `WebColorThemeProvider` 管理，写入
`<html data-palette="neutral|cloudflare">`，存储键为 `web-color-theme`。
业务侧只消费：

```tsx
import { useColorTheme, WEB_COLOR_THEMES } from '@taicode/common-web/core'

const { colorTheme, setColorTheme, resetColorTheme } = useColorTheme()
```

不要再在业务包里复制 palette CSS 或直接操作 `localStorage`。

### 分类图表色

`--cf-chart-1..6` 与 `--chart-cat-1..6` 是固定分类色，用来回答“这是第几个系列”。
它们不会随产品色板重映射，避免切换操作色后多系列图表变成单色。状态图继续使用
`success`、`warning`、`danger`、`info` 语义 token。

### Token 分层

1. **Foundations**：中性 ramp、产品 ramp、分类图表色、字号、布局、控件、圆角、阴影。
2. **Semantics**：`--cf-canvas`、`--cf-surface`、`--cf-ink`、`--cf-primary-fill`、
   `--cf-brand`、状态色，以及组件实际消费的命名。
3. **兼容别名**：shadcn 的 `--background`、`--foreground`、`--border`、
   `--primary`、`--ring`、`--chart-*` 等。

修改 token 的入口和完整说明见
[`../docs/design-tokens.md`](../docs/design-tokens.md)。高频调参先看：

| 要改什么 | 先改 |
| --- | --- |
| 页面 / 表面 / 文字 / 边框 | `--cf-canvas`、`--cf-surface`、`--cf-ink`、`--cf-line` |
| 主操作与焦点 | `--cf-primary-fill`、`--cf-primary-fill-hover`、`--cf-primary-ring`、`--cf-focus` |
| 品牌强调 | `--cf-brand`、`--cf-brand-hover`、`--cf-brand-soft` |
| 状态 | `--cf-success*`、`--cf-warning*`、`--cf-danger*`、`--cf-info*` |
| 控件高度 | `--control-xs` 到 `--control-lg` |
| 行高 | `--row-nav`、`--row-menu`、`--row-table-head`、`--row-list` |
| 圆角 | `--radius-ui-2xs` 到 `--radius-ui-lg` |
| 字体 | `--type-ui-2xs` 到 `--type-ui-display-md` |

## 组件入口

| 需求 | 导入 |
| --- | --- |
| UI 原语 | `@taicode/common-web/ui` |
| 通用业务组件 | `@taicode/common-web/components` |
| 后台布局 | `@taicode/common-web/layout/manage` |
| 工作区布局 | `@taicode/common-web/layout/workspace` |
| 登录 / 设置流程 | `@taicode/common-web/features/*` |
| 运行时主题与 hooks | `@taicode/common-web/core` |
| Tailwind 基座与 token | `@taicode/common-web/styles.css` |

主要业务组件包括 `DataTable`、`SurfaceCard`、`ChartCard`、`CommandPalette`、
`CodeBlock`、`JsonSchemaEditor`、`ReferenceTag`、`IdCell`、`FilterBar`、
`DateRangePicker`、`GanttChart` 与后台壳 `ManageLayout` / `WorkspaceLayout`。
完整清单以 [`../source/components/index.ts`](../source/components/index.ts)、
[`../source/ui/index.ts`](../source/ui/index.ts) 和 `package.json` 的 `exports` 为准。

## 表面与布局约定

- `SurfaceCard` 是 Dashboard 分区卡片：浅灰标题条、白色内容面、12px 外圆角、
  1px 真实边框、极轻阴影。标题条固定 44px，内控件自动收敛到 26px；内容面
  用 `pb-2 + -mt-2` 向上嵌入 8px，而不是另起一张同权重的卡片。
- 页面里的列表直接成为内容面，不要在 `SurfaceCard` 内再套第二张卡片。
- 页面级条件统一用 `ManageContent.filters` + `FilterBar`，会重新请求整页数据；
  `ManageContent.navigation` 管二级分区，`ManageContent.toolbar` 管刷新、创建
  等页面动作。桌面默认按 `筛选 | 导航 | 页面动作` 共用一行，窄屏按同样顺序
  纵向排列。
- `DataTable` 的本地搜索、列设置和批量操作全部放在同一个
  `SurfaceCardHeader`（`DataTable.toolbar`），不另起伪标题条；本地列排序和
  筛选留在表头。`filterMode="external"` 时，页面条件交给 `FilterBar`。
- `SurfaceCard.toolbar` 只放随该内容块变化的控件；页面级刷新、创建和导出
  不进入卡片标题条。
- 表格行高由 `--row-list` 控制，工具栏按钮用 `--control-sm`，默认按钮用
  `--control-md`，不要用页面级 `h-7` / `h-9` 重复定义。
- 后台侧栏 260px、顶栏 58px；管理列表内容随可用宽度增长。移动端侧栏收起，
  筛选、二级导航和页面动作按 DOM 顺序重排。
- 状态使用圆点 + 正文色的 `StatusText`，只有危险状态将文字一起染色，避免表格
  出现整排高饱和色块。

## 更新本目录

当 `styles.css` 的 public token、产品色板或主要组件入口变化时：

1. 更新 `tokens.css` 中对应的运行时镜像；
2. 检查 `index.html` 中的色板数量、组件清单、版本和 token 名称；
3. 运行本地预览，检查桌面和窄屏；
4. 至少运行一次静态检查：

```bash
node --check <(sed -n '/<script>/,/<\\/script>/p' packages/web/design/index.html | sed '1d;$d')
```

如果改动涉及运行时，还应按 `docs/design-tokens.md` 运行包级 typecheck 和实际
Vite 构建验证。Tailwind 工具类不会被 TypeScript 编译，CSS 必须经过构建确认。
