# 管理功能开发日志

**开发周期**: 2026-04-02 ~ 2026-04-04  
**完成 Sprint**: 1、2、3、4、5（Sprint 6 举报系统待排期）

---

## Sprint 1 — 数据库迁移 + 权限中间件

### Schema 变更（`backend/prisma/schema.prisma`）

| 模型 | 新增字段 |
|------|---------|
| `User` | `systemRole`(默认"user")、`isBanned`、`bannedAt`、`bannedBy` |
| `Room` | `visibility`(默认"public")、`closedAt`、`agentRateLimit`(默认10) |
| `RoomMember` | `mutedUntil`、`mutedBy` |
| `Message` | `deletedAt`、`deletedBy`、`isPinned` |
| 新增 `RoomPlugin` | 房间与插件的授权关联表 |
| 新增 `AdminAuditLog` | 管理操作审计日志表 |

迁移名称：`add_admin_features`

### 新增文件
- `backend/src/middleware/room-admin.ts` — `requireRoomAdmin` 中间件
- `backend/src/middleware/super-admin.ts` — `requireSuperAdmin` 中间件（Sprint 5 添加）

---

## Sprint 2 — P0 核心管理 API

### 新增文件
- `backend/src/modules/rooms/admin.routes.ts` — 所有管理 API（注册到 `/rooms` 前缀）

### 实现的 API

| 方法 | 路径 | 功能 |
|------|------|------|
| DELETE | `/rooms/:roomId/members/:userId` | 踢出成员 |
| POST | `/rooms/:roomId/members/:userId/mute` | 禁言（含时长校验） |
| DELETE | `/rooms/:roomId/members/:userId/mute` | 解禁 |
| PATCH | `/rooms/:roomId/members/:userId/role` | 角色变更（含 LAST_ADMIN 防护） |
| PATCH | `/rooms/:roomId` | 编辑房间（广播 `room_updated`） |
| DELETE | `/rooms/:roomId` | 关闭房间（软删除，取消 pending 任务，广播 `room_closed`） |
| DELETE | `/rooms/:roomId/messages/:messageId` | 软删除消息（广播 `message_deleted`） |
| GET | `/rooms/:roomId/my-role` | 获取当前用户在房间的角色 |

### WS 禁言拦截
- 文件：`backend/src/websocket/ws.handler.ts`
- `send_message` 处理前检查 `mutedUntil`，禁言期内返回 `{ type: 'error', code: 'MUTED', mutedUntil }`

### 防越权规则
- `CANNOT_KICK_SELF` — 不能踢出自己
- `CANNOT_MUTE_SELF` — 不能禁言自己
- `CANNOT_MUTE_ADMIN` — 不能禁言另一个 admin
- `LAST_ADMIN` — 不能降级唯一的 admin

---

## Sprint 3 — P0 前端管理 UI

### 新增/修改文件

| 文件 | 内容 |
|------|------|
| `frontend/src/hooks/useRoomPermission.ts` | 权限感知 hook（isAdmin/canKick/canMute 等） |
| `frontend/src/core/stores/roomStore.ts` | 新增 myRole/ownerId/announcement + updateRoomInfo/closeRoom |
| `frontend/src/core/stores/memberStore.ts` | 新增 removeMember/updateMemberRole/muteMember/unmuteMember（乐观更新） |
| `frontend/src/routes/RoomSettingsPage.tsx` | 重构为 4 Tab（基本信息/成员管理/AI代理/危险操作） |
| `frontend/src/components/common/ConfirmModal.tsx` | 通用确认弹窗 |
| `frontend/src/routes/ChatRoomPage.tsx` | 顶部栏添加设置入口（仅 admin 可见） |
| `frontend/src/components/chat/MessageFeed/HumanMessage.tsx` | hover 显示删除按钮（仅 admin 可见） |

---

## Sprint 4 — P1 功能完善

### 后端新增 API（admin.routes.ts 扩展）

| 方法 | 路径 | 功能 |
|------|------|------|
| POST | `/rooms/:roomId/announcements` | 置顶公告（广播 `room_announcement_updated`） |
| DELETE | `/rooms/:roomId/announcements` | 取消置顶 |
| GET | `/rooms/:roomId/plugins` | 房间插件列表 |
| POST | `/rooms/:roomId/plugins` | 授权插件 |
| DELETE | `/rooms/:roomId/plugins/:pluginId` | 撤销授权 |
| PATCH | `/rooms/:roomId/plugins/:pluginId` | 启用/禁用插件 |
| GET | `/rooms/:roomId/audit-logs` | 房间审计日志（分页+过滤） |

### 前端新增功能

| 文件 | 内容 |
|------|------|
| `frontend/src/components/chat/MemberPanel/MemberPanel.tsx` | hover 三点菜单（禁言/角色/踢出） |
| `frontend/src/core/types/wsProtocol.ts` | 新增 room_updated/room_closed/room_announcement_updated 事件 |
| `frontend/src/core/ws/wsEventHandler.ts` | 处理上述 3 个 WS 事件 |
| `frontend/src/routes/RoomListPage.tsx` | owner 可见设置快捷入口 |
| ChatRoomPage 公告横幅 | 显示置顶消息，实时 WS 更新 |

---

## Sprint 5 — superadmin 平台管理后台

### 后端新增文件
- `backend/src/modules/admin/superadmin.routes.ts` — 7 个 `/admin/*` 端点
- `backend/src/middleware/super-admin.ts` — requireSuperAdmin 中间件

### 后端新增 API

| 方法 | 路径 | 功能 |
|------|------|------|
| GET | `/auth/me` | 获取当前用户信息（含 systemRole） |
| GET | `/admin/users` | 用户列表（分页+搜索） |
| PATCH | `/admin/users/:userId` | 封禁/解封用户 |
| GET | `/admin/rooms` | 全局房间列表（含统计） |
| PATCH | `/admin/rooms/:roomId` | 全局开关房间 |
| GET | `/admin/plugins` | 全局插件列表 |
| PATCH | `/admin/plugins/:pluginId` | 全局封禁/解封插件 |
| GET | `/admin/audit-logs` | 全局审计日志（时间范围+类型过滤） |

被封禁插件在下次 bridge/poll 时返回 `{ tasks: [], pluginBanned: true }`。

### 前端新增文件

| 文件 | 内容 |
|------|------|
| `frontend/src/components/common/SuperAdminGuard.tsx` | superadmin 路由守卫 |
| `frontend/src/routes/admin/AdminLayout.tsx` | 管理后台骨架（左侧导航） |
| `frontend/src/routes/admin/UsersPage.tsx` | 用户管理页 |
| `frontend/src/routes/admin/AdminRoomsPage.tsx` | 全局房间管理页 |
| `frontend/src/routes/admin/AdminPluginsPage.tsx` | 插件管理页 |
| `frontend/src/routes/admin/AuditLogsPage.tsx` | 审计日志查看页 |

路由入口：`/admin`（需 systemRole === 'superadmin'）

---

## Bug 修复记录（2026-04-03）

| # | 问题 | 根因 | 修复文件 |
|---|------|------|---------|
| B1 | 成员管理 tab 不显示成员，刷新才展示 | 条件渲染组件 mount 时无加载状态，`staleTime` 未设置 | `RoomSettingsPage.tsx` |
| B2 | 成员加入房间不实时通知其他成员 | 后端未广播 `member_joined` 事件 | `ws.handler.ts`, `wsEventHandler.ts`, `memberStore.ts`, `wsProtocol.ts` |
| B3 | 进入聊天室停留在最顶部旧消息 | 历史消息加载完成后未立即跳到底部 | `MessageFeed.tsx` |
| B4 | 解散房间/踢人报 400 Body cannot be empty | `apiFetch` 对所有请求设置 `Content-Type: application/json`，DELETE 无 body | `client.ts` |
| B5 | 被禁言用户发消息状态显示"发送中" | 后端 MUTED 错误未携带 `clientMsgId`，前端未处理禁言失败状态 | `ws.handler.ts`, `wsEventHandler.ts`, `messageStore.ts`, `HumanMessage.tsx` |
| B6 | 封禁成员后刷新，已封禁成员消失 | `GET /rooms/:roomId/members` 未返回 `isBanned`/`mutedUntil` 字段 | `rooms.routes.ts` |
| B7 | 设置房间密码后 `hasPassword` 状态未立即更新 | `PATCH /rooms/:roomId` 返回原始 prisma 对象（含 `passwordHash`，无 `hasPassword`） | `admin.routes.ts` |
| B8 | 聊天室侧边栏切换房间不校验密码 | `RoomSidebar` 直接 navigate 跳过 join API | `ChatRoomPage.tsx` |
| B9 | 侧边栏进入被封禁房间无任何提示 | `RoomSidebar` 使用独立 `useToast()` 实例，无对应 `ToastContainer` 渲染 | `ChatRoomPage.tsx` |
| B10 | 用户退出房间后其他成员仍能看到该用户 | 缺少主动退出功能，WS 断连只触发 presence:leave（online=false），成员列表不移除 | `schema.prisma`, `rooms.routes.ts`, `rooms.service.ts`, `wsProtocol.ts`, `wsEventHandler.ts`, `ChatRoomPage.tsx` |

---

## 新功能开发记录（2026-04-04）

### 房间级封禁功能（10.1-10.4）

**Schema 变更**：
- `RoomMember` 新增 `isBanned`, `bannedAt`, `bannedBy`
- 迁移：`20260403043410_add_room_ban_and_password`

**后端新增 API**：

| 方法 | 路径 | 功能 |
|------|------|------|
| POST | `/rooms/:roomId/members/:userId/ban` | 封禁成员（保留记录、广播 member_kicked reason:banned） |
| DELETE | `/rooms/:roomId/members/:userId/ban` | 解除封禁 |

- 踢出接口改为广播 `{ type: 'member_kicked', userId, roomId, reason: 'kicked' }`
- 加入房间时检查 `isBanned`，封禁用户返回 403 `{ code: 'ROOM_BANNED' }`

**前端变更**：
- `wsProtocol.ts`：新增 `MemberKickedEventSchema`
- `wsEventHandler.ts`：被踢/封禁时清空房间、跳转 `/rooms`、Toast 提示
- `memberStore.ts`：新增 `banMember` / `unbanMember` / `removeMemberLocal`
- `RoomSettingsPage.tsx`：成员管理新增封禁按钮 + 已封禁成员区域

### 房间密码功能（10.5-10.8）

**Schema 变更**：
- `Room` 新增 `passwordHash String?`

**后端变更**：
- 加入房间校验密码，错误返回 403 `{ code: 'WRONG_PASSWORD' }`
- `PATCH /rooms/:roomId` 支持 `password` 字段（空字符串清除）
- `GET /rooms` 和 `GET /rooms/:roomId` 新增 `hasPassword: boolean`

**前端变更**：
- 新增 `PasswordModal.tsx` 密码输入弹窗
- `RoomListPage.tsx`：有密码房间显示 🔒，加入时弹出密码框
- `RoomSettingsPage.tsx`：RoomInfoTab 新增密码管理区域（设置/清除）

---

## 未实现项（后续排期）

| 任务 | 原因 |
|------|------|
| 5.5-5.8 Agent 审批/速率限制/bridge 白名单 | 依赖 RoomAgentPolicy 表，复杂度较高，后续单独 Sprint |
| 3.3 房间重开接口 | P2，暂缓 |
| 5.9 老数据迁移 | 生产环境上线前处理 |
| Sprint 6 举报系统 | P2，待排期 |
