# Web API 契约

前端 API client 来自后端 OpenAPI 生成链路：

```text
server router/schema -> OpenAPI -> web/build/openapi.json -> web/source/clients/<service>
```

`operationId` 会影响生成 SDK 方法名，也可能关联权限或审计。修改接口后要同步检查并升级生成 client、全部前端调用和权限检查，删除旧方法名与旧调用。前端不得通过手改生成文件修复契约问题，应修改契约源并重新生成。

读取 client 前先确认生成器的命名、错误处理和 nullable 约定。页面层不要重新定义一套与 OpenAPI 冲突的响应类型；需要视图模型时，在生成类型之上做显式转换。

产品 API 默认使用 POST，包括读取、列表和查询。前端不能因为操作是只读就绕过生成 client 改用 GET，也不能自行把 path 参数、query 或 body 重新编码；服务根信息、健康探针、OAuth/邀请跳转等特殊 GET 入口按后端契约或浏览器导航方式调用。

## 调用边界

- API client 层负责 base URL、认证头、序列化、反序列化和通用错误转换；页面组件不拼接 URL、不读取原始 token，也不解析自然语言错误。
- 生成 client 如果提供 `throwOnError` 或等价选项，项目应在适配层统一启用并验证 4xx/5xx 行为；不要让调用方同时处理“错误返回值”和“抛出异常”两套不一致协议。
- Promise 错误可通过项目统一的 Result/catch helper 转为显式结果。Service 可以补充业务上下文或转换稳定错误，但不决定 Toast；Component 决定交互反馈。捕获后原样重抛不构成错误处理。
- query key 必须包含会影响结果的用户、租户、筛选、排序和分页参数；切换身份范围时必须失效旧 key。
- 取消请求、竞态响应和重复提交由数据层统一处理；后返回的旧请求不能覆盖较新的选择。
- 401、403、404、409、429 和 5xx 应映射到可恢复的 UI 状态；错误 code 到文案的映射集中维护并支持未知 code 的兜底。
- 仅在 API 契约明确允许时启用乐观更新；更新失败必须恢复缓存并保留用户可理解的冲突信息。

## 生成链路检查

契约变更后按顺序检查：OpenAPI diff、client 生成 diff、调用方编译、权限/审计标识、缓存 key、错误映射和关键页面。若 operationId 改名，搜索旧方法名和旧能力码；若字段改名或 nullable 改变，搜索所有解构、表单默认值和空状态分支。
