# Frontend Changes

<!-- 此文件由 frontend agent 填充 -->

## 2026-04-09 — 房间模式管理 UI

### 背景
Sprint blockbot：后端新增 `speakMode` 字段控制房间发言权限，前端需要提供管理员切换入口。

### 变更文件

#### `frontend/src/components/chat/MemberPanel/MemberPanel.tsx`

- **第 2 行**：新增 `useRoomStore` import
- **第 233-249 行**：新增 `SPEAK_MODE_OPTIONS` 常量（mixed / human_only / agent_only）
- **第 258-271 行**：在 `MemberPanel` 组件内新增 `activeRoom`、`updateRoomInfo`、`speakModeLoading` 状态及 `handleSpeakModeChange` 方法
- **第 378-391 行**：在成员列表底部新增管理员专属房间模式 `<select>` 控件，仅 `isAdmin && roomId` 时渲染

#### `frontend/src/core/stores/roomStore.ts`

无需修改。`Room` 接口已有 `speakMode` 字段，`updateRoomInfo` 已支持 `speakMode` 参数。

### 行为说明

- 仅房间管理员（`isAdmin === true`）可见房间模式选择器
- 切换后立即调用 `PATCH /api/rooms/:roomId`，并通过 toast 反馈结果
- 选择器默认值读取当前房间的 `speakMode`，缺省为 `mixed`
