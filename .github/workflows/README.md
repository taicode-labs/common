# GitHub Actions 工作流

## Lint & Test (`dev-check.yml`)

触发条件：推送到 `main` / `develop`，以及面向这两个分支的 Pull Request。

- **Lint**：运行 `pnpm turbo run lint`，覆盖 `packages/*`、`demo/*` 与 `skills` 中存在 lint 脚本的包；随后补跑 `common-web` 的 TypeScript 检查。
- **Test**：使用 Redis 7 service，分别运行 `common-base`、`common-core`、`common-web`、`common-server`、`common-command`、`demo-command`、`demo-server` 的 `test:ci`。
- **Build**：分别执行 `common-base`、`common-core`、`common-web`、`common-server`、`common-command`、`@taicode/skills`、`demo-core`、`demo-console` 的 `build`。

## Release & Publish (`npm-publish.yml`)

发布 GitHub Release 时触发。版本规则见[版本与接口兼容规范](../../product/specs/versioning-and-compatibility.md)。

公开包共六个，必须使用相同版本号：

- `@taicode/common-base`
- `@taicode/common-core`
- `@taicode/common-web`
- `@taicode/common-server`
- `@taicode/common-command`
- `@taicode/skills`

工作流会校验 tag 版本与六个包的 `package.json` 一致，构建后按 `base → core → web → server → command → skills` 顺序发布到 npm。预发布版本发布到对应 dist-tag（例如 `4.0.0-beta.1` 发布到 `beta`），不会更新 `latest`。

使用方式：

```bash
# 先对齐 packages/*/package.json 与 skills/package.json 的版本
pnpm release 4.0.0-beta.N
```

`scripts/release.sh` 要求当前分支为干净的 `main`，且 HEAD 与 `origin/main` 一致。它只创建 GitHub Release，真正的 npm 发布由 `npm-publish.yml` 通过 GitHub Actions OIDC Trusted Publishing 完成，不需要 `NPM_TOKEN`。

## 本地复现

```bash
pnpm install --frozen-lockfile
pnpm run lint
pnpm run test
pnpm run build
```
