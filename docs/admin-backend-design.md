# 管理功能后端设计方案

## 1. Schema 变更方案

### 1.1 RoomMember 扩展（禁言）

```prisma
model RoomMember {
  id        String    @id @default(uuid())
  roomId    String
  userId    String
  role      String    @default("member") // member | admin
  joinedAt  DateTime  @default(now())
  mutedUntil DateTime? // null = 未禁言，设置时间 = 禁言截止
  mutedBy   String?   // 执行禁言的管理员 userId

  room Room @relation(fields: [roomId], references: [id])
  user User @relation(fields: [userId], references: [id])

  @@unique([roomId, userId])
}
```

### 1.2 Room 扩展（可见性 + 关闭）

```prisma
model Room {
  // 现有字段...
  visibility String @default("public") // public | private
  closedAt   DateTime? // 非 null 表示已关闭，软删除替代 isActive
}
```

> 注：`isActive` 保留向后兼容，新代码用 `closedAt IS NULL` 判断房间状态。

### 1.3 新增：AdminAuditLog（操作审计日志）

```prisma
model AdminAuditLog {
  id         String   @id @default(uuid())
  roomId     String?  // 操作涉及的房间（全局操作可为 null）
  operatorId String   // 执行操作的管理员 userId
  action     String   // mute_user | unmute_user | kick_member | promote_member
               //        demote_member | close_room | reopen_room
               //        remove_message | add_plugin | remove_plugin
  targetId   String?  // 被操作的用户/消息/插件 ID
  meta       Json?    // 附加信息，如禁言时长、原因等
  createdAt  DateTime @default(now())

  @@index([roomId, createdAt])
  @@index([operatorId, createdAt])
}
```

### 迁移顺序

1. 添加 `RoomMember.mutedUntil` / `mutedBy`（可为 null，无破坏性）
2. 添加 `Room.visibility` / `closedAt`（有默认值，无破坏性）
3. 创建 `AdminAuditLog` 表

---

## 2. 新增 API 端点

### 2.1 成员管理

| 方法 | 路径 | 权限 | 描述 |
|------|------|------|------|
| PATCH | `/rooms/:roomId/members/:userId/role` | 房间 admin | 提升/降级成员角色 |
| DELETE | `/rooms/:roomId/members/:userId` | 房间 admin | 踢出成员 |
| POST | `/rooms/:roomId/members/:userId/mute` | 房间 admin | 禁言成员 |
| DELETE | `/rooms/:roomId/members/:userId/mute` | 房间 admin | 解除禁言 |

**PATCH /rooms/:roomId/members/:userId/role**

```
请求体: { "role": "admin" | "member" }
响应: { "userId": "...", "role": "admin", "updatedAt": "..." }
错误: 403 FORBIDDEN（操作者非管理员）、400 CANNOT_DEMOTE_SELF（不能降级自己）
```

**POST /rooms/:roomId/members/:userId/mute**

```
请求体: { "durationMinutes": 60, "reason": "..." }  // durationMinutes: 1-43200（最长30天）
响应: { "userId": "...", "mutedUntil": "2026-04-03T..." }
```

**DELETE /rooms/:roomId/members/:userId/mute**

```
响应: { "userId": "...", "mutedUntil": null }
```

---

### 2.2 房间管理

| 方法 | 路径 | 权限 | 描述 |
|------|------|------|------|
| PATCH | `/rooms/:roomId` | 房间 admin | 修改房间名/描述/可见性 |
| DELETE | `/rooms/:roomId` | 房间 admin | 关闭房间（软删除） |
| POST | `/rooms/:roomId/reopen` | 房间 admin（或全局 admin） | 重新开放房间 |

**PATCH /rooms/:roomId**

```
请求体: { "name"?: "...", "description"?: "...", "visibility"?: "public"|"private" }
响应: 完整 Room 对象
```

**DELETE /rooms/:roomId**

```
响应: { "success": true, "closedAt": "..." }
副作用: WebSocket 广播 room_closed 事件，强制所有在线客户端断开
```

---

### 2.3 消息管理

| 方法 | 路径 | 权限 | 描述 |
|------|------|------|------|
| DELETE | `/rooms/:roomId/messages/:messageId` | 房间 admin | 删除消息（软删除） |

**DELETE /rooms/:roomId/messages/:messageId**

```
响应: { "success": true }
副作用: WebSocket 广播 message_deleted 事件，前端移除对应消息
```

> 实现：Message 表新增 `deletedAt DateTime?` 字段，查询时过滤 `deletedAt IS NULL`

---

### 2.4 插件/Agent 管理

| 方法 | 路径 | 权限 | 描述 |
|------|------|------|------|
| GET | `/rooms/:roomId/plugins` | 房间成员 | 查看已接入插件列表 |
| POST | `/rooms/:roomId/plugins` | 房间 admin | 为房间授权插件 |
| DELETE | `/rooms/:roomId/plugins/:pluginId` | 房间 admin | 撤销插件授权 |
| PATCH | `/rooms/:roomId/plugins/:pluginId` | 房间 admin | 启用/禁用插件 |

> 需新增 `RoomPlugin` 关联表，记录房间与 PluginRegistration 的授权关系。

**新增 Schema：**

```prisma
model RoomPlugin {
  id         String   @id @default(uuid())
  roomId     String
  pluginId   String   // 对应 PluginRegistration.pluginId
  addedBy    String   // 管理员 userId
  isEnabled  Boolean  @default(true)
  addedAt    DateTime @default(now())

  room Room @relation(fields: [roomId], references: [id])

  @@unique([roomId, pluginId])
}
```

---

### 2.5 审计日志

| 方法 | 路径 | 权限 | 描述 |
|------|------|------|------|
| GET | `/rooms/:roomId/audit-logs` | 房间 admin | 查询操作日志 |

```
查询参数: page, limit, action（过滤动作类型）
响应: { logs: [...], total, page }
```

---

## 3. 权限中间件设计

### 3.1 现状问题

当前代码几乎无权限校验：
- `rooms.routes.ts` 中所有操作仅需 `authenticate`（JWT 验证），无角色检查
- 任何登录用户均可执行管理操作

### 3.2 解决方案：细粒度权限中间件

**文件位置：** `backend/src/middleware/room-admin.ts`

```typescript
// 检查调用者是否是指定房间的 admin
export function requireRoomAdmin(
  req: FastifyRequest,
  reply: FastifyReply
): Promise<void>
```

**实现逻辑：**

```
1. 从 JWT 取 userId（req.user.sub）
2. 查 RoomMember where { roomId, userId, role: 'admin' }
3. 未找到 → 403 { code: 'FORBIDDEN', message: '需要管理员权限' }
4. 通过 → 将 member 对象挂到 req.roomMember（供后续 handler 使用）
```

**用法（路由中）：**

```typescript
fastify.post('/:roomId/members/:userId/mute', {
  preHandler: [authenticate, requireRoomAdmin],
  handler: muteHandler,
});
```

### 3.3 防越权规则

| 场景 | 处理方式 |
|------|----------|
| admin 禁言自己 | 400 CANNOT_MUTE_SELF |
| admin 降级自己（唯一 admin）| 400 LAST_ADMIN |
| admin 踢出自己 | 400 CANNOT_KICK_SELF |
| 非房间成员操作 | 403 FORBIDDEN |
| 禁言另一个 admin | 403 CANNOT_MUTE_ADMIN |

### 3.4 并发安全

角色变更使用数据库事务，防止并发竞争：

```typescript
await prisma.$transaction([
  prisma.roomMember.update(...),  // 角色变更
  prisma.adminAuditLog.create(...), // 记录日志
]);
```

---

## 4. 禁言机制（WebSocket 拦截）

### 4.1 拦截点

**文件：** `backend/src/websocket/ws.handler.ts`

在 `send_message` 事件处理入口处添加禁言检查：

```
收到 send_message
  → 查 RoomMember where { roomId, userId }
  → mutedUntil IS NOT NULL AND mutedUntil > now()
    → 返回 error 事件：{ code: 'MUTED', mutedUntil: '...', message: '你已被禁言' }
    → 不入库、不广播
  → 否则正常流程
```

### 4.2 禁言到期自动解除

两种方案（推荐方案 A）：

**方案 A（惰性过期）：** 每次 send_message 时实时检查 `mutedUntil > now()`，到期自动放行，无需定时任务。

**方案 B（定时清理）：** 后台 cron 任务定期将 `mutedUntil < now()` 的记录清空，减少查询复杂度。

> 推荐方案 A，零基础设施成本，适合当前规模。

---

## 5. 关键实现要点与风险

### 5.1 审计日志一致性

**要点：** 所有管理操作必须在同一事务内写入 `AdminAuditLog`。

**风险：** 若操作成功但日志写失败，将产生无法追溯的操作。

**缓解：** 使用 `prisma.$transaction` 将业务操作与日志写入打包，任一失败全部回滚。

---

### 5.2 消息软删除的广播

**要点：** 删除消息后，需通过 Redis Pub/Sub 广播 `message_deleted` 事件给所有房间订阅者。

**风险：** 若 WebSocket 广播失败，数据库已删但前端未更新，用户刷新前仍可见已删消息（可接受，因为拉取历史时会过滤 `deletedAt IS NULL`）。

---

### 5.3 房间关闭的级联处理

**要点：** 关闭房间时需：
1. 设置 `Room.closedAt`
2. 广播 `room_closed` WebSocket 事件
3. 将房间所有 `PluginTask.status = 'pending'` 的任务标记为 `cancelled`

**风险：** 插件仍在轮询中，关闭后应在 poll 响应中返回 `{ tasks: [], roomClosed: true }` 以通知插件退出。

---

### 5.4 插件授权与 bridge 接入的关系

**要点：** 现有 bridge 接口无房间级别的插件鉴权——任何持有 token 的插件可向任意房间发消息。

**变更：** `bridge/reply` 和 `bridge/poll/v2` 需新增校验：当前 `pluginId` 是否在 `RoomPlugin` 表中被授权到 `groupId` 房间。

**迁移策略：** 新增 `RoomPlugin` 表后，对老数据可做一次全量补录（将已有 `PluginTask` 的 roomId+pluginId 组合导入 `RoomPlugin`）。

---

### 5.5 Message 软删除的 API 兼容

**要点：** `GET /rooms/:roomId/messages` 和 `GET /messages/:roomId/history` 均需在查询条件中追加 `deletedAt: null`。

**风险：** 漏改导致已删消息泄露。

**缓解：** 建议将 Prisma 查询封装为 `getMessages(roomId)` 统一入口，在此处统一过滤，防止遗漏。

---

## 6. 实现优先级

| 优先级 | 功能 | 依赖 |
|--------|------|------|
| P0 | requireRoomAdmin 中间件 | 无 |
| P0 | 禁言 API + WebSocket 拦截 | Schema 迁移 1 |
| P1 | 踢出成员 API | requireRoomAdmin |
| P1 | 角色提升/降级 API | requireRoomAdmin |
| P1 | 消息软删除 API | Schema 迁移（deletedAt 字段） |
| P2 | 房间关闭/重开 API | requireRoomAdmin |
| P2 | 插件授权管理 API | RoomPlugin Schema |
| P3 | 审计日志 API | AdminAuditLog Schema |
