# Cloudflare 风格设计系统（评估稿）

独立于现有组件库的一套 **可视化设计系统**，参照 Cloudflare Dashboard 的视觉语言。
用于先行评估，**不改动** `packages/web/styles.css`。所有取值均从真实
dash.cloudflare.com（2026）的 computed styles 抓取校准。

> 设计结论：现代 Cloudflare Dashboard 是「**中性灰 + 彩色交互**」体系。
> 主色（`--cf-blue-*`，可被 `data-palette` 替换）承载主操作与链接；
> 品牌色（`--cf-brand-*`，可被 `data-brand` 替换）仅供 Logo、图表与强调。
> **两者是两个正交维度，可任意组合（5 × 6 = 30 种）。**

## 文件

| 文件 | 说明 |
| --- | --- |
| `index.html` | 展示页：色彩 / 排版 / 间距圆角阴影 / 组件 / 页面范例 / 使用规范 |
| `tokens.css` | 设计 token（`--cf-*` 原子色 + `--color-*` 语义 token），含亮/暗双主题 |
| `design-system.css` | 展示页与组件外观样式 |

## 预览

直接用浏览器打开 `index.html`，或在本目录起静态服务：

```bash
npx serve packages/web/design
# 或
python3 -m http.server -d packages/web/design 8080
```

右上角按钮可切换明 / 暗主题；「色彩」章节中部可选主色方案与品牌色。

## 落地到组件库

`tokens.css` 里的语义 token 已按 shadcn 习惯命名，评估通过后可映射到
`packages/web/styles.css` 的 `:root` / `.dark`：

| 本设计系统 | styles.css（shadcn） |
| --- | --- |
| `--color-primary` (`#3B82F6` 蓝) | `--primary` |
| `--color-primary-foreground` | `--primary-foreground` |
| `--color-border` | `--border` / `--input` |
| `--color-ring` | `--ring` |
| `--color-background` / `--color-surface` | `--background` / `--card` |
| `--cf-chart-1..5` | `--chart-1..5` |

HEX 可按需转换为 `oklch(...)` 以与现有变量风格保持一致。

## 表面层级 token

Dashboard 的层次感来自「灰容器包白面」，而不是阴影堆叠：

暗色不是简单反色：**层级镜像浅色**（页面 `<` 容器 `<` 纸面），相邻层差 ~8 级灰，
使「灰容器包白面」的对比与浅色感知一致。

| Token | 亮色 | 暗色 | 用途 |
| --- | --- | --- | --- |
| `--color-background` | `#FBFBFB` | `#141414` | 页面底 |
| `--cf-surface` | `#FFFFFF` | `#222222` | 内容纸面（卡片 body、表格行、节点白底） |
| `--cf-surface-2` | `#FCFCFC` | `#1A1A1A` | 工作流画布底色 |
| `--cf-elevated` | `#FAFAFA` | `#1E1E1E` | 抬升面（节点 4px 灰框） |
| `--cf-fill` | `#F6F6F6` | `#1C1C1C` | 卡片 / 面板容器灰底（header 灰条） |
| `--cf-overlay` | `#FBFBFB` | `#2A2A2A` | header hover |
| `--cf-hairline` | `#EBEBEB` | `#2E2E2E` | 画布 1px 描边 |
| `--cf-line-1` | `rgba(0,0,0,.10)` | `rgba(255,255,255,.10)` | ring / 分隔线 |
| `--cf-line-2` | `rgba(0,0,0,.15)` | `rgba(255,255,255,.15)` | 强分隔线 |
| `--cf-wire` | `#D4D4D4` | `#3D3D3D` | 工作流连线 |
| `--cf-dot` / `--cf-dot-size` | `rgba(0,0,0,.08)` / `12px` | 白色 10% / `12px` | 画布点阵 |
| `--color-sidebar` / `--color-topbar` | `#FFFFFF` | `#1C1C1C` | 侧栏 / 顶栏 |
| `--cf-blue-grad-from/to`、`--cf-blue-ring`、`--cf-gradient-primary` | — | 暗色提亮一档 | 主按钮渐变与焦点环 |

`html` 按主题设置 `color-scheme: light` / `dark`，让滚动条、原生控件、
表单自动填充跟随主题；复选框 / 单选另有自绘实现（见下）。

## 页面级布局变量

| Token | 值 | 说明 |
| --- | --- | --- |
| `--layout-topbar-h` | `56px` | 顶栏高度 |
| `--layout-sidebar-w` | `248px` | 左侧分组导航宽度 |
| `--layout-toc-w` | `208px` | 右侧本页目录宽度（< 1440px 隐藏） |
| `--layout-content-max` | `940px` | 正文最大宽度 |

## 组件结构约定

**核心母题**：容器是灰底（`--cf-fill`），内容是一块**顶部圆角 12px 的白面**，
header 是那条通栏灰条。card / panel / rail-card / table 全部遵循同一套。

| 组件 | 结构 | header 规格 |
| --- | --- | --- |
| `.card` | `.card__header` + `.card__body` | `padding 10px 16px` / `14px 500` / `min-height 40px` / 灰字 / 无下边框 |
| `.panel` | `.panel__head` + `.panel__body` [+ `.panel__foot`] | 同上 |
| `.rail-card` | `.rail-card__head` + `.rail-card__body` | 同上 |
| `.table-wrap` | `thead`（灰条） + `tbody`（白面） | `thead th` `padding 8px 16px` / `12px 500` |

细节：

- header 整条可点击时用 `.card__header--link` / `.panel__head--link`，hover → `--cf-overlay`。
- 白面统一 `border-top: 1px solid var(--cf-line-1)` + `border-radius: 12px 12px 0 0`。
- 白面 `flex: 1`，避免容器底部漏出一条灰边。
- 首行 / 首格顶部圆角 12px，末行底部圆角 `--radius-lg`（`border-collapse: separate`）。
- `.card__body--rows`：内容为整行列表（`rail-row`）时零纵向 padding。
- 行高 44px，行 hover 亮色 `--cf-gray-100` / 暗色 `#2A2A2A`（`--color-row-hover`）。

## 工作流画布

`.flow` = 浅灰画布（`--cf-surface-2` + `--cf-hairline` + `--radius-lg`）+ 内部
`radial-gradient` 点阵（`--cf-dot` / `--cf-dot-size`，`background-position: center`）。
节点是 **4px 灰框（`--cf-elevated`）包白控件**的「双层面」结构，靠
`box-shadow: 0 0 0 1px --cf-line-2` 描边而非 border，避免嵌套错位。

| 选择器 | 宽度 | 说明 |
| --- | --- | --- |
| `.node` | `280px` | 普通节点，横向排列（图标 + 名称 + 计数） |
| `.node--center` | `340px` | 竖向卡片式，header + 多行 `node__row` |
| `.node--sm` | `180px` | 末端节点（如 Bindings） |
| `.flow__wire` | `48 × 168` | 纵向连线（3 × 48px 节点 + 2 × 12px 间距），`viewBox="0 0 48 168"` |
| `.flow__wire--h` | `48 × 24` | 横向连线 |
| `.flow--tight` | `150 / 190 / 118` | 窄容器（≤560px 主列）缩版 + 连线 48px |

`.node` 用 `flex: 0 1 auto; min-width: 0` 以便容器变窄时收缩，永不溢出画布。
`.flow--tight` 的几何是 `150 + 48 + 190 + 48 + 118 = 554`，正好嵌进组合范例
555px 的内容盒，标签与 `Disabled` 徽标均不截断。

## 表单控件

- 输入框：默认 `1px --cf-line-1` 边框，聚焦 `--cf-blue-500` ring（`box-shadow`，不加 border 厚度，避免跳动）。
- **复选框 / 单选为自绘**（`appearance: none`）：`16 × 16`，未选 `--color-surface` 底 +
  `0 0 0 1px --cf-line-2` 描边；选中填充 `--cf-blue-500`，对勾用 SVG data-URI，
  单选点用 `radial-gradient`。这样暗色下不会出现浏览器原生的白色控件。
- 开关轨道 36 × 20，选中 `--cf-blue-500`，滑块 `#fff` + `--shadow-sm`。

## 组合范例布局

`.composition__body` 为两栏网格 `grid-template-columns: minmax(0, 1fr) 264px`，
`gap: 16px`。主列用 `minmax(0, …)` 而非 `1fr`，才能让内部画布真正收缩到
可用宽度（`1fr` 的最小值是 `auto`，会被内容顶宽）。

## 页面范例 · Account 用户管理

`#users` 取 `account.taicode.app/manage/users` 的数据与交互，但改用 **Cloudflare Dashboard 的列表语言**
（与 Workers Overview 同一套），以**内嵌后台外壳**的形式呈现，可在同一页内对比多套主题。

| 类 | 作用 |
| --- | --- |
| `.app-frame` | 外壳：`--radius-lg` 裁切 + 1px 环描边（`--cf-line-1`）+ `--shadow-sm` |
| `.app-frame__bar` | 顶栏 48px：折叠按钮 + 面包屑 + 搜索 + 语言/主题图标 |
| `.app-frame__body` | `grid-template-columns: 224px minmax(0, 1fr)`；≤900px 收起侧栏 |
| `.app-nav` / `.app-nav__label` / `.app-nav__item` | 分组侧栏（h32 / 14px / 图标 16px）；分组标题 |
| `.app-nav__item.is-active` | 选中项 = `--color-active-bg` 灰底 + heading 色 + 500 |
| `.app-main` | 内容区内边距 `0 24px 24px`，底色 `--color-background` 与卡片形成层级 |
| `.app-page` / `__head` / `__title` / `__desc` / `__actions` | 页面骨架；标题 20px/600 + 简述 + 右侧操作 |
| `.btn--primary` / `.btn--secondary` | 主操作用 **Cloudflare 蓝**（创建用户）；刷新为描边按钮 |
| `.btn--icon` | 32px 方形图标按钮（排序方向） |
| `.list-card` | 白色列表卡：1px 环描边 + `--radius-lg`，分「工具条 / 表格 / 脚」三段 |
| `.list-card__bar` | 工具条：行内搜索 + 状态筛选 + 排序 + 方向按钮，底部 1px 发丝线 |
| `.list-card__foot` | 列表脚：左侧英文计数 + 右侧 `.pagination` |
| `.search-box` | 行内 1px 环搜索框，占弹性空间，`:focus-within` 蓝色聚焦环 |
| `.select` | 原生 `<select>` 皮肤（工具条内压到 h32） |
| `.utable` | 用户表格：36px 轻表头（`--cf-fill` 底 + 下发丝线）+ 48px 发丝线行，`:hover` 变 `--color-row-hover` |
| `.u-cell` / `.u-avatar` / `.u-meta` / `.u-name` / `.u-handle` | 用户单元格：32px 圆形字母头像 + 昵称 14/500 + `@handle` 12px |
| `.u-avatar--deleted` / `.u-row--deleted` | 已删除用户的灰化头像 / 降为 muted 的昵称 |
| `.state` + `.dot--success` / `--danger` | 状态列：**圆点 + 文字**（正常绿点 / 已删除红点），替代原来的胶囊标签 |
| `.u-date` | 创建时间列（muted，不换行） |
| `.row-acts` + `.icon-btn` / `.is-danger` | 行尾右对齐 icon 操作组（查看 / 重置密码 / 删除），危险项红色，`:disabled` 降透明度 |

数据为 `MOCK_USERS`（20 条，3 条已删除），由脚本渲染到 `#userRows`；真实后台共 89 位，
`TOTAL_USERS` 控制计数文案。状态筛选、排序（最近更新 / 最早创建 / 昵称 A→Z）与升降序切换均可用，
底部计数随筛选结果更新（`Showing 1 to 20 of 89 results`）。时间以 `2024年12月12日 20:39` 中文格式输出。

## 页面范例 · Account 用户详情

`#user-detail` 与 **Workers Overview 同一套语言**：顶部分段 tabs + 操作组，身份头给出字母头像、
名称、状态圆点与等宽 ID；正文拆成 `minmax(0,1fr) | 300px` 双栏——左列用 `.panel` 承载账户资料
（定义网格）与组织 / 角色 / 密钥 / 活动（发丝线记录行），右列用 `.rail-card` 承载系统标识、安全摘要，
并以红色 `.rail-card--danger` 收尾危险操作。层次全部由卡片、灰头白面与发丝线承载。

| 类 | 作用 |
| --- | --- |
| `.ud-page` | 页面竖排容器（`gap:18px`） |
| `.ud-topbar` / `__actions` | 顶部：分段 `.tabs`（概览 / 安全 / 权限 / 组织 / 活动 / 设置）+ 右侧操作组，底部 1px 发丝线 |
| `.ud-id` / `__avatar` / `__main` / `__name` / `__meta` | 身份头：44px 字母头像 + 20px/600 名称（内含 `.status` 状态胶囊）+ 等宽 ID / 创建时间 |
| `.ud-sep` | 元信息之间的 3px 圆点分隔符 |
| `.ud-grid` / `.ud-main` / `.ud-rail` | 双栏：`minmax(0,1fr) 300px`，`gap:16px`；主列 panel 组 / 右列 rail-card 组 |
| `.panel` / `.panel__head` / `.panel__title` / `.panel__body` | 复用全站卡片：灰头白面，`--flush` 变体承载记录行 |
| `.panel__action` | panel 头右侧 13px 蓝色次级链接（编辑 / 管理 / 新建密钥 / 查看全部） |
| `.kv-grid` / `.kv` / `.kv__k` / `.kv__v` | 定义网格 `repeat(2,minmax(0,1fr))`；12px muted label 上 / 14px value 下 |
| `.kv--wide` / `.kv__v.is-mono` / `.is-empty` / `.kv__hint` / `.kv__inline` | 跨列字段 / 等宽值 / 空值降 muted / 补充说明 / 「圆点 + 文字」容器 |
| `.rec` / `__main` / `__title` / `__sub` / `__meta` / `__action` | 发丝线记录行（组织 / 角色 / 密钥 / 活动）：14px/500 标题 + 12px muted 副行 + 行尾元信息 / icon 操作 |
| `.rec__sub.is-mono` | 记录行副行等宽（`org_*` / `role_*` / `tk_live_*`） |
| `.rec-empty` | 记录行空态 |
| `.rail-card` / `__head` / `__body` / `.rail-row` | 复用右栏信息卡：label/value 堆叠行（系统标识、安全） |
| `.rail-card--danger` / `.rail-danger__desc` | 红色环描边 + 红字头的危险卡 + 12px 说明 |
| `.btn--block` / `.btn--danger-soft` | 整行宽度 / 红字描边按钮（删除账户，悬浮转实心红） |
| `.status` / `.dot` / `.badge--gray` | 复用状态胶囊、圆点与中性徽标（正常 / 平台用户 / 未开启 2FA 等） |
| `.app-frame--detail` | 详情页外壳用 `overflow: clip`，避免圆角裁剪异常 |

响应式：≤1080px `.ud-grid` 收成单列；≤820px 顶部 `.tabs` 可横向滚动、`.ud-topbar__actions` 占满整行、
`.kv-grid` 变单列。全程无横向溢出。

## 主题切换

- `<html data-theme="light|dark">`，写入 `localStorage` 键 `cf-ds-theme`，首屏前读取避免闪烁。
- 色板卡片上的 HEX 由脚本实时计算（读取 `getComputedStyle(chip).backgroundColor`
  转 16 进制），并用 `MutationObserver` 监听 `data-theme` / `data-palette` / `data-brand`，
  保证暗色与切换配色后显示的都是当前实际值。

## 配色方案 Palette（主色）

在「色彩」章节顶部提供 5 套可即时切换的**主色**，点击卡片即写入
`<html data-palette="...">`（**azure 为缺省，直接移除该属性**）。
选择持久化在 `localStorage` 键 `cf-ds-palette`。

| `data-palette` | 名称 | 主色 500 | 深主色 600 | 定位 |
| --- | --- | --- | --- | --- |
| （无 / `azure`） | Azure 天蓝 | `#3B82F6` | `#0051C3` | Cloudflare Dashboard 原味 |
| `indigo` | Indigo 馥蓝 | `#4F46E5` | `#4338CA` | 更稳重的企业感，对比更强 |
| `teal` | Teal 青碧 | `#0D9488` | `#0F766E` | 清爽，适合数据分析类界面 |
| `violet` | Violet 紫罗兰 | `#7C3AED` | `#6D28D9` | 偏科技产品，视觉层次最丰富 |
| `graphite` | Graphite 石墨 | `#2B3140` | `#1D2230` | 近黑主操作，品牌色为唯一亮点 |

实现要点：

- 每套方案只覆盖 `--cf-blue-*`（含 `--cf-blue-grad-from/to`、`--cf-blue-ring`）一组原子色
  加上 `--cf-chart-1`，其余中性色与语义 token 复用同一套，所以全站自动跟随，无需逐套复制语义层。
- **不再覆盖 `--cf-brand-*`**：品牌色由独立维度 `data-brand` 控制（见下节），两套互不干扰。
- 派生半透明色（`--cf-primary-glow`、`--cf-accent-glow`、`--cf-ring-soft`、
  `--cf-ghost-hover`、`--cf-accent-tint`）全部用 `color-mix(in srgb, ...)` 从原子色计算，
  切换配色时自动变，不要在组件里写死 `rgba()`。
- 暗色下必须**单独**定义每套的 `--cf-blue-grad-from/to` 与 `--cf-blue-ring`：
  亮色渐变直接搬到暗背景会过曝，白字对比不足。当前取值经实测
  白字对比度 ≥ 6.8:1（violet）～ 12.2:1（teal），均过 WCAG AA。
- 新增一套方案 = 在 `tokens.css` 加 `[data-palette="xxx"]` 与
  `[data-theme="dark"][data-palette="xxx"]` 两块，再在 `index.html` 的
  `#paletteList` 加一张 `.palette-card[data-palette="xxx"]`（色条用内联 `background` 直接写 HEX）。

## 品牌色 Brand（独立维度）

品牌色用于 Logo、头像、图表 4xx、页面顶部光晕与强调片段，**与主色正交**。
点击 `#brandList` 的卡片写入 `<html data-brand="...">`（**orange 为缺省，直接移除该属性**），
选择持久化在 `localStorage` 键 `cf-ds-brand`。

| `data-brand` | 名称 | brand-500 | brand-600 | 定位 |
| --- | --- | --- | --- | --- |
| （无 / `orange`） | Orange 品牌橙 | `#F6821F` | `#E35F00` | Cloudflare 原味，暖且高辨识 |
| `amber` | Amber 琥珀 | `#F59E0B` | `#D97706` | 偏黄，比橙更柔和中性 |
| `emerald` | Emerald 翡翠 | `#10B981` | `#059666` | 与青碧主色同调时最和谐 |
| `cyan` | Cyan 青蓝 | `#06B6D4` | `#0891B2` | 冷色品牌色，整体更技术感 |
| `rose` | Rose 脍脂 | `#F43F5E` | `#E11D48` | 高注意力，适合强调转化 |
| `lilac` | Lilac 丁香 | `#A855F7` | `#9333EA` | 次强调最柔，不抢主色 |

实现要点：

- 品牌色 ramp 命名为 `--cf-brand-*`（50 / 100 / 300 / 500 / 600 / 700），
  **不再叫 `--cf-orange-*`**——品牌色不固定为橙。
- 每套只覆盖 `--cf-brand-*` 六个值；`--cf-chart-3`（4xx）、`--cf-accent-glow`、
  `--cf-accent-tint` 等派生 token 全部 `var(--cf-brand-500)`，一处改全站跟随。
  Logo `fill`、`.avatar`、`.spacing-bar`、`.radius-box`、`.badge--orange` 同理。
- 暗色下同样单独定义（`[data-theme="dark"][data-brand="xxx"]`）：
  暗色下 `500/600/700` 依次**变亮**，与亮色梯度相反，保证在 `#141414` 背景上不糊。
- 新增一套 = `tokens.css` 加 `[data-brand="xxx"]` + `[data-theme="dark"][data-brand="xxx"]`，
  再在 `index.html` 的 `#brandList` 加一张 `.brand-card`
  （`.brand-card__bars` 内 6 个 `<i>` 写 6 阶 HEX）。
- 组合预览：主色 5 × 品牌色 6 = **30 种**，`data-palette` 与 `data-brand` 任意叠加。

## 已知约束

- 无构建、无外链资源，直接双击 `index.html` 即可查看（HTTP 服务仅用于避免 file:// 缓存问题）。
- 布局在 1600px 视口下验证；`--layout-toc-w` 在 < 1440px 隐藏。
