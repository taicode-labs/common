# GitHub Actions 工作流说明

本仓库包含以下 GitHub Actions 工作流：

## 1. Lint & Test (`dev-check.yml`)

**触发条件：**

- Push 到 `main` 或 `develop` 分支
- 针对 `main` 或 `develop` 分支的 Pull Request

**工作流程：**

1. **Lint Check** - TypeScript 类型检查
   - 对 `packages/base`、`packages/web`、`packages/server` 执行 `tsc --noEmit`
   
2. **Unit Tests** - 单元测试
   - 使用 matrix 策略分别检查 base、web、server
   
3. **Build Check** - 构建检查
   - 在 lint 和 test 通过后执行
   - 并行构建 base、web、server、skills，确保构建成功

所有任务均使用 pnpm 和 `pnpm-lock.yaml` 安装依赖。

> `@taicode/skills` 使用标准的 `skills/<name>/SKILL.md` 目录结构，
> 构建阶段由社区 `skills` CLI 检查可发现的 Skills，并随其他公开包一起发布到 NPM。

## 2. Release & Publish to NPM (`npm-publish.yml`)

**触发条件：**
发布 GitHub Release 时自动触发。Push 到 `main` 不会直接发布 NPM 包。

**Release Tag 格式：** `vX.Y.Z` 或带预发布后缀的 `vX.Y.Z-<prerelease>`，例如 `v4.0.0-beta.N`

版本号必须按[版本与接口兼容规范](../../product/specs/versioning-and-compatibility.md)判定：破坏任一公开包的兼容面升 `MAJOR`，兼容新增升 `MINOR`，不改变公共契约的修复升 `PATCH`。四个公开包始终一起发布同一版本；预发布只表达成熟度，不豁免目标 `MAJOR` 的兼容边界。

**工作流程：**

1. 安装依赖
2. 验证 tag 版本与 base、web、server、skills 四个包的 `package.json` 版本一致
3. 按 base、web、server、skills 的顺序发布四个包到 NPM

> `@taicode/skills` 是标准 npm 技能包，不包含自研安装器；消费项目使用
> `skills sync` 自动发现和链接 `skills/<name>/SKILL.md`。

**使用方式：**

使用 `./scripts/release.sh` 脚本自动创建 Release 并触发发布：

```bash
# 一次发布四个包的同一个版本（预发布用 beta 后缀）
./scripts/release.sh 4.0.0-beta.N
```

或者手动在 GitHub 上创建 Release：

1. 访问仓库的 Releases 页面
2. 点击 "Create a new release"
3. 选择或创建标签，格式如 `v3.2.0`
4. 填写 Release 标题和描述
5. 点击 "Publish release"
6. GitHub Actions 自动触发发布流程

## 配置要求

### NPM Trusted Publishing

发布使用 GitHub Actions OIDC，不需要配置 `NPM_TOKEN`。需要分别在 NPM 包设置中添加 Trusted Publisher：

1. 访问 [npm.com](https://www.npmjs.com/) 对应包的 Settings -> Trusted Publisher
2. Provider 选择 GitHub Actions
3. Organization or user 填写 `taicode-labs`
4. Repository 填写 `common`
5. Workflow filename 填写 `npm-publish.yml`
6. 对 `@taicode/common-base`、`@taicode/common-web`、`@taicode/common-server`、`@taicode/skills` 分别配置

### 权限设置

确保 GitHub Actions 有以下权限（在仓库 Settings -> Actions -> General 中配置）：

- **Workflow permissions**: Read and write permissions
- **Allow GitHub Actions to create and approve pull requests**: 启用

## 发布流程

### 自动发布流程

1. **统一更新四个公开包的版本号**（下例以 `4.0.0-beta.N` 为例）

   ```bash
   pnpm version 4.0.0-beta.N --no-git-tag-version --filter @taicode/common-base
   pnpm version 4.0.0-beta.N --no-git-tag-version --filter @taicode/common-web
   pnpm version 4.0.0-beta.N --no-git-tag-version --filter @taicode/common-server
   pnpm version 4.0.0-beta.N --no-git-tag-version --filter @taicode/skills
   ```

2. **提交更改**

   ```bash
   git add packages/*/package.json
   git commit -m "chore(release): 4.0.0-beta.N"
   git push origin main
   ```

3. **创建 GitHub Release**

   ```bash
   ./scripts/release.sh 4.0.0-beta.N
   ```

GitHub Actions 在 Release 发布后通过 OIDC 发布四个包。带预发布后缀的版本会发到
对应的 dist-tag（例如 `4.0.0-beta.N` → `beta`），不会改动 `latest`。

## 注意事项

1. **版本一致性**：tag 版本必须与四个公开包的 `package.json` 版本完全一致，否则发布会失败。日常开发态各包版本可能不同，Release 前必须对齐
2. **统一发布**：四个公开包在同一个 Release 中使用同一版本号一起发布
3. **私有仓库**：NPM 不支持为私有 GitHub 仓库发布 provenance，因此 workflow 不传 `--provenance`
4. **测试覆盖**：确保在发布前所有测试都通过

## 问题排查

### 发布失败

1. 检查对应 NPM 包的 Trusted Publisher 是否绑定 `taicode-labs/common` 和 `npm-publish.yml`
2. 验证 tag 版本与 package.json 版本是否一致
3. 确认包名在 NPM 上是否可用或你有发布权限
4. 查看 Actions 日志获取详细错误信息

### 测试失败

1. 在本地运行测试：`pnpm test:packages`
2. 确保所有依赖已正确安装
3. 检查 TypeScript 配置是否正确

### 构建失败

1. 在本地运行构建：`pnpm --recursive --filter './packages/*' build`
2. 检查 TypeScript 编译错误
3. 确认所有必需的类型定义已安装
