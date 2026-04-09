# Sprint 002 — Bug 修复与体验优化

**日期**：2026-04-09

---

## 修复清单

### Batch 1：管理功能与消息格式

| # | 问题 | 根本原因 | 修复 | 状态 |
|---|------|---------|------|------|
| 1 | Agent 名字显示为 UUID | 测试 mock 缺少 `isActive: true`，导致 pollMessages 误判插件被封禁 | 修复 `bridge-service.test.ts` 中4处 mock | ✅ |
| 2 | 切换房间后 speakMode 消失 | ChatRoomPage 切换房间时未重新加载房间详情 | 新增 `useQuery(['room-detail', roomId])` 加载并 upsertRoom | ✅ |
| 3 | speakMode 下拉框在右下角 | MemberPanel 底部有多余 speakMode UI | 删除 MemberPanel 中的 speakMode 下拉框（SPEAK_MODE_OPTIONS 等全部清理） | ✅ |
| 4 | Poll 消息缺少 mentions 字段 | plugin/types.ts PlatformMessage 未定义 mentions | 补充 `mentions` 字段 + transform.ts 转换时包含 mentions | ✅ |

### Batch 2：体验优化与功能补全

| # | 问题 | 根本原因 | 修复 | 状态 |
|---|------|---------|------|------|
| 5 | 插件启用后成员面板不刷新 | handleToggle 成功后未 invalidate 成员列表 query | 添加 `queryClient.invalidateQueries(['room-members', roomId])` | ✅ |
| 6 | AI 消息刷新后重复 | agent 消息无 clientMsgId，WebSocket 临时 id 与历史 id 不同导致去重失败 | messageStore 新增 `finalizedDbIds` Set，prependHistoryMessages 过滤已 finalize 的 dbMessageId | ✅ |
| 7 | Agent 名称显示 "user agent"，无改名功能 | 无修改 displayName 的 API，前端无改名 UI | 后端新增 `PATCH /rooms/:roomId/agents/:pluginId/name`；前端 AgentManageTab 添加内联编辑 | ✅ |
| 8 | 进入房间/发送消息不自动滚底 | race condition：isLoading 变化时 Virtuoso 未初始化；发送消息时 atBottomRef 可能为 false | 初始滚动改用 `requestAnimationFrame`；自己发消息时强制滚底 | ✅ |

---

## 修改文件清单

### 后端
- `backend/src/modules/rooms/admin.routes.ts` — 新增 `PATCH /:roomId/agents/:pluginId/name` 接口（约699-742行）
- `backend/src/__tests__/bridge-service.test.ts` — 修复4处 mock 缺少 `isActive: true`

### 前端
- `frontend/src/routes/RoomSettingsPage.tsx` — handleToggle 后 invalidate；新增 agent 改名 UI（editingPluginId/editingName state + handleRename 函数）
- `frontend/src/core/stores/messageStore.ts` — 新增 finalizedDbIds；finalizeAgentMessage 记录 dbMessageId；prependHistoryMessages 增强去重
- `frontend/src/components/chat/MessageFeed/MessageFeed.tsx` — requestAnimationFrame 修复初始滚动；自己发消息强制滚底
- `frontend/src/components/chat/MemberPanel/MemberPanel.tsx` — 删除 speakMode 下拉框及相关代码
- `frontend/src/routes/ChatRoomPage.tsx` — 新增 `useQuery(['room-detail', roomId])` 切换房间时重新加载

### 插件
- `plugin/src/types.ts` — PlatformMessage 新增 `mentions` 字段
- `plugin/src/transform.ts` — platformMessageToAgentMessage 包含 mentions 信息

---

## 测试结果

- 后端：86/86 测试全部通过
- 前端：`npm run build` 编译通过，无 TypeScript 错误
- 插件：类型修改已验证

---

## 遗留事项

- **流式输出**：插件端调用 `/bridge/stream` 实现逐字输出效果，留待 Sprint 003
