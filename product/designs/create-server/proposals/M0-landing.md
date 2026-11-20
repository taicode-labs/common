# M0 落地提案（历史）

> 状态：**已被取代（2026-11-20）**，只作历史。涉及契约形态的清单（槽位、`@taicode/common-server/app`、`defaultMiddlewares`、固定关闭步数等）已全部过时，现行规格见 [`../design.md`](../design.md)，迁移口径见其 §9。
>
> 原提案：把「定义 / 启动 / 出文档」落到 common 与 5 个消费仓，并给出每仓要改的文件与验收方式。
>
> 仍然有效的部分——**单仓串行迁移的顺序与注意事项**（与实现形态无关）：
>
> - 顺序：`release` → `account` → `expense` → `notice` → `open-trade`；每仓独立 PR，lint / test / build 全绿再进下一仓。
> - `release`：openapi 生成器与 `version` 取值需要一起改，预期 diff 要提前列入白名单。
> - `account`：LDAP 服务器与 cookie / 限流插件必须在装配期注册，并在关闭时释放。
> - `expense`：queue consumer 与 cron 是后台常驻资源，迁移时必须映射到插件的 `onReady` 与单元 `dispose`。
> - `notice`：邮件 worker 的 start / stop 同样是常驻资源，别只搬骨架。
> - `open-trade`：websocket、路径前缀与自定义 logger 三条差异要先在仓内落成插件能力。
> - 回滚以「恢复旧的 `createApp()` 入口」为单位，按仓独立回退；不要跨仓同时切换。
>
> 正文已按 `../design.md` §11 的维护约定删除，避免过时的契约形态被当成规格。
