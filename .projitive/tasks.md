# Tasks

This file is generated from .projitive sqlite tables by Projitive MCP. Manual edits will be overwritten.

## TASK-0001 | DONE | Bootstrap governance workspace
- owner: openclaw
- summary: Create initial governance artifacts and confirm task execution loop.
- updatedAt: 2026-03-13T16:46:11.991Z
- roadmapRefs: ROADMAP-0001
- links:
  - https://github.com/taicode/common
## TASK-0002 | IN_PROGRESS | 更新 common 项目依赖到最新版本（2026-02-27）
- owner: ai-copilot
- summary: 更新 common 项目的 base、web、server 和 playground 包的依赖到最新版本。根据健康检查报告，有 1+11+3=15 个包可更新。暂跳过 major 版本更新（如 vitest 4.x、@types/react 19.x、React 19、Vite 7 等）以避免兼容性问题，只更新 minor/patch 版本。
- updatedAt: 2026-02-27T13:44:26.567Z
- roadmapRefs: ROADMAP-0001
- links:
  - reports/2026-02-27-common-health-check.md
  - ../base/package.json
  - ../web/package.json
  - ../server/package.json
  - ../playground/package.json
