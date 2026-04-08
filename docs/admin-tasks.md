# 管理功能任务跟踪表

**版本**: 1.1  
**日期**: 2026-04-03  
**状态**: Sprint 1-5 已完成，Sprint 6 待排期

---

## 一、基础设施 / 权限系统

| # | 任务描述 | 优先级 | 负责方 | 复杂度 | 依赖 | 状态 |
|---|---------|--------|--------|--------|------|------|
| 1.1 | Prisma Schema 迁移：User 新增 `systemRole`/`isBanned`/`bannedAt`/`bannedBy` | P0 | 后端 | S | - | ✅ |
| 1.2 | Prisma Schema 迁移：RoomMember 新增 `mutedUntil`/`mutedBy` | P0 | 后端 | S | - | ✅ |
| 1.3 | Prisma Schema 迁移：Room 新增 `agentRateLimit`/`closedAt`/`visibility` | P0 | 后端 | S | - | ✅ |
| 1.4 | Prisma Schema 迁移：Message 新增 `deletedAt`/`deletedBy`/`isPinned` | P0 | 后端 | S | - | ✅ |
| 1.5 | 新增 `RoomAgentPolicy` 表（Agent 白名单） | P0 | 后端 | S | - | ⏭️ 未实现（降为后续） |
| 1.6 | 新增 `AdminAuditLog` 表 | P1 | 后端 | S | - | ✅ |
| 1.7 | 新增 `RoomPlugin` 关联表 | P1 | 后端 | S | - | ✅ |
| 1.8 | 实现 `requireRoomAdmin` 权限中间件（Fastify preHandler） | P0 | 后端 | S | 1.2 | ✅ |
| 1.9 | 实现 `requireSuperAdmin` 权限中间件 | P1 | 后端 | S | 1.1 | ✅ |
| 1.10 | 历史消息查询追加 `deletedAt: null` 过滤 | P0 | 后端 | S | 1.4 | ✅ |
| 1.11 | 前端 `useRoomPermission` hook 实现（canKick/canChangeRole/canEditRoom 等） | P0 | 前端 | S | - | ✅ |
| 1.12 | roomStore 扩展：新增 `myRole`/`ownerId` 字段 + `updateRoomInfo`/`closeRoom` action | P0 | 前端 | S | - | ✅ |
| 1.13 | memberStore 扩展：新增 `removeMember`/`updateMemberRole`/`muteMember`/`unmuteMember` action | P0 | 前端 | S | - | ✅ |

---

## 二、成员管理

| # | 任务描述 | 优先级 | 负责方 | 复杂度 | 依赖 | 状态 |
|---|---------|--------|--------|--------|------|------|
| 2.1 | 后端：踢出成员接口 `DELETE /rooms/:roomId/members/:userId`（含审计日志） | P0 | 后端 | M | 1.2, 1.6, 1.8 | ✅ |
| 2.2 | 后端：禁言接口 `POST /rooms/:roomId/members/:userId/mute` | P0 | 后端 | M | 1.2, 1.6, 1.8 | ✅ |
| 2.3 | 后端：解除禁言接口 `DELETE /rooms/:roomId/members/:userId/mute` | P0 | 后端 | S | 1.2, 1.8 | ✅ |
| 2.4 | 后端：WS `send_message` 事件增加禁言状态拦截（惰性过期检查） | P0 | 后端 | S | 1.2 | ✅ |
| 2.5 | 后端：角色变更接口 `PATCH /rooms/:roomId/members/:userId/role`（含防越权逻辑） | P1 | 后端 | M | 1.2, 1.6, 1.8 | ✅ |
| 2.6 | 前端：`MemberManageTab` 组件（成员表格 + 角色 Badge + 操作列） | P0 | 前端 | M | 1.11, 1.13 | ✅ |
| 2.7 | 前端：`ConfirmModal` 通用确认弹窗组件 | P0 | 前端 | S | - | ✅ |
| 2.8 | 前端：`MemberPanel` 扩展 hover 操作菜单（升级/降级/踢出/禁言） | P1 | 前端 | S | 1.11, 2.7 | ✅ |
| 2.9 | 前端：踢出/禁言/解禁/角色变更 API 调用 + 乐观更新 + Toast 反馈 | P0 | 前端 | M | 2.6, 2.7 | ✅ |

---

## 三、房间管理

| # | 任务描述 | 优先级 | 负责方 | 复杂度 | 依赖 | 状态 |
|---|---------|--------|--------|--------|------|------|
| 3.1 | 后端：编辑房间接口 `PATCH /rooms/:roomId`（含 WS 广播 `room_updated`） | P0 | 后端 | M | 1.3, 1.8 | ✅ |
| 3.2 | 后端：关闭房间接口 `DELETE /rooms/:roomId`（软删除，级联取消 PluginTask，广播 `room_closed`） | P1 | 后端 | M | 1.3, 1.8 | ✅ |
| 3.3 | 后端：重开房间接口 `POST /rooms/:roomId/reopen` | P2 | 后端 | S | 3.2 | ⏭️ 未实现 |
| 3.4 | 前端：`RoomInfoTab` 组件（名称/描述表单 + dirty 状态 + 保存/取消） | P0 | 前端 | S | 1.12 | ✅ |
| 3.5 | 前端：`DangerZoneTab` 组件（解散房间，输入房间名二次确认） | P1 | 前端 | S | 2.7 | ✅ |
| 3.6 | 前端：房间关闭后导航回 `/rooms` + 清理 roomStore | P1 | 前端 | S | 3.5 | ✅ |
| 3.7 | 前端：监听 `room_updated`/`room_closed` WS 事件，实时刷新 UI | P1 | 前端 | S | 3.1, 3.2 | ✅ |

---

## 四、消息管理

| # | 任务描述 | 优先级 | 负责方 | 复杂度 | 依赖 | 状态 |
|---|---------|--------|--------|--------|------|------|
| 4.1 | 后端：删除消息接口 `DELETE /rooms/:roomId/messages/:messageId`（软删除，广播 `message_deleted`） | P0 | 后端 | M | 1.4, 1.8, 1.10 | ✅ |
| 4.2 | 后端：历史消息查询接口过滤已删除消息 | P0 | 后端 | S | 1.10 | ✅ |
| 4.3 | 后端：置顶公告接口 `POST /rooms/:roomId/announcements`（广播 `room_announcement_updated`） | P1 | 后端 | M | 1.3, 1.4, 1.8 | ✅ |
| 4.4 | 前端：消息 hover 菜单增加"删除"入口（仅 admin 可见） | P0 | 前端 | S | 1.11 | ✅ |
| 4.5 | 前端：监听 `message_deleted` 事件，将消息替换为「该消息已被删除」 | P0 | 前端 | S | 4.1 | ✅ |
| 4.6 | 前端：聊天界面顶部公告区域组件（展示置顶消息） | P1 | 前端 | S | 4.3 | ✅ |
| 4.7 | 前端：监听 `room_announcement_updated` 事件，实时更新公告区域 | P1 | 前端 | S | 4.6 | ✅ |

---

## 五、插件 / Agent 管理

| # | 任务描述 | 优先级 | 负责方 | 复杂度 | 依赖 | 状态 |
|---|---------|--------|--------|--------|------|------|
| 5.1 | 后端：房间插件列表接口 `GET /rooms/:roomId/plugins` | P1 | 后端 | S | 1.7 | ✅ |
| 5.2 | 后端：插件授权接口 `POST /rooms/:roomId/plugins` | P1 | 后端 | S | 1.7, 1.8 | ✅ |
| 5.3 | 后端：撤销插件授权接口 `DELETE /rooms/:roomId/plugins/:pluginId` | P1 | 后端 | S | 1.7, 1.8 | ✅ |
| 5.4 | 后端：启用/禁用房间插件接口 `PATCH /rooms/:roomId/plugins/:pluginId` | P1 | 后端 | S | 1.7, 1.8 | ✅ |
| 5.5 | 后端：Agent 审批接口 | P0 | 后端 | M | 1.5, 1.8 | ⏭️ 未实现（依赖 RoomAgentPolicy） |
| 5.6 | 后端：bridge/reply 和 bridge/poll/v2 增加 RoomPlugin 白名单校验 | P0 | 后端 | M | 1.7, 5.2 | ⏭️ 未实现 |
| 5.7 | 后端：bridge/register 触发 Agent 审批流 | P0 | 后端 | M | 1.5 | ⏭️ 未实现（依赖 RoomAgentPolicy） |
| 5.8 | 后端：Agent 速率限制（Redis 计数器） | P0 | 后端 | M | 1.3 | ⏭️ 未实现 |
| 5.9 | 后端：老数据迁移补录（将存量 PluginTask 导入 RoomPlugin） | P1 | 后端 | S | 1.7 | ⏭️ 未实现 |
| 5.10 | 前端：`AgentManageTab` 组件（插件列表 + 操作按钮） | P1 | 前端 | M | 1.11 | ✅ |

---

## 六、平台级管理（superadmin）

| # | 任务描述 | 优先级 | 负责方 | 复杂度 | 依赖 | 状态 |
|---|---------|--------|--------|--------|------|------|
| 6.1 | 后端：用户列表接口 `GET /admin/users`（分页 + 搜索） | P1 | 后端 | S | 1.9 | ✅ |
| 6.2 | 后端：封禁/解封用户接口 `PATCH /admin/users/:userId` | P1 | 后端 | M | 1.1, 1.9 | ✅ |
| 6.3 | 后端：全局房间列表接口 `GET /admin/rooms`（含成员数/消息数统计） | P1 | 后端 | M | 1.9 | ✅ |
| 6.4 | 后端：全局关闭/重开房间接口 `PATCH /admin/rooms/:roomId` | P1 | 后端 | S | 1.9, 3.2 | ✅ |
| 6.5 | 后端：插件列表接口 `GET /admin/plugins` | P1 | 后端 | S | 1.9 | ✅ |
| 6.6 | 后端：全局封禁插件接口 `PATCH /admin/plugins/:pluginId`（poll 返回 pluginBanned） | P1 | 后端 | M | 1.9 | ✅ |
| 6.7 | 前端：管理后台骨架（`/admin` 路由，superadmin 鉴权守卫） | P1 | 前端 | S | - | ✅ |
| 6.8 | 前端：用户管理页（列表 + 搜索 + 封禁操作） | P1 | 前端 | M | 6.1, 6.2 | ✅ |
| 6.9 | 前端：全局房间监控页（列表 + 关闭操作） | P1 | 前端 | M | 6.3, 6.4 | ✅ |
| 6.10 | 前端：插件管理页（列表 + 封禁操作） | P1 | 前端 | M | 6.5, 6.6 | ✅ |

---

## 七、审计日志

| # | 任务描述 | 优先级 | 负责方 | 复杂度 | 依赖 | 状态 |
|---|---------|--------|--------|--------|------|------|
| 7.1 | 后端：审计日志查询接口 `GET /rooms/:roomId/audit-logs`（分页 + action 过滤） | P1 | 后端 | S | 1.6 | ✅ |
| 7.2 | 后端：全局审计日志接口 `GET /admin/audit-logs`（时间范围 + 操作类型过滤） | P1 | 后端 | S | 1.6, 1.9 | ✅ |
| 7.3 | 前端：审计日志查看页（superadmin 后台集成） | P1 | 前端 | S | 7.2 | ✅ |

---

## 八、举报系统

| # | 任务描述 | 优先级 | 负责方 | 复杂度 | 依赖 | 状态 |
|---|---------|--------|--------|--------|------|------|
| 8.1 | 后端：举报接口 `POST /rooms/:roomId/reports` | P2 | 后端 | S | 1.8 | ⏭️ 未排期 |
| 8.2 | 后端：举报通知 WS 推送 | P2 | 后端 | S | 8.1 | ⏭️ 未排期 |
| 8.3 | 后端：举报列表接口 `GET /admin/reports` | P2 | 后端 | S | 8.1, 1.9 | ⏭️ 未排期 |
| 8.4 | 前端：消息举报入口 + 举报表单 | P2 | 前端 | S | 8.1 | ⏭️ 未排期 |
| 8.5 | 前端：管理后台举报处理页 | P2 | 前端 | S | 8.3 | ⏭️ 未排期 |

---

## 九、前端设置页框架

| # | 任务描述 | 优先级 | 负责方 | 复杂度 | 依赖 | 状态 |
|---|---------|--------|--------|--------|------|------|
| 9.1 | 前端：`RoomSettingsPage` 扩展为多 Tab 布局（URL query 参数持久化） | P0 | 前端 | S | - | ✅ |
| 9.2 | 前端：Tab 导航组件 | P0 | 前端 | S | 9.1 | ✅ |
| 9.3 | 前端：`ChatRoomPage` 顶部栏增加设置入口按钮（仅 admin 可见） | P0 | 前端 | S | 1.11 | ✅ |
| 9.4 | 前端：`RoomListPage` 房间卡片增加快捷设置入口（仅 owner 显示） | P1 | 前端 | S | 1.11 | ✅ |

---
创建一个 agent team（leader,前后端,qa等成员） ：需要一个管理功能包含管理房间聊天室，管理所有成员，管理成员权限等功能，你分析一下还需要什么功能。然后来规划一下整体的开发情况。规划和进展都放在 @docs/ 目录下。
## 开发路线图

### Sprint 1 — 后端基础能力（约 1 周）

**目标**：数据库迁移 + 权限中间件，为后续所有功能打地基。

| 任务 | 说明 |
|------|------|
| 1.1 ~ 1.7 | 全量 Schema 迁移（6 张表变更/新增），需执行 `prisma migrate dev` |
| 1.8, 1.9 | 权限中间件 `requireRoomAdmin` + `requireSuperAdmin` |
| 1.10 | `getMessages()` 统一封装 |
| 4.2 | 历史消息查询过滤已删除（搭配 1.10） |

---

### Sprint 2 — P0 核心管理接口（约 1 周）

**目标**：交付最高优先级后端接口，支撑秩序维护。

| 任务 | 说明 |
|------|------|
| 2.1 | 踢出成员（含 WS 强制断开 + 审计日志） |
| 2.2, 2.3 | 禁言 / 解禁 |
| 2.4 | WS send_message 禁言拦截 |
| 3.1 | 编辑房间信息 |
| 4.1 | 消息软删除 |
| 5.5 | Agent 审批接口 |
| 5.7 | bridge/register 触发审批流 |
| 5.8 | Agent 速率限制（Redis 计数器） |

---

### Sprint 3 — P0 前端管理 UI（约 1 周）

**目标**：交付核心管理页面，让 room_admin 能通过 UI 操作。

| 任务 | 说明 |
|------|------|
| 9.1, 9.2, 9.3 | RoomSettingsPage Tab 框架 + 设置入口按钮 |
| 1.11, 1.12, 1.13 | useRoomPermission hook + Store 扩展 |
| 2.6, 2.7, 2.9 | MemberManageTab + ConfirmModal + 交互逻辑 |
| 3.4 | RoomInfoTab |
| 4.4, 4.5 | 消息删除入口 + message_deleted 事件处理 |

---

### Sprint 4 — P1 功能完善（约 1 周）

**目标**：补全 P1 功能，覆盖审计日志、角色管理、公告、插件管理。

| 任务 | 说明 |
|------|------|
| 2.5 | 角色变更接口 |
| 2.8 | MemberPanel hover 菜单 |
| 3.2, 3.5, 3.6, 3.7 | 房间关闭后端 + 前端 DangerZoneTab + WS 事件处理 |
| 4.3, 4.6, 4.7 | 置顶公告后端 + 前端公告区域 |
| 5.1 ~ 5.4 | 插件授权 CRUD |
| 5.6, 5.9 | Bridge 白名单校验 + 老数据迁移 |
| 5.10 | AgentManageTab |
| 7.1 | 房间审计日志接口 |

---

### Sprint 5 — 平台管理后台（约 1 周）

**目标**：superadmin 后台 UI，完成平台治理能力。

| 任务 | 说明 |
|------|------|
| 6.1 ~ 6.6 | 全平台用户/房间/插件管理后端接口 |
| 7.2 | 全局审计日志接口 |
| 6.7 ~ 6.10 | 管理后台骨架 + 用户/房间/插件管理页 |
| 7.3 | 审计日志查看页 |
| 9.4 | 房间列表快捷设置入口 |

---

### Sprint 6 — P2 举报系统（可选，按需排期）

| 任务 | 说明 |
|------|------|
| 8.1 ~ 8.5 | 举报接口 + WS 通知 + 管理后台举报处理页 |

---

---

## 十、新需求（2026-04-03）

| # | 任务描述 | 优先级 | 负责方 | 复杂度 | 依赖 | 状态 |
|---|---------|--------|--------|--------|------|------|
| 10.1 | 后端：RoomMember 新增 `isBanned` 字段（房间级封禁），踢出时可选"永久封禁"，加入房间时校验 | P0 | 后端 | M | - | ✅ |
| 10.2 | 后端：新增接口 `POST /rooms/:roomId/members/:userId/ban` 和 `DELETE /rooms/:roomId/members/:userId/ban` | P0 | 后端 | S | 10.1 | ✅ |
| 10.3 | 前端：踢出/封禁后被踢成员收到 WS `member_kicked` 事件，强制跳转到 `/rooms` 并提示 | P0 | 前端 | S | 10.1 | ✅ |
| 10.4 | 前端：管理员可在成员管理中查看被封禁成员列表，并执行解除封禁 | P1 | 前端 | S | 10.2 | ✅ |
| 10.5 | 后端：Room 新增 `passwordHash` 字段，加入房间接口校验密码 | P1 | 后端 | M | - | ✅ |
| 10.6 | 后端：编辑房间接口支持设置/清除密码 | P1 | 后端 | S | 10.5 | ✅ |
| 10.7 | 前端：房间列表显示"加锁"图标，加入时弹出密码输入框 | P1 | 前端 | S | 10.5 | ✅ |
| 10.8 | 前端：房间设置页支持设置/修改/清除房间密码 | P1 | 前端 | S | 10.6 | ✅ |

---

## 十一、Agent 管理与发言模式（2026-04-05）

| # | 任务描述 | 优先级 | 负责方 | 复杂度 | 依赖 | 状态 |
|---|---------|--------|--------|--------|------|------|
| 11.1 | 后端：Room 新增 `speakMode`（mixed/human_only/agent_only）和 `agentReadMode`（all/mention_only）字段，执行迁移 | P0 | 后端 | S | - | ✅ |
| 11.2 | 后端：`GET /rooms` 和 `GET /rooms/:roomId` 响应新增两个字段 | P0 | 后端 | S | 11.1 | ✅ |
| 11.3 | 后端：`PATCH /rooms/:roomId` 支持更新 `speakMode`、`agentReadMode`，广播 `room_updated` | P0 | 后端 | S | 11.1 | ✅ |
| 11.4 | 后端：`send_message` WS 处理中检查 `speakMode`，`agent_only` 时拒绝 human 发言；`human_only` 时拒绝 bridge/reply | P0 | 后端 | S | 11.1 | ✅ |
| 11.5 | 后端：`message-router.ts` 中根据 `agentReadMode` 决定路由范围：`all` 时路由给 RoomPlugin 所有 enabled 插件，`mention_only` 时仅路由给被 @ 的 agent | P0 | 后端 | M | 11.1 | ✅ |
| 11.6 | 后端：`bridge/poll` 返回的 `PollMessage` 新增 `mentions` 字段（从 PluginTask.payload 读取） | P0 | 后端 | S | - | ✅ |
| 11.7 | 后端：`GET /rooms/:roomId/members` 同时返回已授权的 agent（从 RoomPlugin 表读取），标记 `isAgent: true` | P1 | 后端 | S | - | ✅ |
| 11.8 | 前端：`Room` 类型新增 `speakMode`、`agentReadMode` 字段，`wsEventHandler` 处理 `room_updated` 时同步 | P0 | 前端 | S | 11.2 | ✅ |
| 11.9 | 前端：`ChatRoomPage` 中 `speakMode=agent_only` 时禁用输入框并提示，处理 `SPEAK_MODE_RESTRICTED` 错误 | P0 | 前端 | S | 11.4, 11.8 | ✅ |
| 11.10 | 前端：`RoomSettingsPage` RoomInfoTab 新增"发言模式"和"Agent 读取范围"下拉选择 | P0 | 前端 | S | 11.3 | ✅ |
| 11.11 | 前端：成员列表加载时合并 agent 成员，MemberPanel 中 agent UUID 名称截断显示前8位 | P1 | 前端 | S | 11.7 | ✅ |

---

## 复杂度说明

| 标识 | 含义 |
|------|------|
| S | 小（<0.5天，单一改动） |
| M | 中（0.5~2天，多文件协作或业务逻辑复杂） |
| L | 大（>2天，跨模块重构或高风险） |