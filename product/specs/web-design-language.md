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

- 是 → 用 `SurfaceCard`，且一屏内这种卡片不超过 3~5 个。
- 否 → 用灰面（`StatGroup`、`bg-muted/50`）或纯文字行，不要画边框。

补充规则：

- 表单里的字段分组只靠间距分组，不再包第二层边框。
- 并列的信息块（如配置项概览）用 `StatGroup` 或 `bg-muted` 灰面。
- 数据表格、图表、甘特图都基于 `SurfaceCardShell / Header / Body`；工具条使用同一 44px 头部，不要在表格外面再套一层卡片。
- 甘特条使用中性表面 + 1px 描边，语义色只放在小圆点和必要文字上；不得用整条语义底色或左侧粗色带表达状态。
- 甘特图只保留时间轴表头与内容面；数量、范围等统计放到滚动区外的 `footer`，复用
  `DataTableSummary` 的底部状态栏，不再额外增加一层卡片标题。
- 指标一律进 `StatGroup`，**不要给每个数字单独包一张卡片**。这是曾经最严重的层级
  膨胀来源。

### 管理壳与用户工作台

管理态统一使用 `ManageLayout`：侧栏、顶栏、面包屑和 `ManageContent` 服务于
高密度列表、筛选与运营动作。用户态不能把管理侧栏换个标题继续复用，也不能把公开站点
的浮层顶栏直接拉成登录后工作台。

登录后的用户工作台使用 `WorkspaceLayout`。它参考 OpenCode Activity 的结构：
第一条全宽应用栏负责品牌和全局动作；第二条全宽横向带只放用户中心一级导航。应用栏和
一级导航共用略深的 chrome 底色（`--cf-surface-recessed`），内容区左右和底部留小边距，
顶部直接接住导航带，不在导航带与内容卡之间留白，形成一整张 12px 圆角、1px 描边
的内容卡（`--cf-canvas`），圆角复用 `SurfaceCard` 的 `--radius-ui-lg`；卡片内部再按
`--layout-content-max` 居中，并保留 16px 顶部内边距，避免面包屑和页面动作贴住卡片
上边缘；这层内边距不能重新变成导航带与内容卡之间的外缝。用户态不提供应用级侧栏，账号设置等页面需要在
自己的内容区里放二级导航。这张内容卡由壳持有，是唯一的页面级表面；页面在它内部把
活动、项目、用量等独立模块放进 `SurfaceCard`。因此视觉层级始终是：

```text
工作台 chrome（应用栏 + 一级导航，--cf-surface-recessed）
└── 内容卡（--cf-canvas，12px 圆角 + 1px 描边，顶部贴合导航带）
    └── SurfaceCard（独立模块）
        └── 灰面 / 纯文字行（模块内的只读分组）
```

浮动内容卡是壳自己持有的唯一页面级表面，业务页面不得再包一层圆角外框去“加强
层次”，也不得把整页内容塞进一张额外的 `SurfaceCard`。`SurfaceCard` 只用于内容卡内部
有明确边界的独立模块，不能在模块卡片里再嵌同权重的卡片。不要为了“像工作台”给内容区
叠加浮动面板和渐变背景。响应式下产品导航保持横向滚动或折叠，不能退化成应用级侧栏；
内容区保持单列，模块内部再按内容密度重排。

布局收敛为 `Workspace*` 与 `Manage*` 后，组件命名同步遵守这条边界：只服务管理端的
sidebar、header 与导航片段使用 `ManageSidebar`、`ManageHeader`、
`ManageSidebarNavigation`；顶栏与侧栏共用的用户菜单统一为 `UserMenu`，由 `variant`
决定外壳形态，路由面包屑使用 `RouteBreadcrumb`。不再保留
`DashboardSidebar`、`DashboardSiteHeader`、`DashboardBreadcrumb` 这类既不属于某套
布局、又看不出渲染表面的旧名字，也不为旧名字提供兼容导出。

管理端侧栏只有一种贴边形态。`Sidebar` 与 `ManageSidebar` 都不接受外观变体参数，
公共层也不保留 `inset` / `floating` 的条件样式；业务仓不能通过传参恢复圆角内嵌侧栏。
侧栏的收起状态由 `ManageLayout` / `ManageShell` 内部持有，默认展开并支持收起。业务仓
不传展开状态，也不直接设置 `SidebarProvider`；该状态只在当前布局生命周期内有效，不写入 cookie。

收起动画遵循统一的动态规范：侧栏位移与内容区留白宽度使用 `--motion-base`（200ms）
同步变化，侧栏内部内容使用 `--motion-fast`（150ms）淡出，避免“先透明再滑动”的错位。
收起完成后侧栏 `inert` 且 `aria-hidden`，内部链接不可聚焦、不可点击；`SidebarTrigger`
同步更新 `aria-expanded` 与无障碍名称（`Collapse sidebar` / `Expand sidebar`）。收起态
保留左缘边缘热区用于展开，触屏 / 移动端不显示该热区，继续使用抽屉。所有动画在
`prefers-reduced-motion` 下关闭。

用户菜单同样只有一种位置：`ManageSidebar` 根据 `userMenu` 数据把它固定在品牌区右侧，
不接受调用方把菜单放进 footer、调整尺寸或覆盖样式。业务只提供用户、菜单项和登出动作。

布局壳不接受尺寸与样式覆盖。`ManageLayout` / `ManageShell` 不暴露 `sidebarWidth`、
`headerHeight` 或 `className`，`ManageHeader` 不暴露 `height`、`sticky` 或 `className`，
`WorkspaceLayout` 不暴露 `className` / `contentClassName`。顶栏高度、内边距、吸顶行为、
侧栏宽度与内容区间距全部由 common 决定；业务只能提供内容节点（品牌、导航、面包屑、
动作、页脚），不能通过 class 或变体参数把外壳改成另一套视觉。

## 二、字号只有一套 token

业务代码只用 `text-ui-*`，不要写 `text-[13px]` 这类魔法值。token 定义在
`packages/web/styles.css` 的 `--type-ui-*`：

| token | 字号 / 行高 | 用途 |
| --- | --- | --- |
| `text-ui-2xs` | 12px / 16px | 表头、单位、口径提示；只用于辅助信息，受 `--type-ui-min` 下限约束 |
| `text-ui-xs` | 12px / 16px | `xs` 尺寸按钮、密集标签 |
| `text-ui-sm` | 13px / 20px | **正文默认**：表格单元格、输入框、按钮、卡片标题 |
| `text-ui-md` | 14px / 20px | 需要强调的正文、弹窗标题 |
| `text-ui-lg` | 15px / 20px | 页面内区块标题 |
| `text-ui-xl` | 24px / 32px | 页面主标题，全页只出现一次 |
| `text-ui-display-sm` | 30px / 1.2 | 大号读数、展示页 |
| `text-ui-display-md` | 36px / 1.1 | 仅营销 / 展示页 |

约定：

- 业务界面不使用 `text-base`（16px）；它只出现在营销/展示页。
- 表头不是标题：`TableHead` 使用 `text-muted-foreground` 退后，不用极小字号抢层级。
  用颜色和字号退后，而不是靠加粗抢注意力。
- `--type-ui-min` 是全站字号下限。不得在业务代码写小于该值的任意 px/rem 字号，
  也不得绕过 `text-ui-*` 自行构造新字号。
- 层级靠**字重 + 颜色**拉开，不靠字号跳级：`font-medium` + `text-foreground` 是
  「主」，`font-normal` + `text-muted-foreground` 是「次」。
- 大数字（金额、总量）用 `text-ui-xl font-semibold tracking-tight`，单位用同行的
  `text-ui-sm text-muted-foreground` 承接。

## 三、数字与读数

`Stat` / `StatGroup` 是唯一推荐的读数呈现方式：

```tsx
<StatGroup columns={4}>
  <Stat label="TTFT" value="412 ms" hint="样本 128 次" />
  <Stat label="TPS" value="68.4 t/s" hint="样本 121 次" />
  <Stat label="请求数" value="142" onClick={openList} />
</StatGroup>
```

- 三段结构固定：12px 灰标签（`text-ui-2xs`）→ `font-mono text-ui-lg` 读数 →
  12px 灰口径。
- `hint` 承载口径（样本量、时间窗口）。缺数据时写「样本不足」，不要写 0。
- 需要提醒的读数（未配置凭证、超阈值）用 `tone="warning"`，不要新造颜色。
- 可点击的读数用 `onClick`，悬停只有 `bg-background/60`，不加按钮描边。

## 四、控件

高度来自 `--control-*`，业务不要写 `h-8`、`h-9` 之类：

| token | 高度 | 使用场景 |
| --- | --- | --- |
| `--control-xs` | 24px | 表格行内、标签旁的图标按钮 |
| `--control-sm` | 30px | 次级操作 |
| `--control-card-head` | 26px | 44px 卡片标题条内的按钮、输入框、下拉与 combobox |
| `--control-md` | **32px** | **默认**：按钮、输入框、`FilterBar`、日期选择器 |
| `--control-lg` | 40px | 表单底部主操作、强调型输入 |
| `--control-search` | 40px | 命令面板、全局搜索 |

`Button` 的 `size` 与高度对应：`xs` 24px（12px 字）、`sm` 30px、`default` 32px
（13px 字）、`lg` 40px。**默认按钮就是 32px / 13px**，业务不需要再压尺寸。

- **输入框是灰底填充**：`border-input/60 bg-muted/50`，悬停加深，聚焦转白并显示
  `ring`。这是与「描边输入框」最大的差别，也是让表单看起来更轻的关键。
- 按钮只有三种语气：`default`（主操作，实心）、`outline`（次操作）、`ghost`
  （行内/图标）。不要用彩色按钮表达状态，状态交给 `Badge`。
- `FilterBar` 的控件一律 `control-md`，工具条整体高度与 44px 卡片头对齐。
- 横向 `TabsList` 外高固定为 `control-md`，内部 trigger 用 `control-sm`；它和按钮、
  输入框共用同一条页面工具带时不得把行高撑高，避免切页时内容整体上下抖动。
- `Badge` 是胶囊（`rounded-4xl`）、12px，永远只承载一个状态词。
- 同一列里语义相同的标签只能有一种视觉：要么都是 `Badge`，要么都是 `StatusText`。
- `Label` 13px，放在控件上方，间距 `space-y-1.5`；不要用占位符代替标签。

## 五、单层表面、发丝描边

- `.surface-card` 是唯一外壳：`background: var(--cf-surface)`、1px
  `var(--cf-line-overlay)` 真边框、`--radius-ui-lg`（12px）圆角、
  `0 1px 2px rgb(0 0 0 / 5%)` 环境阴影（暗色下加深到 35%）。
- `SurfaceCardHeader` 固定 44px 高、背景 `--cf-surface-elevated`、`px-4`。使用
  `contentInset` 时底部预留 8px 并用 `-mb-2` 收回布局占位：标题条可见高度始终为
  36px，内容在可见区域内垂直居中，背景仍向下延伸 8px 作为接缝底色。它同时是
  基础控件的尺寸槽位：Button、Input、SelectTrigger、combobox 放进标题条后自动收敛
  到 `--control-card-head`（26px），页面不再逐个传 `size` 或 `h-7`。
- `SurfaceCardBody` 使用 `contentInset` 时：上边框、顶部
  `rounded-t-(--radius-ui-lg)`、`px-4 pb-4 pt-4`，并带 1px 级 micro 阴影。内容面
  从标题条 36px 可见区域的下沿开始，由标题条延伸出的 8px 背景形成圆角接缝；不得
  再用 Body 的负外边距参与布局，否则会改变标题条可见高度并造成文字位置抖动。
- 业务页面不自行使用 `shadow-*`。边框由外壳直接绘制，避免 inset 内阴影被 Header/Body
  背景覆盖而出现断线；也不得使用 `clip-path` 或叠层伪造圆角。
- 分隔线用 `border-b` / `border-t`，只画在真正的分界处，不要给每行都画框。
- 圆角：容器 `--radius-ui-lg`（12px），控件 `--radius-ui-md`（8px），画布级容器
  `rounded-xl`，胶囊 `--radius-pill`。同一层级只用一种。

## 六、主题与色板

主题切换是 common 的内置能力，业务不要再自己写一套。两个维度彼此独立：

**明暗主题**：`WebThemeProvider` 由内核自动挂载，应用只消费 `useTheme()`。取值
`light | dark | system`，`system` 跟随系统偏好；结果写到 `<html class="dark">` 与
`color-scheme`。存储键默认 `web-theme`，切换组件用 `ThemeSwitcher`。

**产品色板**：`WebColorThemeProvider` 同样由内核挂载，应用只消费 `useColorTheme()`。
内置两套——`neutral`（**默认**，近黑操作色 + 石墨强调）与 `cloudflare`（蓝色操作色 +
橙色品牌强调），清单见 `WEB_COLOR_THEMES`。生效方式是
`<html data-palette="neutral|cloudflare">`，颜色仍由 `styles.css` 的 `--cf-*` token
决定，不要在组件里写死品牌色。切换组件用 `ColorThemeSwitcher`，存储键默认
`web-color-theme`。

**图表与语义色**：

- 图表分类色固定为 `--chart-cat-1..6`，**不跟随产品色板，也不跟随明暗主题**；
  两套色板下保持同一组可辨识颜色。
- 语义色只在需要判断时出现：`success`（绿）、`warning`（橙）、`destructive`（红）。
- 一屏内的彩色元素不超过两类；多了就等于没有重点。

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

改公共组件后至少做三件事：

1. 跑 `packages/web` 的类型检查与单测（`pnpm --filter @taicode/common-web typecheck`
   与 `test`）；涉及表面的改动看 `components/surface-card/index.test.tsx`；
2. 在两个控制台各抽查一页：account 的权限历史 / 组织详情、notice 的公告列表 /
   投放排期，确认三层表面、44px 标题条和工具条没有塌；
3. 在浅色 + 深色、`neutral` + `cloudflare` 两种色板下各看一眼图表与按钮，确认
   图表颜色不随色板漂移。

## 十、common 统一规范（B1–B30）

以下规则由 common 统一实现，业务页面直接引用对应组件，不再各自写一套。

| # | 规范 | 归属组件 / 工具 |
| --- | --- | --- |
| B1 | 按钮按场景取尺寸：默认 `default`（32px/13px）；表格操作行使用 `sm` 并收敛到 28px；卡片头控件由槽位统一收敛到 26px；纯图标用 `icon-*`。不得用上下 padding 把按钮撑高 | `Button`、`SurfaceCardHeader`、`DataTable` |
| B2 | 表格操作列在桌面端使用 `icon + 文字`，不混用纯图标与纯文字；移动端由 `ListActions` 自动收敛：单个操作显示可访问的图标按钮，两个及以上操作进入「更多操作」菜单，危险项保留 destructive 语义。`DataTable` 同时忽略操作列的桌面 `minWidth`，把 sticky 操作列收成菜单自身宽度，表头文案只保留给辅助技术。业务页面不得逐页手写移动端断点或列宽覆盖 | `ListAction`、`ListActions`、`DataTable` |
| B3 | 删除、启用 / 禁用、权限变更等破坏性操作必须二次输入确认 | `InputConfirm` / `ConfirmDialog` |
| B4 | 「类型 / 分类」切换与「字段筛选」分两行，代表不同层级 | `FilterBar` + Tabs |
| B5 | 搜索 / 筛选输入统一 3 秒防抖，由共用 Hook 保证 | `useDebouncedCallback`（`DEFAULT_DEBOUNCE_MS = 3000`） |
| B6 | 接口错误除一行提示外，提供 `{...}` 按钮打开错误详情弹窗 | `ErrorDetails` |
| B7 | 大数据列表默认最近 7 天、单次最多 30 天、不支持到时分秒；预设「最近 7 天 / 30 天」 | `utils/date-range`、`FilterBar` 日期编辑器 |
| B8 | 统一骨架加载，禁止「加载中…」纯文字占位 | `LoadingSkeleton` |
| B9 | 自身 ID 灰色可复制；引用 ID 彩色可交互；超长 ID 一律截断 | `IdCell`、`EntityReference`、`toShortId` |
| B10 | 图表图例可点击切换；hover 显示系列名；分类色用 `--chart-cat-*`，**不跟随产品色板与明暗主题** | `SurfaceCard`、图表套件 |
| B11 | 单层卡片表面：12px 外圆角、1px 真实边框、极轻环境阴影、44px 标题条背景（可见布局高 36px + 8px 接缝底色）。外圆角、边框、阴影与溢出裁切只能由 `SurfaceCardShell` 持有；`SurfaceCardHeader` 用 `contentInset` 持有 8px 接缝，`SurfaceCardBody` 用 `contentInset` 生成内容面顶部圆角，不得让页面自行拼装或再用 Body 负外边距制造叠压。普通、图表与可折叠分区统一由 `surface-card` 模块提供，表格与甘特图也必须共用这套基础组件 | `SurfaceCard` / `CollapsibleSurface` / `DataTable` / `GanttChart` |
| B12 | 复杂详情页用侧边导航，横向 Tabs 只用于简单分类切换 | 页面布局 |
| B13 | 弹窗统一 header / body / footer 与宽度 token，禁止内容顶边 | `FormDialog` |
| B14 | 本地搜索统一用 `fuse.js`，并为名称类字段配置更高权重 | `DataTable` 本地筛选、`SearchableSelect` 模块（含单选与多选） |
| B15 | 表格筛选工具条与 44px `SurfaceCardHeader` 保持同一固定高度，不因输入框或按钮撑高；标题条里的 Button、Input、SelectTrigger、combobox 由槽位统一收敛到 26px，业务页面禁止用上下 padding、负外边距或逐个 `size` / `h-7` 伪造居中与尺寸，并保证并排卡片标题条对齐 | `DataTable`、`SurfaceCardHeader`、`--control-card-head` |
| B16 | 弹出层内的选项宽度必须服从内容区，禁止固定宽度越过 popover padding；hover / focus 背景只能在内容区内 | `FilterBar`、所有 popover/select 选项 |
| B17 | 页面级的新建、添加、导入、导出、刷新等操作必须放在页面工具行，禁止塞进表格头：管理端使用 `ManageContent.toolbar`，用户工作台使用 `WorkspacePageActions` 渲染到面包屑同行右侧。`DataTable.toolbar` 只承载列设置、局部搜索、批量选择等表格级工具 | `ManageContent`、`WorkspacePageActions`、`DataTable` |
| B18 | 导航与面包屑中的每一级路由都必须按当前语言解析；存在对应 locale key 时禁止回退展示 URL slug | `RouteBreadcrumb`、路由定义 |
| B19 | 表格列拖拽手柄固定在表头右侧并保留占位，不能因 hover 出现/消失挤动表头内容；放置目标必须有清楚的底色，并按插入方向显示左侧或右侧指示条 | `DataTable` |
| B20 | 页面级筛选条件必须由路由 search schema 声明，页面通过类型安全的 `search` / `updateSearch` 读写；`search` 与 `updateSearch` 一并作为 props 传入筛选组件，组件不得自行维护第二份权威筛选状态。服务端分页列表不得用仅过滤当前页的表格内搜索伪装成全量搜索 | 路由定义、`RoutePageProps`、`FilterBar`、`DataTable` |
| B20.1 | 服务端返回 `{ list, next }` 的游标列表固定使用“加载更多”：页脚只显示已加载条数、加载状态和结束状态，禁止渲染页码、总页数或伪造总数；筛选、排序变化时必须清空已加载数据并从首批重新开始 | `DataTable.footer`、`LoadMore`、路由 search |
| B21 | 页面级筛选与页面动作共用 `ManageContent` 顶部一行：筛选占用剩余宽度，刷新、清理、新建等动作在右侧对齐；桌面端禁止拆成两条独立工具带。移动端只在空间不足时换行，且动作组仍靠右 | `ManageContent`、`FilterBar` |
| B22 | 主题切换内置：明暗走 `useTheme()` / `ThemeSwitcher`，产品色板走 `useColorTheme()` / `ColorThemeSwitcher`；业务不得自建 `data-theme` / `data-palette` 机制，也不得在组件里写死品牌色 | 内核 Provider、`styles.css` token |
| B23 | 业务仓库不得自建基础组件：缺的组件先补到 common，再回业务页面替换 | common `ui/` 与 `components/` |
| B24 | 桌面端筛选条件保持单行；放不下的条件必须按原顺序收进末尾「更多」菜单，菜单内仍可查看摘要、编辑和移除。移动端统一收成一个带已启用数量的「筛选项」入口，打开弹窗后集中完成条件选择、编辑、单项清除和清除全部，点「完成」关闭并保留当前 route search。禁止把隐藏条件只藏在横向滚动区里，也不得让条件把页面动作挤出可见区域。用于测量 chip 宽度的隐藏副本必须裁切在 1px 测量盒内，不得参与文档滚动宽度，窄屏不得产生页面横向溢出 | `FilterBar` |
| B25 | 用户态与管理态只使用两套业务布局：管理端 `/manage/*` 用 `ManageLayout`，登录后的用户工作区用 `WorkspaceLayout`；公开站点与认证入口使用应用自带的轻量壳。页面不得重复嵌套顶层布局 | `WorkspaceLayout`、`ManageLayout` |
| B26 | 用户工作台外壳在内容区左右和底部留小边距，顶部直接贴合导航带，并自带一张 12px 圆角内容卡；导航带与内容卡之间不得再留外层空白。业务页面不得再包整页圆角外框。活动、项目、用量等独立模块使用 `SurfaceCard`，但模块内部不得再嵌套同权重卡片 | `WorkspaceLayout`、`SurfaceCard` |
| B27 | 公共组件命名必须写明职责，同一职责的形态差异合并进一个模块，不再按表面复制第二套实现。布局专属组件统一使用 `Manage*` / `Workspace*` 前缀；顶栏与侧栏用户菜单统一使用 `UserMenu` 的 `variant`，导航链接统一使用 `NavigationLink` 契约；禁止继续新增 `NavMain`、`NavUser`、`UserNav` 这类脱离职责的简称 | `ManageSidebarNavigation`、`UserMenu`、`RouteBreadcrumb`、`NavigationLink` |
| B28 | 一张卡片只有一个 head：搜索、筛选等随内容变化的控件放进 `SurfaceCard.toolbar`，不得在内容面顶部另拼一条带分隔线的伪 head。当前路由标题由壳的面包屑统一承载，卡片标题只描述模块，禁止重复当前页面标题；只有一段内容且不需要模块标题时，`SurfaceCard` 不渲染空标题条。`DataTable` 自身就是完整表面，禁止再套一层 `SurfaceCard`；局部搜索与列设置等右对齐。标题条里的 Button、Input、SelectTrigger、combobox 及 icon 按钮由 `surface-card-header` 槽位自动收敛到 26px 和 14px 图标，页面不逐个手调 `size`、`h-7` 或字号 | `SurfaceCard`、`DataTable`、`styles.css` 槽位样式、`--control-card-head` |
| B29 | 登录后工作台的导航链接必须走路由：壳默认使用 `RouterNavigationLink`（有路由内核时 SPA 接管），按语言前缀等业务约定需要时由应用注入自己的链接组件；不得让产品导航退化成整页刷新的普通 `<a>` | `RouterNavigationLink`、`WorkspaceLayout` |
| B30 | 用户中心一级导航只承载稳定大类（如账号、组织），同一业务域内的概览、安全、偏好、API Key、API Secret、邀请收敛为二级菜单。二级菜单放在内容卡内部，不增加新的一级 tab，也不恢复应用级侧栏 | `WorkspaceLayout`、`AccountSectionNavigation` |
| B31 | 管理后台入口由 auth 的 `hasManagePermission` 统一判定，`UserMenu` 内部组装入口，固定文案与 `/manage` 跳转，排在普通菜单项之后、退出登录之前；入口组件不对外导出，也不得为入口单独配置 icon、label、href，业务菜单不手写 anyOf 权限列表 | `hasManagePermission`、`UserMenu` |
| B32 | 表格多选由 `DataTable.selection` 内置首列复选框，选择状态由业务受控；表头全选只作用于当前筛选后的可选行，支持 indeterminate 与 `isRowSelectable`，批量操作放 `DataTable.toolbar`。窄屏横向滚动使用零高度 overlay 滑块，不占布局、不出现原生白色轨道 | `DataTable`、`DataTableSelection` |
| B33 | 引用详情需要跳转等前置动作时使用 `EntityReference.leadingActions`，固定在详情弹层底部左侧；不要复制一层引用标签或在表格单元格里另塞操作按钮 | `EntityReference`、`ReferenceTag` |
| B34 | 接口的查询条件在页面上必须有对应的 `FilterBar` 条件，字段名与服务端契约保持一致；服务端按字段过滤时，不得用只过滤当前结果集的 `DataTable.searchable` 代替。参数为空即不筛选，条件 chip 只在该字段有值时出现。列表接口没有查询参数时，才允许 `DataTable.searchable` 作为纯本地检索 | `FilterBar`、`DataTable`、路由 search |
| B35 | 空状态拆成占位与内容两层：`EmptyPlaceholder` 只负责区域、尺寸和表面归属，`inline` 不绘制背景/圆角/阴影，`page` 由 `SurfaceCardShell` 提供唯一卡片表面；`EmptyView` 只负责图标、标题、说明与下一步动作，本身不持有卡片外观。`DataTable` 已内置 `inline` 占位，调用方只需在 `empty` 中传 `EmptyView`，禁止再用全局 CSS 或子选择器剥离第二层卡片 | `EmptyPlaceholder`、`EmptyView`、`DataTable`、`SurfaceCardShell` |

## 十一、组件清单

基础原语在 `source/ui/*`（shadcn 风格），业务组件在 `source/components/*`。业务页面
只能用这些；缺什么就先补到 common，禁止在业务仓库里另起一套。

| 场景 | 组件 |
| --- | --- |
| 页面壳 | `WorkspaceLayout`（登录后用户工作区）、`ManageLayout`（管理端） |
| 页面动作 | `WorkspacePageActions`（用户工作台页面级动作）、`ManageContent.toolbar`（管理端页面级动作） |
| 导航 | `ManageSidebar`（管理端侧栏，固定品牌区与用户菜单位置）、`ManageHeader`（管理端顶栏）、`ManageSidebarNavigation`（侧栏主导航）、`UserMenu`（`variant: 'header' | 'sidebar'`，内部含管理入口）、`RouteBreadcrumb`（路由面包屑）、`NavigationLink`（自定义链接契约） |
| 表面 | `SurfaceCard`、`CollapsibleSurface`、`Stat` / `StatGroup` |
| 字段 | `DescriptionList`（`pockets` 浅底块、`board` 连体棋盘、`label-strips` 左标签横条、`value-first` 大值小标签） |
| 列表 | `DataTable`（含统计页脚、列设置、拖拽、内置多选与 overlay 横向滚动条）、`DataTableSelection`、`Pagination`、`ListActions`、`ResponsiveActionButton` |
| 筛选 | `FilterBar`、`DateRangePicker`、`SearchableSelect`、`UserSearch` |
| 图表 | `SurfaceCard` 承载的图表套件、`GanttChart` |
| 标识 | `IdCell`、`EntityReference`（含 `leadingActions`）、`ReferenceTag`、`Badge`、`StatusText` |
| 反馈 | `ErrorDetails`（`{...}` 错误详情）、`LoadingSkeleton`、`EmptyPlaceholder` + `EmptyView`、内核内置 toast（`useCore().toaster`） |
| 编辑 | `FormDialog`、`CodeBlock`、`JsonView`、`JsonValueTag`、`JsonSchemaEditor`、`PhoneNumberField` |
| 主题 | `ThemeSwitcher`、`ColorThemeSwitcher` |

## 十二、表面与页面工具条落地规则

这一节是 B11、B15、B17、B21、B22 的实施说明，页面实现与本节冲突时以本节为准。

1. **表面只有一个所有者。** `SurfaceCardShell` 负责外圆角、描边、环境阴影和裁切；`Header` 负责 44px 标题条背景、36px 可见布局和 8px 接缝，`Body` 通过 `contentInset` 负责内容面顶部圆角、上分隔线和内边距。不得在业务页面复制这些样式。
2. **边框只能画一次。** `surface-card` 在外壳上绘制 1px 真实边框；Header/Body 的背景不得覆盖边框。不要用 `inset` 阴影模拟边框，也不要在业务侧再补 `ring` 或 `border`。
3. **工具条保持固定节奏。** 卡片头固定 44px，内部控件靠 flex 对齐，不用增加头部高度、上下 padding 或负 margin 来“补视觉”。并排卡片的头部必须齐平。
4. **页面操作在页面层。** 新建、添加、导入、导出、刷新、清理等动作，管理端进入 `ManageContent.toolbar`，用户工作台通过 `WorkspacePageActions` 进入面包屑同行右侧；列设置、局部搜索、批量选择等才留在 `DataTable.toolbar`。
5. **桌面一行，移动端有序换行。** 页面级筛选占剩余宽度，页面操作在桌面同一行右侧对齐；空间不足时筛选与操作分行，但操作组仍右对齐，不产生横向页面溢出。列表主操作统一用 `ResponsiveActionButton`，窄屏收为等宽图标按钮，不在业务页面重复断点类名。
6. **筛选状态由路由拥有。** 页面导出 search schema，筛选组件同时接收 `search` 与类型安全的 `updateSearch`；不得在组件里再造一份与 URL 脱离的权威状态。
7. **详情页侧栏复用表面组件。** 用户、组织等复杂详情页采用顶部信息卡 + 左侧粘性导航 + 右侧内容区；侧栏本身只要是独立表面，就必须使用 `SurfaceCardShell`，不在页面上另写边框和圆角。
8. **详情动作上送由公共布局负责。** 详情子路由直接用 `ManageToolbar`；需要留在当前内容列的局部操作使用 `ManageToolbarRegion`，业务仓库不得再自己实现 React portal 与工具栏注册逻辑。
9. **account 与 notice 同源落地。** account 的权限历史、组织详情和 notice 的公告、位置页面共用同一套 `SurfaceCard`、`ManageContent` 与 route search 约束；跨仓库修复样式或工具条规则时，必须同步检查另一个控制台的实现与文案。
