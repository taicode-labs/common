# P1 落地提案：boot / shutdown 骨架（历史）

> 状态：**已被取代（2026-11-20）**，只作历史。本文写作时的 `ServerConfig`、`prepare / compose / activate` 三段、固定关闭步数与 `ctx.readConfig` 等形态都已不存在；现行装配序与关闭序见 [`../design.md`](../design.md) §7。
>
> 原提案：把四家 `createApp()` 里同构的初始化次序、关闭次序、信号处理与 env 分层加载抽进框架，先在 notice 试点、再迁 account。
>
> 取代原因：单元模型把「顺序」变成声明序的直接结果——装配按 `stores → configs → clients → services` 逐层 `create` 后 `init`，关闭按层逆声明序 `dispose`，不需要另立骨架阶段与可插入的关闭步骤。试点仓的选择（notice → account）也已过时，现行迁移顺序见 `M0-landing.md` 的记录与 `../design.md` §9。
>
> 正文已按 `../design.md` §11 的维护约定删除，避免旧的 `ServerConfig` 形态被当成规格。
