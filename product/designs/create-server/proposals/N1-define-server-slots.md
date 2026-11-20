# `defineServer` 槽位口径（历史）

> 状态：**已被取代（2026-11-20）**，只作历史。`resources / config / clients / services / middlewares / routers` 这套槽位没有落地；现行规格是 [`../design.md`](../design.md) 的**单元模型**（`stores / configs / clients / services` + `uses` + `plugins` + `routes`），环境连接归 store、运行期配置归 config 单元、功能中间件归 plugin、路由归 `routes`。
>
> 原提案：把 `ServerConfig` 的键顺序当作分层，五个工厂槽位只能引用排在它前面的槽位产物，并把这种可见性做成编译期约束。
>
> 取代原因：① 一个仓可以有多个 config 与多个服务单元，扁平槽位表达不了「单元级依赖」；② 中间件需要的是「插件能力」（挂在 app 上、可读 config/clients/services），不是一个统一的 middlewares 数组槽位；③ 路由要能按 operation 声明 `uses` 与访问控制，不能只拿整份 services。
>
> 正文已按 `../design.md` §11 的维护约定删除，避免与现行规格并存。
