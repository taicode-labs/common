# Playground 测试指南

本 playground 用于测试 `@taicode/common-web` 包中的组件,特别是迁移到 Radix UI 的 SigninDialog 组件。

## 启动 Playground

```bash
# 在 playground 目录下运行
cd playground
npm run dev
```

服务器将在 http://localhost:3000 启动。

## 测试 SigninDialog

1. **访问演示页面**
   - 打开浏览器访问 http://localhost:3000
   - 默认显示 Signin 登录页面

2. **测试功能**
   - 点击"点击登录"按钮触发登录流程
   - 观察对话框的各种状态:
     - Opening: 正在打开登录窗口
     - Waiting: 等待用户登录
     - Success: 登录成功
     - Error: 登录失败
     - Cancelled: 用户取消
     - Expired: 票据过期

3. **调整测试参数**
   - 使用右侧的"模拟设置"面板调整:
     - 申请票据延迟 (0-3000ms)
     - 检查状态延迟 (0-2000ms)
     - 自动成功延迟 (0-10000ms, 0 表示禁用)
     - 模拟申请票据失败
     - 模拟用户取消登录

4. **查看控制台**
   - 打开浏览器控制台 (F12)
   - 查看回调信息:
     - `✅ 登录成功！Token: ...`
     - `❌ 用户取消登录`

## CSS 变量自定义

组件使用 shadcn 标准的 CSS 变量,可以在 [pages/index.css](pages/index.css) 中修改主题:

```css
:root {
  --primary: 160 84% 39%;           /* 主题色 */
  --primary-foreground: 0 0% 100%;  /* 主题色文字 */
  --radius: 0.5rem;                 /* 圆角大小 */
  /* ... 更多变量 */
}
```

修改后页面会自动热重载。

## 测试场景

### 场景 1: 正常登录流程
1. 点击"点击登录"
2. 等待 5 秒(默认自动成功延迟)
3. 看到"登录成功"状态
4. 对话框自动关闭

### 场景 2: 取消登录
1. 勾选"模拟用户取消登录"
2. 点击"点击登录"
3. 等待 2 秒
4. 看到"登录已取消"状态

### 场景 3: 申请票据失败
1. 勾选"模拟申请票据失败"
2. 点击"点击登录"
3. 立即看到"登录失败"状态
4. 可以点击"重新登录"重试

### 场景 4: 长延迟测试
1. 将"自动成功延迟"设为 10000ms
2. 点击"点击登录"
3. 观察"等待登录"状态持续 10 秒
4. 最后看到"登录成功"

## 当前状态显示

页面右下方的蓝色面板显示当前模拟状态:
- 票据ID
- 登录状态 (Pending/Finished/Expired/Cancelled)
- Token (登录成功后生成)

## 其他页面

- **首页**: 欢迎页面
- **Toaster 提示**: 消息提示组件演示
- **LoadingButton 按钮**: 加载按钮组件演示

使用左侧导航栏切换页面。

## 故障排查

### 端口被占用
```bash
# 使用不同端口
PORT=3001 npm run dev
```

### 样式不生效
1. 检查 [pages/index.css](pages/index.css) 中的 CSS 变量是否正确定义
2. 清除浏览器缓存并刷新

### 组件报错
1. 确保已安装所有依赖: `npm install`
2. 确保 web 包已构建: `cd ../packages/web && npm run build`
3. 查看终端和浏览器控制台的错误信息
