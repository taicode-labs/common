# 应用依赖治理

> 一句话规则：**依赖跟着 import 走**。应用的 `package.json` 只记录「这个应用自己编译、运行所必须拥有的东西」，共享包内部的实现依赖由共享包自己承担。

## 1. 判定规则

一个包只有命中下表任意一类，才写进应用自己的 `package.json`：

| 类型 | 判据 | 例子 |
| --- | --- | --- |
| 源码直接使用 | 应用 `source/` 里有 `import ... from 'x'`，包括只为类型增强的副作用 import | `react-hook-form`、`zod`、`lucide-react`、`echarts-for-react`、`@fastify/cookie` |
| 宿主必须唯一 | common 以 peer 声明、运行期必须与应用共用同一实例的包 | `react`、`react-dom`、`@types/react`、`fastify` |
| 构建 / CLI 直接使用 | `vite.config.*`、`eslint.config.*`、`vitest.config.*` 直接 import，或脚本直接执行的命令行工具 | `vite`、`typescript`、`eslint`、`vitest`、`tailwindcss`、`@hey-api/openapi-ts` |

不在表内的包**不装**。`@taicode/common-web` 和 `@taicode/common-server` 的内部实现依赖（Radix、`class-variance-authority`、`clsx`、`tailwind-merge`、`sonner`、`cmdk`、`vaul`、`react-day-picker`、`embla-carousel-react`、`input-otp`、`react-resizable-panels`、`@tanstack/react-table`、`@base-ui/react`、`next-themes`、`shadcn`、`web-vitals` 等）全部属于共享包，不属于应用。

## 2. 归属表

| 依赖 | 谁声明 | 应用处理方式 |
| --- | --- | --- |
| `@taicode/common-base`、`@taicode/common-core`、`@taicode/common-web`、`@taicode/common-server` | 应用 | 安装 |
| `react`、`react-dom`、`@types/react` | 应用（peer） | 安装 |
| `fastify` | 应用（`common-server` 的 peer） | 服务端安装 |
| `@fastify/cookie` | 应用 | 只有路由源码需要 `FastifyRequest.cookies` 类型增强时才声明；运行时插件由框架注册 |
| Radix、`clsx`、`class-variance-authority`、`tailwind-merge`、`sonner`、`cmdk` 等 | `@taicode/common-web` | 不装；应用直接 import 某个包时才单独声明 |
| `recharts`、`@heroicons/react` | `@taicode/common-web` 的 dependency | 应用自己画图 / 用图标时才声明 |
| `jsoneditor` / `@types/jsoneditor` | 已无使用方 | 不装 |

应用自己直接 import 的第三方包仍然要声明。例如账户控制台直接使用 `recharts` 画图、费用控制台直接使用 `echarts-for-react`，这两个应用就必须各自声明对应依赖；没有直接 import 的应用不声明。

## 3. 四个常见误区

1. **hoisted 能解析不等于应该声明。** `nodeLinker: hoisted`、`shamefullyHoist` 会让共享包的传递依赖出现在应用 `node_modules` 里，编译可能碰巧通过，但 lockfile 被污染、版本会随 common 漂移。
2. **不要为了消除 peer 警告重复安装。** `common-web` 自己使用的库已经写进它的 `dependencies`，应用没有直接 import 就不需要再装一份。
3. **不要给共享包的内部工具补 `@types`。** 例如账户控制台曾安装 `@types/jsoneditor`，common-web 改用 CodeMirror 后它变成孤立类型包；`tsc` 的隐式类型收集会把它当成入口，残留目录直接导致 `TS2688`。
4. **样式只 import common 的入口。** 应用写 `@import "@taicode/common-web/styles.css"` 即可；它内部会 `@import "shadcn/tailwind.css"`，`shadcn` 由 common-web 的 `dependencies` 解析。应用不要自己再 import shadcn 的 CSS，也不要因此安装 `shadcn`。

## 4. 迁移操作

1. 先按 import 清点：确认应用源码、构建配置、测试配置里都没有目标包。
2. 从 `dependencies` 删除共享包内部实现依赖；纯构建工具放进 `devDependencies`。
3. 删除 `node_modules` 后重新安装，避免旧类型目录继续参与编译。
4. 依次验证 `typecheck` / `lint` / `test` / `build`，并抽查登录、列表、表单和图表页面。

## 5. 验收标准

- 干净环境安装后，应用 `package.json` 不含共享包内部实现依赖；
- `pnpm why <已删除的包>` 找不到应用侧引入记录；
- `tsc`、Vite 构建、lint、单测全部通过；
- 新增共享组件不需要业务应用补装依赖。
