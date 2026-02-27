# Tasks

This file is maintained by Projitive MCP. If editing manually, please keep the Markdown structure valid.

<!-- PROJITIVE:TASKS:START -->
## TASK-0001 | DONE | Bootstrap governance workspace
- owner: ai-copilot
- summary: 初始化 common 项目治理工作空间，完成项目健康检查并建立基本的任务治理流程
- updatedAt: 2026-02-27T11:46:25.594Z
- roadmapRefs: ROADMAP-0001
- links:
  - ./reports/2026-02-27-common-health-check.md
## TASK-0002 | IN_PROGRESS | 更新 common 项目依赖到最新版本（2026-02-27）
- owner: ai-copilot
- summary: 更新 common 项目的 base、web、server 和 playground 包的依赖到最新版本。根据健康检查报告，有 1+11+3=15 个包可更新。暂跳过 major 版本更新（如 vitest 4.x、@types/react 19.x、React 19、Vite 7 等）以避免兼容性问题，只更新 minor/patch 版本。
- updatedAt: 2026-02-27T13:44:26.567Z
- roadmapRefs: ROADMAP-0001
- links:
  - ./reports/2026-02-27-common-health-check.md
  - ../base/package.json
  - ../web/package.json
  - ../server/package.json
  - ../playground/package.json
<!-- PROJITIVE:TASKS:END -->
