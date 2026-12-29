# CardStack

通用的 E10 卡片堆叠原语，不包含步骤、表单或提交语义。

```tsx
<CardStack>
  <CardStack.Previous asChild>
    <button type="button" onClick={goPrevious}>已完成 3 步</button>
  </CardStack.Previous>
  <CardStack.Current key={step.key} data-direction={direction} data-motion="none">
    <CardStack.Body>{step.content}</CardStack.Body>
    <CardStack.Footer>{step.actions}</CardStack.Footer>
  </CardStack.Current>
  <CardStack.Next>后面还有 4 个步骤</CardStack.Next>
</CardStack>
```

- 只提供 `Previous` / `Current` / `Body` / `Footer` / `Next` 组合部件。
- 缺少 `Previous` 或 `Next` 时自动成为单卡，不保留空槽位。
- `Current` 的 `key` 变化触发轻量进入动画；可在根节点或 `Current` 上设置
  `data-direction="backward"` 反向。
- 在根节点或具体槽位设置 `data-motion="none"` 可关闭动画；系统减少动态效果偏好
  同样会关闭动画。
