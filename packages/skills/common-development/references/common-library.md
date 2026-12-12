# Common 库复用规范

当前 `@taicode/common-base`、`@taicode/common-server`、`@taicode/common-web` 版本和 exports 以各包自己的 `package.json` 为准，不引用旧 README 中的版本数字。

## common-base

优先从根入口或明确的子路径复用：

```ts
import { catchIt, logger, TtlCache } from '@taicode/common-base'
import { UserError, SystemError } from '@taicode/common-base/error'
import { Service } from '@taicode/common-base/service'
import { canonicalizeSetupValues, type SetupManifest } from '@taicode/common-base/setup'
```

能力包括错误处理、日志、Service、缓存、Disposer、EventEmitter、BatchingBuffer、FlowQueue、字符串/对象/数字工具、debounce/throttle，以及 setup 的 manifest / 检查结果 / 问题路径 / 规范化指纹契约。不要重新实现这些已有能力。

## common-server

根入口包含 `core` 与 `schema`；Redis 与队列走明确子路径：

```ts
import { routerSchema, queryParamsSchema } from '@taicode/common-server'
import { RedisQueueProvider } from '@taicode/common-server/redis-queue'
import { setupCheckResultSchema, setupManifestSchema } from '@taicode/common-server/schema'
```

后端装配、路由、Schema、setup 检查和队列应先检查 common-server 是否已有匹配抽象。`schema` 是纯 zod 工厂，不参与装配；setup 的请求 / 响应与 manifest schema 通过 `satisfies z.ZodType<...>` 与 `@taicode/common-base/setup` 的纯类型锁定。使用 peer dependency 要求的 Fastify、Redis、Zod 版本，不在业务包中制造重复封装。

## common-web

按 exports 使用明确子路径：

```ts
import { LoadingButton } from '@taicode/common-web/components/loading-button'
import type { DataTableSelection } from '@taicode/common-web/components/data-table'
import { useSignin } from '@taicode/common-web/features/signin'
import { SetupPage, SetupTemplate, useSetupCheck } from '@taicode/common-web/features/setup'
import { useIsMobile } from '@taicode/common-web/hooks/use-mobile'
import { AuthService, defineService, useServiceState } from '@taicode/common-web/core'
import '@taicode/common-web/styles.css'
```

当前能力按 `core`、`ui`、`components`、`features`、`services`、`hooks`、`utils`、`layout` 分类：`ui` 是无业务语义的 shadcn 原语，`components` 才有业务语义，`services` 只放可复用的有状态查询基类（`cached-fetch`；头像这类纯封装在 `utils`）。auth、权限与 toast 能力统一从 `core` 导入或通过 `useCore()` 获取。`DataTable.selection` 使用内置 `DataTableSelection`，标准初始化 / 配置页使用 `features/setup`。UI 组件优先遵循目标项目已有方案，不把 common-web 当成所有页面组件的倾倒目录。

管理后台入口与登录态一样收口在 `core` 的 auth service：`hasManagePermission` 是唯一判定（默认按权限快照里的独立 `Any` 操作推断，无需配置），`components` 里的 `HeaderUserMenu` / `ManageSidebarUserMenu` 内部组装固定入口（`/manage`，无入口级配置），业务不再自定义入口或用权限白名单拼菜单。登录弹窗和输入确认 Provider 同样由 common 根运行时自动挂载，业务只调用 `useSignin()` / `useInputConfirm()`。

## 抽象晋升门槛

代码只有同时满足以下条件，才应从业务模块晋升到 common：

1. 至少两个独立消费者需要相同的行为，而不是只有相似名称。
2. 输入、输出、错误和生命周期可以定义成稳定公共契约。
3. 抽象不需要依赖某个消费者的领域模型、路由、环境变量或数据库。
4. 维护者能识别全部消费者，并为测试、同步升级和版本发布承担责任。

不要为了减少文件数量、提前“统一风格”或复制一个大组件就新增公共 API。公共包应优先提供组合原语和明确边界，不偷偷注册全局状态、修改调用方配置或引入重量级运行时。

## 依赖与发布

- 依赖方向应从公共基础能力指向更底层工具，不能反向依赖业务应用；发现环依赖时拆分接口或移动责任。
- `package.json` 的 exports 是公开 API；未导出的 source 文件不能作为消费者稳定依赖。
- 改动公共类型、错误、序列化或默认行为时，搜索并同步升级所有内部消费者；同一次变更删除旧类型、旧导出和旧调用，不默认提供兼容别名或弃用窗口。
- 公共包测试必须覆盖默认行为、错误边界和跨运行时差异；示例 import 应从真实 exports 解析。
- 不能把消费者的 workaround 直接收进公共包，除非能说明它属于稳定、可复用的公共语义。

## 能力晋升与消费者迁移

1. 晋升前搜索所有消费者的本地实现，比较行为、类型、错误、生命周期和依赖；相似文件名不等于相同公共语义。
2. 先在 common 中定义最小稳定契约、exports、测试和文档，再迁移真实消费者验证。公共实现不得依赖业务路由、数据库模型、环境变量命名或应用全局单例。
3. 破坏性变更默认在同一工作项中升级公共包和全部内部消费者，并删除旧导出与临时实现。只有存在无法同步升级的外部消费者或独立发布边界时，才允许建立有负责人、截止日期和删除条件的短期适配层。
4. 每迁移一个消费者，运行公共包测试以及该消费者的 typecheck/test/build。确认 bundle、peer dependency、运行时副作用和不同框架版本没有变化。
5. 所有消费者完成迁移后删除重复本地实现和临时适配；不能长期保留两个名称相同但行为逐渐分叉的实现。
6. 更新 `package.json` exports、生成产物和类型声明，并从真实发布包解析一次示例 import。只在 source 中可引用而未导出的能力不算交付完成。
