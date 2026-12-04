# Web 设计语言

本文件是 `@taicode/common-web` 的样式契约。凡是「看上去不一致」的问题，先回到这里
判断，再去改组件；不要靠在业务页面里堆 `text-xs`、`border` 去补。

风格来源是 shadcn 的默认展示页：**字号克制、表面克制、信息密度高**。整体只有两种
表达方式——发丝描边、淡灰底和极轻环境阴影——没有渐层、没有彩色标题。

## 一、三层表面

一个页面最多三层表面，不允许出现「卡片里套卡片」。

| 层 | 用途 | 实现 |
| --- | --- | --- |
| 画布 | 页面底 | `bg-background`（纯白/近黑），内容区不加装饰 |
| 卡片 | 需要被单独识别、可点击的模块 | `SurfaceCardShell / Header / Body`，12px 外圆角、1px 边框、极轻环境阴影 |
| 灰面 | 读数、摘要、只读分组 | `<StatGroup>` 或 `bg-muted/50`，无描边 |

判断顺序只有一个问题：**这块内容是否是一个需要被点击/独立打开的模块？**

- 是 → 用 `Card`，且一屏内这种卡片不超过 3~5 个。
- 否 → 用灰面（`StatGroup`、`bg-muted/50`）或纯文字行，不要画边框。

补充规则：

- 表单里的字段分组用 `Card variant="plain"`，靠间距分组，不靠第二层边框。
- 并列的信息块（如配置项概览）用 `Card variant="muted"`。
- 数据表格、图表、甘特图都基于 `SurfaceCardShell / Header / Body`；工具条使用同一 44px 头部，不要在表格外面再套一层卡片。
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

## 五、单层表面、发丝描边

- 业务页面不自行使用 `shadow-*`。卡片只使用 `surface-card` 提供的 1px 边框与极轻环境阴影；边框由外壳直接绘制，避免 inset 内阴影被 Header/Body 背景覆盖而出现断线。
- 卡片外圆角、描边、阴影与溢出裁切只能由 `SurfaceCardShell` 持有。`SurfaceCardHeader` / `SurfaceCardBody` 通过 `contentInset` 统一生成 8px 接缝与内容面顶部圆角，业务页面不得自行拼这套样式，也不得使用 `clip-path` 或叠层伪造圆角。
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

## 十、common 统一规范（B1–B21）

以下规则由 common 统一实现，业务页面直接引用对应组件，不再各自写一套。

| # | 规范 | 归属组件 / 工具 |
| --- | --- | --- |
| B1 | 按钮按场景取尺寸：正文 / 独立操作 `sm`，嵌入卡片、表格、弹窗用 `xs`，纯图标用 `icon-sm` | `Button` |
| B2 | 表格操作列只用 `icon + 文字`，不混用纯图标与纯文字 | `ListAction` |
| B3 | 删除、启用 / 禁用、权限变更等破坏性操作必须二次输入确认 | `InputConfirm` / `ConfirmDialog` |
| B4 | 「类型 / 分类」切换与「字段筛选」分两行，代表不同层级 | `FilterBar` + Tabs |
| B5 | 搜索 / 筛选输入统一 3 秒防抖，由共用 Hook 保证 | `useDebouncedCallback`（`DEFAULT_DEBOUNCE_MS = 3000`） |
| B6 | 接口错误除一行提示外，提供 `{...}` 按钮打开错误详情弹窗 | `ErrorDetails` |
| B7 | 大数据列表默认最近 7 天、单次最多 30 天、不支持到时分秒；预设「最近 7 天 / 30 天」 | `utils/date-range`、`FilterBar` 日期编辑器 |
| B8 | 统一骨架加载，禁止「加载中…」纯文字占位 | `LoadingSkeleton` |
| B9 | 自身 ID 灰色可复制；引用 ID 彩色可交互；超长 ID 一律截断 | `IdCell`、`EntityReference`、`toShortId` |
| B10 | 图表图例可点击切换；hover 显示系列名；分类色用 `--chart-cat-*`，**不跟随产品主题色** | `ChartCard`、图表套件 |
| B11 | 单层卡片表面：12px 外圆角、1px 真实边框、极轻环境阴影、44px 标题条。外圆角、边框、阴影与溢出裁切只能由 `SurfaceCardShell` 持有；`SurfaceCardHeader` / `SurfaceCardBody` 用 `contentInset` 生成 8px 接缝和内容面顶部圆角，不得让页面自行拼装。表格、图表、甘特图必须共用这套基础组件，不得各自拼头部、内容面或使用 `clip-path` 伪造圆角 | `SurfaceCard` / `ChartCard` / `DataTable` / `GanttChart` |
| B12 | 复杂详情页用侧边导航，横向 Tabs 只用于简单分类切换 | 页面布局 |
| B13 | 弹窗统一 header / body / footer 与宽度 token，禁止内容顶边 | `FormDialog` |
| B14 | 本地搜索统一用 `fuse.js`，并为名称类字段配置更高权重 | `DataTable` 本地筛选、`SearchableSelect` |
| B15 | 表格筛选工具条与 44px `SurfaceCardHeader` 保持同一固定高度，不因输入框或按钮撑高；控件在固定高度内按视觉重心对齐，业务页面禁止用上下 padding 或负外边距伪造居中，并保证并排卡片标题条对齐 | `DataTable`、`SurfaceCardHeader` |
| B16 | 弹出层内的选项宽度必须服从内容区，禁止固定宽度越过 popover padding；hover / focus 背景只能在内容区内 | `FilterBar`、所有 popover/select 选项 |
| B17 | 页面级的新建、添加、导入、导出、刷新等操作必须放在 `DashboardContent.toolbar`，与刷新等页面动作并列；详情子页可通过页面工具栏 portal 上送，禁止塞进表格头。`DataTable.toolbar` 只承载列设置、局部搜索、批量选择等表格级工具 | `DashboardContent`、`DataTable` |
| B18 | 导航与面包屑中的每一级路由都必须按当前语言解析；存在对应 locale key 时禁止回退展示 URL slug | `DashboardBreadcrumb`、路由定义 |
| B19 | 表格列拖拽手柄固定在表头右侧并保留占位，不能因 hover 出现/消失挤动表头内容；放置目标必须有清楚的底色，并按插入方向显示左侧或右侧指示条 | `DataTable` |
| B20 | 页面级筛选条件必须由路由 search schema 声明，页面通过类型安全的 `search` / `updateSearch` 读写；`search` 与 `updateSearch` 一并作为 props 传入筛选组件，组件不得自行维护第二份权威筛选状态。服务端分页列表不得用仅过滤当前页的表格内搜索伪装成全量搜索 | 路由定义、`RoutePageProps`、`FilterBar`、`DataTable` |
| B21 | 页面级筛选与页面动作共用 `DashboardContent` 顶部一行：筛选占用剩余宽度，刷新、清理、新建等动作在右侧对齐；桌面端禁止拆成两条独立工具带。移动端只在空间不足时换行，且动作组仍靠右 | `DashboardContent`、`FilterBar` |

## 十一、表面与页面工具条落地规则

这一节是 B11、B15、B17、B21 的实施说明，页面实现与本节冲突时以本节为准。

1. **表面只有一个所有者。** `SurfaceCardShell` 负责外圆角、描边、环境阴影和裁切；`Header` 负责 44px 标题条与背景，`Body` 通过 `contentInset` 负责内容面顶部圆角、上分隔线、8px 接缝和内边距。不得在业务页面复制这些样式。
2. **边框只能画一次。** `surface-card` 在外壳上绘制 1px 真实边框；Header/Body 的背景不得覆盖边框。不要用 `inset` 阴影模拟边框，也不要在业务侧再补 `ring` 或 `border`。
3. **工具条保持固定节奏。** 卡片头固定 44px，内部控件靠 flex 对齐，不用增加头部高度、上下 padding 或负 margin 来“补视觉”。并排卡片的头部必须齐平。
4. **页面操作在页面层。** 新建、添加、导入、导出、刷新、清理等动作进入 `DashboardContent.toolbar`；列设置、局部搜索、批量选择等才留在 `DataTable.toolbar`。
5. **桌面一行，移动端有序换行。** 页面级筛选占剩余宽度，页面操作在桌面同一行右侧对齐；空间不足时筛选与操作分行，但操作组仍右对齐，不产生横向页面溢出。
6. **筛选状态由路由拥有。** 页面导出 search schema，筛选组件同时接收 `search` 与类型安全的 `updateSearch`；不得在组件里再造一份与 URL 脱离的权威状态。
7. **详情页侧栏复用表面组件。** 用户、组织等复杂详情页采用顶部信息卡 + 左侧粘性导航 + 右侧内容区；侧栏本身只要是独立表面，就必须使用 `SurfaceCardShell`，不在页面上另写边框和圆角。
8. **account 与 notice 同源落地。** account 的权限历史、组织详情和 notice 的公告、位置页面共用同一套 `SurfaceCard`、`DashboardContent` 与 route search 约束；跨仓库修复样式或工具条规则时，必须同步检查另一个控制台的实现与文案。
