# operationId 规范暂未覆盖的问题

> 状态：迁移记录。本文记录 account、notice 按 operationId 规范收口时遇到的、当前规范还无法稳定机械判断的问题。这里不是新规范，后续需要 common 与业务仓共同确认后再提升为正式规则。

## 1. 聚合快照缺少统一 schema

`get` 允许返回“单个聚合对象”，但规范尚未定义聚合对象的基础形状。目前存在这些形态：

- `getDashboardOverview`：返回统计摘要、趋势、分布、排行等混合字段。
- `getPlatformOverview`：返回统计摘要和多组趋势。
- `getSelfUserInvitationOverview`：返回邀请码、邀请关系、总数、趋势和当日创建状态。
- `getUserInvitation`：返回邀请码详情、趋势和邀请关系。
- `getSelfUserMembership`：返回当前组织、祖先、成员和子组织。
- `getSelfUserPermissionApi`：返回 `{ apis }`。

待确认：

- 聚合快照是否必须统一包在命名对象中，例如 `{ summary, trends, list }`。
- 聚合快照中的数组是否必须有 `total`。
- 聚合快照是否允许直接返回数组；notice 的邮件供应商统计和健康状态目前仍是数组。

## 2. 时间序列和统计查询缺少业务约定

common 已提供 `rangeQueryParamsSchema`、`statisticQueryParamsSchema` 及对应结果工厂，但业务侧仍有未对齐接口：

- notice `queryEmailProviderTrend`
  - 当前请求是 `{ days, providerIds }`。
  - 当前返回是 `EmailProviderTrendItem[]`。
  - 尚未决定使用 `range` 还是 `statistic` 语义，也没有统一 `step`、时区、空桶补齐和排序规则。
- account `queryAnyUserInvitationCode`
  - 请求已改为标准 `{ filter, paging, sort }`。
  - 返回同时包含 `total`、`list` 和 `trend`，不是纯 `queryResultSchema`。

待确认：

- 分页列表附带趋势时，应拆成两个接口，还是允许 `query` 返回“分页结果 + 聚合附加块”。
- 时间窗口使用 `[开始, 结束]`、自然日窗口，还是 `days` 这类相对窗口。
- 时区、日期边界、空数据点和聚合步长的默认行为。

## 3. health / stats 的返回形态未统一

当前 notice 存在：

- `getEmailProviderStats` 返回数组。
- `getEmailProviderHealth` 返回数组。

它们不是单个资源，也不是标准 `query` 或 `list`。`stats`、`health` 作为 qualifier 的命名已经明确，但返回结构还没有统一约定。

待确认：

- 是否统一返回 `{ list }`、`{ total, list }`，还是定义 `getXxxHealth` 专用聚合对象。
- 健康检查是否允许部分失败，以及部分失败时是否仍使用成功响应信封。
- 统计结果为空时返回空数组、空对象，还是对应总数的零值结构。

## 4. common 暂未机械校验请求/返回基础 schema

当前 `validatePermissionOpenApi` 已校验 operationId、path、scope、OwnerType 和 action 对应关系，但还不能稳定校验：

- `list` 是否真的没有 `filter` / `paging` / `sort`。
- `query` 是否真的使用标准查询请求。
- `query` 的 `data` 是否真的是 `{ total, list }`。
- `get` 是否真的只定位单个资源或聚合快照。
- `map` 输出是否与输入等长、同序。

迁移期间需要在项目测试里补充机械审计，尤其是 OpenAPI 生成后的结构检查。

## 5. `queryParamsSchema` 可选 sort 的类型输出需要复核

使用 `queryParamsSchema(filter, sortEnum, { sort: 'optional' })` 时，运行时允许省略 `sort`，但 TypeScript 推断出的参数类型仍把 `sort` 属性视为必填的 `... | undefined`。

这会让服务层单测必须显式传 `sort: undefined`。后续需要确认是 common 工厂类型定义问题，还是调用方应改用统一输入类型。

## 6. UI 查询状态与接口契约尚未形成共同规范

当前前端会自行决定：

- 筛选条件是否进入 URL。
- 翻页时是否保留排序和过滤条件。
- 日期范围使用哪种字符串格式。
- 列表页是否默认请求第一页。

这些是接口可用性的一部分，但目前不属于 operationId 规范。后续应补一份查询参数与前端 URL state 的对照规则。

