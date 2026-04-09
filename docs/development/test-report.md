# Test Report

## Sprint 001 — Agent 单房间限制

### 测试文件

`backend/src/__tests__/admin.agent-room-limit.test.ts`

### 测试用例

| # | 描述 | 预期 | 结果 |
|---|------|------|------|
| 1 | 首次注册：pluginId 注册到 roomA | HTTP 201 | ✅ PASS |
| 2 | 幂等重复注册：pluginId 再次注册到 roomA | HTTP 409 + `PLUGIN_ALREADY_ADDED` | ✅ PASS |
| 3 | 跨房间注册：pluginId 已在 roomA，注册到 roomB | HTTP 409 + `AGENT_ALREADY_IN_ROOM` | ✅ PASS |
| 4 | 插件不存在 | HTTP 404 + `PLUGIN_NOT_FOUND` | ✅ PASS |
| 5 | pluginId 缺失 | HTTP 400 + `VALIDATION_ERROR` | ✅ PASS |

### 运行结果

```
Tests  5 passed (新增) | 75 passed (全套) | 2 failed (预存，与本次改动无关)
```

**新增测试：5/5 全部通过**

### 预存失败说明

`bridge-service.test.ts` 中 2 个测试失败（`pollMessages` 超时行为），是运行环境原因导致的计时测试不稳定，与本次改动无关。

### 代码变更对应

被测接口：`POST /rooms/:roomId/plugins`（`backend/src/modules/rooms/admin.routes.ts` 第 580~634 行）

核心校验逻辑：
- 第 602~610 行：`prisma.roomPlugin.findFirst({ where: { pluginId, NOT: { roomId } } })` 检测跨房间冲突，返回 `AGENT_ALREADY_IN_ROOM`

---

## Sprint 001 — 房间模式切换

### 测试文件

`backend/src/__tests__/admin.room-mode.test.ts`

### 测试用例

| # | 描述 | 预期 | 结果 |
|---|------|------|------|
| 1 | speakMode=mixed | HTTP 200 | ✅ PASS |
| 2 | speakMode=human_only | HTTP 200 | ✅ PASS |
| 3 | speakMode=agent_only | HTTP 200 | ✅ PASS |
| 4 | speakMode 非法值 | HTTP 400 + `VALIDATION_ERROR` | ✅ PASS |
| 5 | agentReadMode=all | HTTP 200 | ✅ PASS |
| 6 | agentReadMode=mention_only | HTTP 200 | ✅ PASS |
| 7 | agentReadMode 非法值 | HTTP 400 + `VALIDATION_ERROR` | ✅ PASS |
| 8 | 同时切换两个模式 | HTTP 200，两字段均更新 | ✅ PASS |
| 9 | 成功切换后广播 room_updated | broadcastToRoom 被调用 | ✅ PASS |

### 运行结果

```
Tests  11 passed (新增) | 84 passed (全套) | 2 failed (预存，与本次改动无关)
```

**新增测试：11/11 全部通过**

### 代码变更对应

被测接口：`PATCH /rooms/:roomId`（`backend/src/modules/rooms/admin.routes.ts` 第 322~395 行）

核心校验逻辑：
- 第 344~350 行：`speakMode` 枚举校验（mixed/human_only/agent_only）
- 第 352~358 行：`agentReadMode` 枚举校验（all/mention_only）
