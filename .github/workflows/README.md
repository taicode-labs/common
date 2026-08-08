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
   - 并行运行三个包的测试
   - 使用 matrix 策略分别测试 base、web、server
   
3. **Build Check** - 构建检查
   - 在 lint 和 test 通过后执行
   - 并行构建三个包，确保构建成功

所有任务均使用 pnpm 和 `pnpm-lock.yaml` 安装依赖。

## 2. Release & Publish to NPM (`npm-publish.yml`)

**触发条件：**
发布 GitHub Release 时自动触发。Push 到 `main` 不会直接发布 NPM 包。

**支持的 Release Tag 格式：**

- `base-v*.*.*` - 发布 @taicode/common-base
- `web-v*.*.*` - 发布 @taicode/common-web
- `server-v*.*.*` - 发布 @taicode/common-server

**工作流程：**

1. 根据 Release tag 名称自动识别要发布的包
2. 安装依赖并构建包
3. 验证 tag 版本与 package.json 版本一致
4. 发布到 NPM（带 provenance）

**使用方式：**

使用 `./scripts/release.sh` 脚本自动创建 Release 并触发发布：

```bash
# 发布 @taicode/common-base v1.7.6
./scripts/release.sh base 1.7.6

# 发布 @taicode/common-web v1.2.0
./scripts/release.sh web 1.2.0

# 发布 @taicode/common-server v1.1.0
./scripts/release.sh server 1.1.0
```

或者手动在 GitHub 上创建 Release：

1. 访问仓库的 Releases 页面
2. 点击 "Create a new release"
3. 选择或创建标签，格式如 `base-v1.7.6`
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
6. 对 `@taicode/common-base`、`@taicode/common-web`、`@taicode/common-server` 分别配置

### 权限设置

确保 GitHub Actions 有以下权限（在仓库 Settings -> Actions -> General 中配置）：

- **Workflow permissions**: Read and write permissions
- **Allow GitHub Actions to create and approve pull requests**: 启用

## 发布流程

### 自动发布流程

1. **更新版本号**

   ```bash
   cd packages/base  # 或 web、server
   # 手动编辑 package.json 更新 version 字段
   ```

2. **提交更改**

   ```bash
   git add package.json
   git commit -m "chore(base): 发布版本 x.x.x"
   ```

3. **创建并推送标签**

   ```bash
   git tag base-vx.x.x  # 标签版本必须与 package.json 一致
   git push origin main --tags
   ```

4. **创建 GitHub Release**
   - 使用该标签发布 GitHub Release
   - GitHub Actions 在 Release 发布后构建并发布到 NPM

### 手动发布（不推荐）

如果需要手动发布：

```bash
cd packages/base  # 或 web、server
npm run build
npm publish --access public
```

## 注意事项

1. **版本一致性**：tag 版本必须与 package.json 中的版本完全一致，否则发布会失败
2. **包独立性**：每个包独立发布，互不影响
3. **NPM Provenance**：发布时会自动添加 provenance 信息，提高包的可信度
4. **测试覆盖**：确保在发布前所有测试都通过

## 问题排查

### 发布失败

1. 检查对应 NPM 包的 Trusted Publisher 是否绑定 `taicode-labs/common` 和 `npm-publish.yml`
2. 验证 tag 版本与 package.json 版本是否一致
3. 确认包名在 NPM 上是否可用或你有发布权限
4. 查看 Actions 日志获取详细错误信息

### 测试失败

1. 在本地运行测试：`cd packages/xxx && npm test`
2. 确保所有依赖已正确安装
3. 检查 TypeScript 配置是否正确

### 构建失败

1. 在本地运行构建：`cd packages/xxx && npm run build`
2. 检查 TypeScript 编译错误
3. 确认所有必需的类型定义已安装
