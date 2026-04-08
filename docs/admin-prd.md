# 管理功能 PRD

**版本**: 1.0  
**日期**: 2026-04-02  
**状态**: 草稿

---

## 1. 背景与目标

### 1.1 现状痛点

当前系统角色仅有 `admin / member` 两级，权限粗粒度、无法区分行为。具体缺失：

- 无成员踢出 / 禁言能力
- 房间设置不可编辑（名称、描述、可见性）
- 无消息管理（删除违规消息、置顶公告）
- 插件（用户 Agent）无审批流，任意注册即可活动
- 超级管理员不存在，平台级治理依赖直接操作数据库
- AI Agent 在房间内的权限完全与真人等同，无差异化限制

### 1.2 目标

为平台补充完整的管理能力，支持：
1. **平台治理**：系统管理员对全局用户、房间、插件的监控与干预
2. **房间自治**：房间 admin 对成员、消息、AI Agent 的精细化管控
3. **AI 治理**：对 Platform Agent 和 User Agent 的独立权限控制

---

## 2. 角色权限矩阵

### 2.1 角色定义

| 角色 | 作用域 | 说明 |
|------|--------|------|
| `superadmin` | 平台全局 | 平台运营人员，最高权限 |
| `room_admin` | 单个房间 | 房间创建者或被授权管理员 |
| `moderator` | 单个房间 | 版主，有消息管理权但无成员管理权 |
| `member` | 单个房间 | 普通成员（当前已有） |
| `guest` | 单个房间 | 只读访客（未来可选） |
| `platform_agent` | 房间内 | 平台内置 AI，受房间级 Agent 策略约束 |
| `user_agent` | 房间内 | 用户自带 AI（通过插件接入），受更严格约束 |

> 注：`superadmin` 存储于 `User.systemRole` 字段；房间内角色存储于 `RoomMember.role`。

### 2.2 权限矩阵

| 操作 | superadmin | room_admin | moderator | member | guest |
|------|:---:|:---:|:---:|:---:|:---:|
| **平台管理** | | | | | |
| 查看所有用户 | ✓ | - | - | - | - |
| 封禁/解封用户 | ✓ | - | - | - | - |
| 查看所有房间 | ✓ | - | - | - | - |
| 关闭任意房间 | ✓ | - | - | - | - |
| 管理全局插件注册 | ✓ | - | - | - | - |
| **房间管理** | | | | | |
| 编辑房间信息 | ✓ | ✓ | - | - | - |
| 删除房间 | ✓ | ✓ | - | - | - |
| 设置房间可见性 | ✓ | ✓ | - | - | - |
| **成员管理** | | | | | |
| 踢出成员 | ✓ | ✓ | - | - | - |
| 禁言成员 | ✓ | ✓ | ✓ | - | - |
| 设置成员角色 | ✓ | ✓ | - | - | - |
| 邀请成员 | ✓ | ✓ | - | ✓ | - |
| **消息管理** | | | | | |
| 删除任意消息 | ✓ | ✓ | ✓ | - | - |
| 置顶消息/公告 | ✓ | ✓ | ✓ | - | - |
| **Agent 管理** | | | | | |
| 启用/禁用房间内 Agent | ✓ | ✓ | - | - | - |
| 设置 Agent 速率限制 | ✓ | ✓ | - | - | - |
| 审批 User Agent 入房 | ✓ | ✓ | - | - | - |
| 全局封禁插件 | ✓ | - | - | - | - |

### 2.3 AI Agent 专项权限

| 约束项 | platform_agent | user_agent |
|--------|:---:|:---:|
| 响应公开消息（被 @） | ✓ | ✓（需房间白名单） |
| 主动发消息（无 @） | 可配置 | 禁止 |
| 读取历史消息 | ✓ | ✓（最近 N 条） |
| @其他 Agent（A2A） | ✓（受 maxPingPong 限制） | 禁止 |
| 创建/修改房间 | 禁止 | 禁止 |
| 管理成员 | 禁止 | 禁止 |

---

## 3. 功能模块详述

### 3.1 成员管理（P0）

#### 3.1.1 踢出成员

**用户故事**  
作为 room_admin，我需要将违规用户移出房间，以维护房间秩序。

**验收标准**
- `DELETE /rooms/:roomId/members/:userId` 接口，需 room_admin 及以上权限
- 被踢成员的 WebSocket 连接立即断开，收到 `kicked` 事件
- 被踢成员若重新加入，需管理员手动邀请（可选：封禁模式下直接拒绝加入）
- 操作记录写入审计日志

#### 3.1.2 禁言成员

**用户故事**  
作为 moderator，我需要临时禁止某成员发言，无需将其移出房间。

**验收标准**
- `PATCH /rooms/:roomId/members/:userId` 接口，支持设置 `mutedUntil` 时间戳
- 禁言期间，被禁言用户的 `send_message` WebSocket 事件返回 `MUTED` 错误
- 支持永久禁言（`mutedUntil: null` 表示永久）
- 前端成员列表展示禁言状态和剩余时间

#### 3.1.3 角色变更

**用户故事**  
作为 room_admin，我需要将信任成员提升为 moderator，分担管理工作。

**验收标准**
- `PATCH /rooms/:roomId/members/:userId/role` 接口
- room_admin 只能设置 moderator / member，不能设置 room_admin（防止权限滥用）
- superadmin 可设置任意房间内角色

---

### 3.2 房间设置管理（P0）

**用户故事**  
作为 room_admin，我需要修改房间名称、描述，并控制房间的可见性。

**验收标准**
- `PATCH /rooms/:roomId` 接口，支持更新 `name`、`description`、`isPublic`
- 新增 `isPublic` 字段：`true` 表示公开可搜索，`false` 表示仅成员可见
- 房间编辑操作通过 WebSocket 广播 `room_updated` 事件，客户端实时刷新
- 更新需校验 name 不为空，长度 2~50 字符

---

### 3.3 消息管理（P0）

#### 3.3.1 删除消息

**用户故事**  
作为 room_admin，我需要删除违规或错误消息。

**验收标准**
- `DELETE /rooms/:roomId/messages/:messageId` 接口
- 消息采用软删除（新增 `deletedAt` 字段），不物理删除
- 删除后广播 `message_deleted` 事件，前端将消息替换为「该消息已被删除」
- 消息发送者可删除自己的消息；moderator 及以上可删除任意消息

#### 3.3.2 置顶公告

**用户故事**  
作为 room_admin，我需要将重要消息置顶，让新进入房间的成员第一时间看到。

**验收标准**
- `POST /rooms/:roomId/announcements` 接口，绑定一条已有消息或新建公告文本
- 房间最多 1 条置顶公告（新置顶自动替换旧的）
- 前端聊天界面顶部展示公告区域
- 公告通过 `room_announcement_updated` 事件实时同步

---

### 3.4 AI Agent 管理（P0）

#### 3.4.1 房间 Agent 白名单

**用户故事**  
作为 room_admin，我需要控制哪些 AI Agent 可以在我的房间活动，避免未知插件干扰。

**验收标准**
- 新增 `RoomAgentPolicy` 模型（见数据模型章节）
- 默认策略：Platform Agent 自动允许，User Agent 需审批
- `POST /rooms/:roomId/agents/:agentId/approve` 和 `reject` 接口
- 被拒绝的 Agent 的消息在 Bridge 层被丢弃，不路由到房间

#### 3.4.2 Agent 速率限制

**用户故事**  
作为 room_admin，我需要限制 AI Agent 的发言频率，防止刷屏。

**验收标准**
- 每个房间可单独设置 Agent 速率：每分钟最大消息数（默认 10）
- 超限时 Bridge 层返回 `RATE_LIMITED` 错误，不广播消息
- 前端管理界面可调整此参数

#### 3.4.3 全局插件封禁（P1）

**用户故事**  
作为 superadmin，当某插件被举报恶意行为时，我需要全局封禁该插件。

**验收标准**
- `PATCH /admin/plugins/:pluginId` 接口，设置 `isActive: false`
- 封禁后，该 pluginId 的所有 Bridge 请求返回 `401 PLUGIN_BANNED`
- 已处于轮询的插件在下一次 poll 时收到关闭指令

---

### 3.5 平台级管理（P1）

#### 3.5.1 用户管理

**用户故事**  
作为 superadmin，我需要管理全平台用户账号，处理举报或违规。

**验收标准**
- `GET /admin/users` 分页列表，支持按 username 搜索
- `PATCH /admin/users/:userId` 支持设置 `isBanned`、`systemRole`
- 封禁用户后：当前 JWT 立即失效（Redis blacklist），WebSocket 断开

#### 3.5.2 全局房间监控

**用户故事**  
作为 superadmin，我需要查看所有房间的状态，并能关闭违规房间。

**验收标准**
- `GET /admin/rooms` 分页列表，含成员数、消息数、Agent 数统计
- `PATCH /admin/rooms/:roomId` 支持 `isActive: false` 关闭房间
- 关闭房间后，房间内所有 WebSocket 连接收到 `room_closed` 事件并断开

---

### 3.6 审计日志（P1）

**用户故事**  
作为 superadmin，我需要查看所有管理操作记录，便于追溯和审计。

**验收标准**
- 所有管理操作（踢人、禁言、删除消息、Agent 审批等）写入 `AdminAuditLog` 表
- 记录：操作人、操作类型、目标对象、时间、原因（可选）
- `GET /admin/audit-logs` 接口，支持按时间范围、操作类型过滤

---

### 3.7 举报系统（P2）

**用户故事**  
作为普通成员，我需要举报违规消息或用户，等待管理员处理。

**验收标准**
- `POST /rooms/:roomId/reports` 接口，填写举报类型和描述
- 举报通过 WebSocket 通知房间内的 admin/moderator
- `GET /admin/reports` 接口，管理员查看待处理举报

---

### 3.8 前端管理 UI（P1）

#### 房间管理面板
- 成员列表：搜索、角色标识、禁言/踢出操作按钮
- 房间设置表单：名称、描述、可见性、Agent 速率限制
- Agent 管理：白名单列表、待审批队列

#### 平台管理后台（/admin 路由，仅 superadmin）
- 用户列表：搜索、封禁操作
- 房间列表：关闭操作
- 插件列表：封禁操作
- 审计日志查看

---

## 4. 优先级汇总

| 优先级 | 功能 | 理由 |
|--------|------|------|
| **P0** | 踢出成员 | 基础秩序维护，高频需求 |
| **P0** | 禁言成员 | 基础秩序维护 |
| **P0** | 房间信息编辑 | 基础管理必需 |
| **P0** | 消息删除 | 内容安全基线 |
| **P0** | Agent 白名单 & 速率限制 | AI 群聊特有安全需求 |
| **P1** | 消息置顶/公告 | 提升运营效率 |
| **P1** | 平台用户管理 | 平台治理 |
| **P1** | 全局房间监控 | 平台治理 |
| **P1** | 全局插件封禁 | AI 安全治理 |
| **P1** | 审计日志 | 合规追溯 |
| **P1** | 管理 UI | 降低操作门槛 |
| **P2** | 角色变更 | 可通过临时踢出再邀请绕过 |
| **P2** | 举报系统 | 依赖人工处理流程成熟度 |
| **P2** | 访客角色（只读） | 非核心场景 |

---

## 5. 数据模型变更

### 5.1 User 表变更

```prisma
model User {
  // 新增字段
  systemRole  String   @default("user")   // user | superadmin
  isBanned    Boolean  @default(false)
  bannedAt    DateTime?
  bannedBy    String?   // superadmin userId
}
```

### 5.2 RoomMember 表变更

```prisma
model RoomMember {
  // role 枚举扩展：member | moderator | room_admin
  // 新增字段
  mutedUntil  DateTime?  // null = 未禁言，具体时间 = 禁言到期，特殊值标识永久
  mutedBy     String?    // 操作者 userId
  kickedAt    DateTime?  // 记录历史，软删除时填入
}
```

### 5.3 Room 表变更

```prisma
model Room {
  // 新增字段
  isPublic        Boolean  @default(true)   // 公开可搜索
  announcementId  String?  // 当前置顶消息 ID
  agentRateLimit  Int      @default(10)     // 每分钟 Agent 最大消息数
}
```

### 5.4 Message 表变更

```prisma
model Message {
  // 新增字段
  deletedAt  DateTime?   // 软删除
  deletedBy  String?     // 操作者 userId
  isPinned   Boolean     @default(false)
}
```

### 5.5 新增 RoomAgentPolicy 表

```prisma
model RoomAgentPolicy {
  id         String   @id @default(uuid())
  roomId     String
  agentId    String   // pluginId 或 platform agentId
  agentType  String   // platform_agent | user_agent
  status     String   @default("pending")  // pending | approved | rejected
  approvedBy String?
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
  room       Room     @relation(fields: [roomId], references: [id])

  @@unique([roomId, agentId])
  @@index([roomId, status])
}
```

### 5.6 新增 AdminAuditLog 表

```prisma
model AdminAuditLog {
  id          String   @id @default(uuid())
  operatorId  String   // 操作者 userId
  action      String   // KICK_MEMBER | MUTE_MEMBER | DELETE_MESSAGE | APPROVE_AGENT | BAN_USER | CLOSE_ROOM | BAN_PLUGIN | ...
  targetType  String   // user | room | message | agent | plugin
  targetId    String
  roomId      String?  // 房间级操作时填入
  reason      String?
  meta        Json?    // 附加上下文（如禁言时长）
  createdAt   DateTime @default(now())

  @@index([operatorId, createdAt])
  @@index([targetType, targetId])
}
```

---

## 6. API 变更概要

### 新增接口

| 方法 | 路径 | 权限 | 说明 |
|------|------|------|------|
| PATCH | `/rooms/:roomId` | room_admin+ | 编辑房间信息 |
| DELETE | `/rooms/:roomId/members/:userId` | room_admin+ | 踢出成员 |
| PATCH | `/rooms/:roomId/members/:userId` | moderator+ | 禁言/修改成员 |
| PATCH | `/rooms/:roomId/members/:userId/role` | room_admin+ | 变更角色 |
| DELETE | `/rooms/:roomId/messages/:messageId` | moderator+ | 删除消息 |
| POST | `/rooms/:roomId/announcements` | moderator+ | 设置公告 |
| GET | `/rooms/:roomId/agents` | room_admin+ | 查看 Agent 列表 |
| POST | `/rooms/:roomId/agents/:agentId/approve` | room_admin+ | 审批 Agent |
| POST | `/rooms/:roomId/agents/:agentId/reject` | room_admin+ | 拒绝 Agent |
| GET | `/admin/users` | superadmin | 用户列表 |
| PATCH | `/admin/users/:userId` | superadmin | 封禁/修改用户 |
| GET | `/admin/rooms` | superadmin | 全局房间列表 |
| PATCH | `/admin/rooms/:roomId` | superadmin | 关闭房间 |
| GET | `/admin/plugins` | superadmin | 插件列表 |
| PATCH | `/admin/plugins/:pluginId` | superadmin | 封禁插件 |
| GET | `/admin/audit-logs` | superadmin | 审计日志 |

### 修改接口

| 方法 | 路径 | 变更 |
|------|------|------|
| POST | `/ws send_message` | 发送前检查禁言状态 |
| POST | `/bridge/poll/v2` | 检查 Agent 白名单状态 |
| POST | `/bridge/reply` | 检查 Agent 速率限制 |
| POST | `/bridge/register` | 触发 Agent 审批流（user_agent 类型） |

---

## 7. 安全与约束

1. **权限验证中间件**：所有管理接口需在 Fastify preHandler 中校验角色
2. **禁止越权**：room_admin 不能操作其他房间；superadmin 标记仅限平台级接口
3. **软删除**：消息不做物理删除，保留审计链
4. **JWT 黑名单**：封禁用户时将 jti 写入 Redis，实现即时失效
5. **操作原子性**：踢出/禁言操作需在同一事务中更新 DB 并推送 WebSocket 事件
6. **Agent 隔离**：User Agent 的 Bridge 请求须经白名单检查，拒绝后不写入任何消息记录

---

## 8. 依赖与风险

| 风险 | 影响 | 缓解方案 |
|------|------|---------|
| WebSocket 强制断开机制未实现 | 踢出/封禁后成员仍可在线 | 需在 ws.registry 中增加 forceDisconnect 方法 |
| Redis 黑名单未设 TTL | 内存泄漏 | JWT TTL 与黑名单 TTL 保持一致 |
| Agent 速率限制跨进程不同步 | 多实例部署时限制失效 | 使用 Redis 计数器实现分布式限流 |
| 审批流缺乏异步通知 | room_admin 不知道有新 Agent 待审批 | Bridge register 成功后发 WebSocket 事件给房间 admin |
