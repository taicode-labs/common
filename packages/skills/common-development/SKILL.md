---
name: common-development
description: 'Common library and cross-project architecture standards. Use when adding or consuming shared packages or deciding shared abstractions; inspect the target package source, exports, and consumers before making coordinated changes.'
argument-hint: 'Describe the shared capability or cross-project decision to make.'
---

# Common Development

## 适用范围

本 Skill 面向 `taicode-labs` 组织内的公共包和跨项目架构。仅当当前仓库属于该组织，或用户明确要求采用 `taicode-labs` common 规范时加载；不要把组织内部的包边界、消费者同步升级或发布约定自动应用到其他项目。

为公共库和多项目共享决策提供规范。本文档定义复用和架构原则；公共库的 exports、source、消费者和 package scripts 用于确认变更范围，包名和目录结构只是目标仓库的实现细节。

## 使用方式

1. 先读取对应 package 的 `package.json`、exports 和 source 入口。
2. 复用能力时加载 [`common-library.md`](./references/common-library.md)。
3. 需要设计或评估 server/web 边界和公共包边界时加载 [`architecture.md`](./references/architecture.md)。
4. 保持公共 API 稳定，避免把某个业务项目的领域规则带入 common。

## 决策流

1. 先确认需求是复用已有能力、修复公共缺陷，还是确实需要新增抽象。
2. 从 exports 和消费者用法确认公开边界，不直接依赖未导出的 source 文件。
3. 用抽象晋升门槛评估通用性、依赖方向、生命周期和消费者升级成本。
4. 先写公共包测试并列出需要同步升级的消费者，再实现代码与生成输出。
5. 在公共包自身和至少一个真实消费者边界执行验证，确认没有引入循环依赖或隐式全局行为。
