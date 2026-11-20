# `defineServer` 接口逐个细化（历史）

> 状态：**已被取代（2026-11-20）**，只作历史。分相 `M1–M7` 的 ctx 类型与 `R / C / S` 泛型都没有落地；现行 ctx 契约见 [`../design.md`](../design.md) §6，单元定义见 §4。
>
> 原提案：N1 槽位口径的类型细化——分阶段 ctx（`ResourcesContext` → `ConfigContext` → `ServiceContext` → `MiddlewareContext` → `RouterContext`）、`R / C / S` 泛型推导、`Live<>` 资源视图、品牌化的 `Server`，以及一份负向类型用例清单。
>
> 取代原因：随 N1 一起被单元模型取代。现行做法是每个单元用 `define*` 声明自己的 `uses`，ctx 由 `ViewOf` 按层裁剪（拿不到的键在类型上不存在），不需要分相 ctx 类型，也不需要在框架层定义资源视图与品牌。
>
> 正文已按 `../design.md` §11 的维护约定删除，避免与现行规格并存。
