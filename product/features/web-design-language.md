# Web 设计语言

本文件是 `@taicode/common-web` 的样式契约。凡是「看上去不一致」的问题，先回到这里
判断，再去改组件；不要靠在业务页面里堆 `text-xs`、`border` 去补。

风格来源是 shadcn 的默认展示页：**字号克制、表面克制、信息密度高**。整体只有两种
表达方式——发丝描边和淡灰底——没有阴影、没有渐层、没有彩色标题。

## 一、三层表面

一个页面最多三层表面，不允许出现「卡片里套卡片」。

| 层 | 用途 | 实现 |
| --- | --- | --- |
| 画布 | 页面底 | `bg-background`（纯白/近黑），内容区不加装饰 |
| 卡片 | 需要被单独识别、可点击的模块 | `<Card>`，`border-border bg-card border rounded-xl` |
| 灰面 | 读数、摘要、只读分组 | `<StatGroup>` 或 `bg-muted/50`，无描边 |

判断顺序只有一个问题：**这块内容是否是一个需要被点击/独立打开的模块？**

- 是 → 用 `Card`，且一屏内这种卡片不超过 3~5 个。
- 否 → 用灰面（`StatGroup`、`bg-muted/50`）或纯文字行，不要画边框。

补充规则：

- 表单里的字段分组用 `Card variant="plain"`，靠间距分组，不靠第二层边框。
- 并列的信息块（如配置项概览）用 `Card variant="muted"`。
- 数据表格用 `ListTable`（一层容器 + 表头条 + 分隔线），不要在表格外面再套 `Card`。
- 指标一律进 `StatGroup`，**不要给每个数字单独包一张卡片**。这是曾经最严重的层级
  膨胀来源。

## 二、字号只有五档

| 用途 | 类名 | 说明 |
| --- | --- | --- |
| 微小标签 | `text-[10px]` / `text-[11px]` | 表头、单位、口径提示；只用于辅助信息 |
| 正文/正文控件 | `text-[13px]` | 表格单元格、输入框、卡片标题、按钮小号 |
| 常规强调 | `text-sm`（14px） | `CardTitle`（默认尺寸）、关键读数标签 |
| 页面标题 | `text-lg` / `text-xl` | `DashboardContent` 的 `h1`，全页只出现一次 |
| 数字 | 见下 | 一律 `font-mono tabular-nums` |

约定：

- `text-base`（16px）只出现在营销/展示页，业务界面不使用。
- 表头不是标题：`TableHead` 是 11px、`text-muted-foreground`、`tracking-wide`。
  用颜色和字号退后，而不是靠加粗抢注意力。
- 层级靠**字重 + 颜色**拉开，不靠字号跳级：`font-medium` + `text-foreground` 是
  「主」，`font-normal` + `text-muted-foreground` 是「次」。
- 大数字（金额、总量）用 `text-2xl font-semibold tracking-tight`，单位用同行的
  `text-[13px] text-muted-foreground` 承接。

## 三、数字与读数

`Stat` / `StatGroup` 是唯一推荐的读数呈现方式：

```tsx
<StatGroup columns={4}>
  <Stat label="TTFT" value="412 ms" hint="样本 128 次" />
  <Stat label="TPS" value="68.4 t/s" hint="样本 121 次" />
  <Stat label="请求数" value="142" onClick={openList} />
</StatGroup>
```

- 三段结构固定：11px 灰标签 → `font-mono text-lg` 读数 → 11px 灰口径。
- `hint` 承载口径（样本量、时间窗口）。缺数据时写「样本不足」，不要写 0。
- 需要提醒的读数（未配置凭证、超阈值）用 `tone="warning"`，不要新造颜色。
- 可点击的读数用 `onClick`，悬停只有 `bg-background/60`，不加按钮描边。

## 四、控件

- **输入框是灰底填充**：`border-input/60 bg-muted/50`，悬停加深，聚焦转白并显示
  `ring`。这是与「描边输入框」最大的差别，也是让表单看起来更轻的关键。
- 按钮只有三种语气：`default`（主操作，实心）、`outline`（次操作）、`ghost`
  （行内/图标）。不要用彩色按钮表达状态，状态交给 `Badge`。
- 尺寸：行内操作用 `size="sm"` / `xs`；表单底部主操作可占满宽度。
- `Badge` 是胶囊（`rounded-4xl`）、11px，永远只承载一个状态词。
- `Label` 13px，放在控件上方，间距 `space-y-1.5`；不要用占位符代替标签。

## 五、无阴影、发丝描边

- 全站不使用 `shadow-*`（弹层除外，弹层靠 `bg-black/10` 遮罩 + 圆角区分层级）。
- 描边一律 `border-border`（`oklch(0.922 0 0)` 级别的浅灰），1px。
- 分隔线用 `border-b` / `border-t`，只画在真正的分界处，不要给每行都画框。
- 圆角：容器 `rounded-xl`，控件 `rounded-md`，胶囊 `rounded-4xl`。同一层级只用一种。

## 六、色板

浅色主题是**纯灰阶**，彩色只用于语义：

- 结构化读数、标签、按钮：灰（`foreground` / `muted-foreground` / `muted`）。
- 语义色只在需要判断时出现：`success`（绿）、`warning`（橙）、`destructive`（红）。
- 一屏内的彩色元素不超过两类；多了就等于没有重点。
- 图表柱体用 `bg-muted-foreground/25`，悬停加深，不用主题色。

## 七、间距节奏

- 页面内块间距 `space-y-4`（移动）/`md:space-y-5`。
- 卡片内边距 `px-5 py-5`（`size="sm"` 时 `px-4 py-4`）；单元格 `px-2 py-2.5`。
- 标签与控件之间 `gap-1.5`，字段之间 `gap-3`，字段组之间 `gap-5`。
- 宁可加大块间距，也不要加大块内间距——密度来自紧凑的行，不来自稀疏的容器。

## 八、文案

- 标题说「它是什么」，副标题说「为什么/口径」，不写形容词。
- 空状态给下一步动作，不给解释性长句。
- 数值永远带单位或口径（`412 ms`、`68.4 t/s`、`近 1 小时`）。

## 九、验收方式

`packages/console` 里的 `/manage/design` 页面（设计基线）是用真实组件拼出来的参照
页，覆盖控件、读数、表单、图表、表格、列表、金额、进度、对话九种组合。

改公共组件后：

1. 先看 `/manage/design`，确认三层表面、五档字号没有被破坏；
2. 再抽查 `/manage/providers/:id`（灰面读数）、`/manage/models`（表格 + 读数标签）、
   `/manage/model-requests/:id`（详情分块）；
3. 最后跑 `pnpm typecheck`（web 包）与 `pnpm build:ts`（console）。
