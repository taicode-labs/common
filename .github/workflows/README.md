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

## 2. Release & Publish to NPM (`npm-publish.yml`)

**触发条件：**
推送符合以下格式的 Git 标签：

- `base-v*.*.*` - 发布 @taicode/common-base
- `web-v*.*.*` - 发布 @taicode/common-web
- `server-v*.*.*` - 发布 @taicode/common-server

**工作流程：**

1. 根据 tag 名称自动识别要发布的包
2. 安装依赖并构建包
3. 验证 tag 版本与 package.json 版本一致
4. 发布到 NPM（带 provenance）
5. 创建 GitHub Release

**使用示例：**

```bash
# 发布 @taicode/common-base v1.7.6
cd packages/base
# 更新 package.json 中的版本为 1.7.6
git add package.json
git commit -m "chore(base): 发布版本 1.7.6"
git tag base-v1.7.6
git push origin main --tags

# 发布 @taicode/common-web v1.2.0
cd packages/web
# 更新 package.json 中的版本为 1.2.0
git add package.json
git commit -m "chore(web): 发布版本 1.2.0"
git tag web-v1.2.0
git push origin main --tags

# 发布 @taicode/common-server v1.1.0
cd packages/server
# 更新 package.json 中的版本为 1.1.0
git add package.json
git commit -m "chore(server): 发布版本 1.1.0"
git tag server-v1.1.0
git push origin main --tags
```

## 配置要求

### NPM Token

需要在 GitHub 仓库设置中配置 `NPM_TOKEN` secret：

1. 访问 [npm.com](https://www.npmjs.com/)
2. 进入 Account Settings -> Access Tokens
3. 创建一个 **Automation** 类型的 token（推荐）或 **Publish** 类型
4. 复制 token
5. 在 GitHub 仓库中：
   - Settings -> Secrets and variables -> Actions
   - 点击 "New repository secret"
   - Name: `NPM_TOKEN`
   - Value: 粘贴你的 NPM token
   - 点击 "Add secret"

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

4. **自动执行**
   - GitHub Actions 自动触发
   - 构建并发布到 NPM
   - 创建 GitHub Release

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

1. 检查 NPM_TOKEN 是否正确配置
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
