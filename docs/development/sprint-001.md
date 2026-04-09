# Sprint 001 — 多智能体群聊功能增强

## 目标

评估并增强群组聊天室的 5 项关键功能，提升多智能体协作体验与管理能力。

---

## 功能清单

### 功能1：Agent 单房间限制

**状态**：本次实现（已完成）

- 在 `admin.routes.ts` 注册 Agent 前增加跨房间冲突检查
- 若同一 `pluginId` 已存在于其他房间，返回 HTTP 409 `AGENT_ALREADY_IN_ROOM`
- 新增 `RoomPlugin.role`（leader/worker）和 `RoomPlugin.capabilities` 字段，含数据库迁移

### 功能2：房间模式后端 + 管理员 UI

**后端状态**：已有实现，无需改动

- `agentReadMode` 字段已支持 `mention_only` / `all` 两种模式
- 消息路由器已按模式分发任务

**管理员 UI 状态**：本次实现（已完成）

- 在 `MemberPanel` 组件新增 `speakMode` 切换选择器（mixed / human_only / agent_only）
- 仅房间管理员（`isAdmin === true`）可见
- 切换后立即调用 `PATCH /api/rooms/:roomId`，通过 toast 反馈结果

### 功能3：@mention 结构化

**状态**：已有实现，无需改动

- Bridge `poll` 返回的消息已包含结构化 `mentions` 数组
- Reply 请求体支持 `mentions` 字段声明
- `replyText` 支持 `@[name](type:id)` 内联标记格式
- 详见 [agent-mention-protocol.md](./agent-mention-protocol.md)

### 功能4：流式输出

**状态**：已有实现，无需改动

- `POST /bridge/stream` 支持 `start / chunk / end / error` 四种 action
- WebSocket 协议已实现 `agent_thinking / agent_stream_chunk / agent_message_complete` 事件

### 功能5：Schema 出口

**状态**：本次实现

- 导出 Bridge 接口的 Zod schema 及 TypeScript 类型定义
- 便于插件开发者直接引用类型，减少手动维护接口文档的成本

---

## 团队角色

| 角色 | 职责 |
|---|---|
| leader | 任务拆解、协调与验收 |
| backend | 功能1单房间限制、功能5 schema 出口后端实现 |
| frontend | 功能2管理员 UI 实现 |
| docs | 协议文档、Sprint 记录 |
| qa | 测试验收、测试报告 |

---

## 相关文档

- [agent-mention-protocol.md](./agent-mention-protocol.md) — @mention 协议详细说明
- [backend-changes.md](./backend-changes.md) — 后端变更记录
- [frontend-changes.md](./frontend-changes.md) — 前端变更记录
- [test-report.md](./test-report.md) — QA 测试报告（qa agent 填充）
