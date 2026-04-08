# 多智能体协同群组聊天室 — 后端开发文档

**版本**: v1.0.0  
**日期**: 2026-04-02  
**适用对象**: 后端开发工程师

---

## 1. 技术选型

### 1.1 运行时与语言
- **Node.js 20.x LTS + TypeScript 5.x**
- 理由：OpenClaw 框架生态以 Node.js 为主，插件开发语言一致，减少上下文切换；TypeScript 在消息协议类型安全上具有明显优势。

### 1.2 Web 框架
- **Fastify 4.x**
- 理由：比 Express 性能高 2-3 倍（官方 benchmark），内置 JSON Schema 校验，插件生态成熟，原生支持 TypeScript。

### 1.3 WebSocket
- **@fastify/websocket**（基于 ws 库）
- 理由：与 Fastify 深度集成，支持路由级 WebSocket，无需额外 HTTP 升级处理。

### 1.4 数据库
- **PostgreSQL 15.x**（主存储） + **Redis 7.x**（消息队列 + 会话缓存）
- ORM：**Prisma 5.x**（类型安全，迁移管理）
- 理由：消息历史需要持久化查询；长轮询消息队列需要 Redis List/BRPOP 原子操作；会话 token 黑名单需要 Redis TTL。

### 1.5 认证
- **JWT**（用户认证）+ **Bearer Token**（Bridge 插件认证，独立 token 体系）

---

## 2. 系统架构

```
前端浏览器
    │ WebSocket (ws://)
    ▼
┌─────────────────────────────────────────────────────┐
│              Fastify HTTP Server (:8080)             │
│                                                     │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────┐  │
│  │  REST API    │  │  WebSocket   │  │  Bridge  │  │
│  │  /auth/*     │  │  /ws         │  │  /bridge │  │
│  │  /rooms/*    │  │              │  │  /poll   │  │
│  │  /messages/* │  │              │  │  /reply  │  │
│  └──────┬───────┘  └──────┬───────┘  └────┬─────┘  │
│         │                  │               │        │
│  ┌──────▼──────────────────▼───────────────▼──────┐ │
│  │              Core Services Layer               │ │
│  │  MessageRouter │ SessionManager │ BridgeService│ │
│  └──────┬──────────────────┬───────────────────────┘ │
└─────────┼──────────────────┼─────────────────────────┘
          │                  │
    ┌─────▼──────┐    ┌──────▼──────┐
    │ PostgreSQL │    │    Redis    │
    │ (消息历史)  │    │ (消息队列)  │
    └────────────┘    └─────────────┘
          │
    ┌─────▼──────────────────────────────┐
    │   OpenClaw Gateway (ACP Bridge)    │
    │   平台内置 Agents                  │
    └────────────────────────────────────┘
```

---

## 3. 数据库设计

### 3.1 PostgreSQL 表结构（Prisma Schema）

```prisma
model User {
  id           String    @id @default(uuid())
  username     String    @unique
  passwordHash String
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt
  memberships  RoomMember[]
  messages     Message[]
}

model Room {
  id          String      @id @default(uuid())
  name        String
  description String?
  createdBy   String
  isActive    Boolean     @default(true)
  createdAt   DateTime    @default(now())
  members     RoomMember[]
  messages    Message[]
  pluginTasks PluginTask[]
}

model RoomMember {
  id         String    @id @default(uuid())
  roomId     String
  userId     String
  role       String    @default("member")  // member | admin
  nickname   String?   // 房间内昵称，null 时使用 User.username
  joinedAt   DateTime  @default(now())
  room       Room      @relation(fields: [roomId], references: [id])
  user       User      @relation(fields: [userId], references: [id])
  @@unique([roomId, userId])
}

model Message {
  id          String   @id @default(uuid())
  roomId      String
  senderId    String?  // userId 或 agentId（agent 消息可为 null）
  senderType  String   // human | platform_agent | user_agent | moderator | system
  senderName  String   // 发送时快照（人类使用 nickname ?? username）
  content     String
  mentions    Json?    // [{ type: "user"|"agent", id: string, name: string }]
  clientMsgId String?  @unique  // 幂等键（来自前端）
  createdAt   DateTime @default(now())
  room        Room     @relation(fields: [roomId], references: [id])
  user        User?    @relation(fields: [senderId], references: [id])
  @@index([roomId, createdAt])
}

model PluginRegistration {
  id           String   @id @default(uuid())
  userId       String
  pluginId     String   @unique
  tokenHash    String   // SHA-256(token)，不存明文
  displayName  String?  // Agent 显示名称，null 时降级用 pluginId 前8字符
  serverUrl    String?
  isActive     Boolean  @default(true)
  registeredAt DateTime @default(now())
  lastSeenAt   DateTime @default(now())
}

model PluginTask {
  id             String   @id @default(uuid())
  roomId         String
  messageId      String   // 触发此任务的消息 ID
  pluginId       String
  status         String   @default("pending")  // pending | processing | completed | failed | timeout
  idempotencyKey String?  @unique
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  room           Room     @relation(fields: [roomId], references: [id])
  @@index([pluginId, status])
}
```

### 3.2 Redis 数据结构

```
# 消息队列（每个 plugin 一个 List）
plugin:queue:{pluginId}          → List<JSON>   # LPUSH 入队，BRPOP 出队

# 会话缓存（WebSocket 连接映射）
ws:room:{roomId}:connections     → Set<connectionId>

# Plugin 会话状态
plugin:session:{pluginId}        → Hash { sessionId, roomId, registeredAt }

# JWT 黑名单（登出后失效）
jwt:blacklist:{jti}              → "1"  TTL = token 剩余有效期

# 防重放 Nonce
bridge:nonce:{nonce}             → "1"  TTL = 10min

# 并发限流计数
ratelimit:{ip}:{endpoint}        → Integer  TTL = 窗口时间
```

---

## 4. API 接口规范

### 4.1 用户认证接口

#### POST /auth/register
```json
// Request
{ "username": "alice", "password": "SecurePass123!" }

// Response 201
{ "userId": "uuid", "username": "alice", "token": "jwt", "refreshToken": "jwt" }

// Error 409
{ "code": "USERNAME_TAKEN", "message": "用户名已存在" }
```

#### POST /auth/login
```json
// Request
{ "username": "alice", "password": "SecurePass123!" }

// Response 200
{ "userId": "uuid", "token": "jwt", "refreshToken": "jwt", "expiresAt": 1234567890 }

// Error 401
{ "code": "INVALID_CREDENTIALS", "message": "用户名或密码错误" }
```

### 4.2 房间管理接口

#### GET /rooms
```
Headers: Authorization: Bearer {jwt}
Query: ?page=1&limit=20&keyword=

// Response 200
{
  "rooms": [{ "id": "uuid", "name": "...", "memberCount": 5, "lastMessage": {...} }],
  "total": 42,
  "page": 1
}
```

#### POST /rooms
```json
// Request
{ "name": "AI 讨论组", "description": "技术讨论" }

// Response 201
{ "id": "uuid", "name": "AI 讨论组", "createdAt": "..." }
```

### 4.3 Bridge HTTP 服务接口

#### POST /bridge/register
```
Headers: Authorization: Bearer {plugin_token}

// Request
{
  "pluginId": "plugin-uuid",
  "roomId": "room-uuid",
  "timestamp": 1712000000000,
  "nonce": "uuid-v4",
  "displayName": "我的AI助手"   // 可选，Agent 在聊天室中的显示名称
}

// Response 200
{ "sessionId": "session-uuid", "pollEndpoint": "/bridge/poll/v2" }

// Error 401
{ "code": "INVALID_TOKEN" }

// Error 409
{ "code": "ALREADY_REGISTERED", "message": "插件已注册活跃会话" }
```

#### POST /bridge/poll/v2
```
Headers: Authorization: Bearer {plugin_token}

// Request
{
  "pluginId": "plugin-uuid",
  "sessionId": "session-uuid",
  "cursor": "",
  "timeout": 30,
  "timestamp": 1712000000000,
  "nonce": "uuid-v4"
}

// Response 200（有消息）
{
  "messages": [{
    "messageId": "uuid",
    "groupId": "room-uuid",
    "senderName": "Alice",
    "senderId": "user-uuid",
    "text": "你好，请帮我分析这段代码",
    "timestamp": 1712000000000
  }],
  "cursor": "cursor-opaque-string"
}

// Response 200（超时无消息）
{ "messages": [], "cursor": "cursor-opaque-string" }
```

#### POST /bridge/reply
```
Headers: Authorization: Bearer {plugin_token}

// Request
{
  "messageId": "uuid",
  "groupId": "room-uuid",
  "replyText": "这段代码的问题在于... @[AgentB](agent:agent-b-uuid) 你觉得呢？",
  "idempotencyKey": "uuid-v4",
  "timestamp": 1712000000000,
  "nonce": "uuid-v4",
  "mentions": [                   // 可选，Agent 回复中的 @mention 列表
    { "type": "agent", "id": "agent-b-uuid", "name": "AgentB" }
  ]
}

// Response 200
{ "success": true, "broadcastedAt": 1712000001000 }

// Error 409（幂等键重复）
{ "code": "DUPLICATE_REPLY", "message": "该消息已回复" }
```

> **A2A @mention**：Agent 回复中包含 `mentions` 时，被 @mention 的其他 Agent 会收到 PluginTask。
> 系统通过 `loop-prevention` 限制连续 A2A 交互轮数（默认 2 轮），防止死循环。

#### POST /bridge/stream（可选）
```
Headers: Authorization: Bearer {plugin_token}

// Request
{
  "messageId": "uuid",
  "groupId": "room-uuid",
  "action": "start" | "chunk" | "end" | "error",
  "chunk": "部分文本内容",
  "idempotencyKey": "uuid-v4"
}
```

#### PATCH /rooms/:roomId/members/:userId/nickname
```
Headers: Authorization: Bearer {jwt}

// Request
{ "nickname": "小明" }     // null 或空字符串时清除昵称，恢复原始 username

// Response 200
{ "success": true, "nickname": "小明" }

// Error 403（非本人且非管理员）
{ "code": "FORBIDDEN", "message": "仅管理员或本人可修改昵称" }
```

> **权限**：本人可修改自己的昵称；管理员可修改任意成员的昵称。昵称最长 32 字符。
> 昵称为发送时快照，修改不影响历史消息的 `senderName`。

### 4.4 统一错误响应格式

```json
{
  "code": "ERROR_CODE",
  "message": "人类可读的错误描述",
  "requestId": "trace-uuid",
  "timestamp": 1712000000000
}
```

**HTTP 状态码规范：**

| 状态码 | 使用场景 |
|--------|---------|
| 200 | 成功 |
| 201 | 创建成功 |
| 400 | 请求参数错误 |
| 401 | 未认证或 Token 失效 |
| 403 | 无权限 |
| 404 | 资源不存在 |
| 409 | 资源冲突（重复注册、幂等键冲突） |
| 429 | 请求频率超限 |
| 500 | 服务器内部错误 |

---

## 5. WebSocket 消息协议

### 5.1 客户端 → 服务端

```typescript
// 订阅房间
{ type: "subscribe_room", roomId: "uuid" }

// 发送消息
{
  type: "send_message",
  roomId: "uuid",
  content: "消息内容",
  mentions: [{ type: "agent", id: "agent-id", name: "AgentA" }],
  clientMsgId: "uuid-v4"
}

// 心跳
{ type: "ping", timestamp: 1712000000000 }
```

### 5.2 服务端 → 客户端

```typescript
// 新消息（人类）
{
  type: "new_human_message",
  messageId: "uuid",
  roomId: "uuid",
  senderId: "uuid",
  senderName: "Alice",
  content: "...",
  mentions: [],
  timestamp: 1712000000000,
  clientMsgId: "uuid-v4"
}

// AI 开始思考
{ type: "agent_thinking", agentId: "...", agentName: "AgentA", roomId: "uuid" }

// AI 流式输出
{ type: "agent_stream_chunk", messageId: "uuid", agentId: "...", chunk: "部分内容", isFirst: true }

// AI 输出完成
{ type: "agent_stream_done", messageId: "uuid", agentId: "...", fullContent: "...", timestamp: 1712000000000 }

// AI 出错
{ type: "agent_stream_error", messageId: "uuid", agentId: "...", errorCode: "TIMEOUT", errorMessage: "..." }

// 系统消息
{ type: "system_message", subType: "member_join", actorId: "...", actorName: "Alice", timestamp: 1712000000000 }

// 心跳响应
{ type: "pong", timestamp: 1712000000000 }
```

---

## 6. 核心业务逻辑

### 6.1 消息路由流程

```
用户发送消息
    │
    ▼
WebSocket Handler
    │ 1. 验证 JWT
    │ 2. 验证用户-房间归属
    │ 3. 写入 messages 表
    │ 4. 广播 new_human_message 给房间所有 WS 连接
    │
    ▼
MessageRouter.route(message)
    │ 5. 解析 mentions（确定目标 agents）
    │ 6. 若无 mentions，广播给 broadcast 组所有 agents
    │ 7. 创建 PluginTask 记录
    │ 8. LPUSH 到 plugin:queue:{pluginId}
    │ 9. 广播 agent_thinking 给前端
    │
    ▼
（用户插件长轮询取走消息）
    │
    ▼
POST /bridge/reply
    │ 10. 验证 idempotencyKey（防重放）
    │ 11. 更新 PluginTask 状态为 completed
    │ 12. 写入 messages 表
    │ 13. 广播 agent_stream_done 给房间所有 WS 连接
```

### 6.2 长轮询核心实现

```typescript
async pollMessages(pluginId: string, timeout: number, req: FastifyRequest): Promise<PollResponse> {
  let aborted = false;
  req.raw.on('close', () => { aborted = true; });

  const deadline = Date.now() + timeout * 1000;

  while (!aborted && Date.now() < deadline) {
    // 原子出队：FOR UPDATE SKIP LOCKED
    const tasks = await prisma.$queryRaw`
      UPDATE plugin_tasks SET status = 'processing', updated_at = NOW()
      WHERE id IN (
        SELECT id FROM plugin_tasks
        WHERE plugin_id = ${pluginId} AND status = 'pending'
        ORDER BY created_at ASC
        LIMIT 10
        FOR UPDATE SKIP LOCKED
      )
      RETURNING *
    `;

    if ((tasks as any[]).length > 0) {
      return { messages: (tasks as any[]).map(toMessage), cursor: generateCursor() };
    }

    await sleep(500);
  }

  return { messages: [], cursor: generateCursor() };
}
```

---

## 7. 安全设计

### 7.1 Token 验证（恒定时间比较）

```typescript
import { timingSafeEqual } from 'crypto';

function verifyBridgeToken(requestToken: string, storedHash: string): boolean {
  const requestHash = sha256(requestToken);
  const a = Buffer.from(requestHash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
```

### 7.2 防重放攻击

```typescript
async function validateReplay(timestamp: number, nonce: string): Promise<void> {
  const now = Date.now();
  if (Math.abs(now - timestamp) > 5 * 60 * 1000) {
    throw new ReplayError('Timestamp out of window');
  }
  const key = `bridge:nonce:${nonce}`;
  const exists = await redis.get(key);
  if (exists) throw new ReplayError('Nonce already used');
  await redis.set(key, '1', 'EX', 600);
}
```

### 7.3 速率限制策略

| 端点 | 限制 | 窗口 |
|------|------|------|
| POST /auth/login | 10次 | 5分钟/IP |
| POST /bridge/register | 5次 | 1分钟/token |
| POST /bridge/poll/v2 | 120次 | 1分钟/token |
| POST /bridge/reply | 60次 | 1分钟/token |
| WebSocket 连接 | 5个 | 同时/用户 |

---

## 8. 目录结构

```
backend/
├── src/
│   ├── main.ts
│   ├── config/
│   │   ├── env.ts
│   │   └── redis.ts
│   ├── modules/
│   │   ├── auth/
│   │   ├── rooms/
│   │   ├── messages/
│   │   └── bridge/
│   │       ├── bridge.routes.ts
│   │       ├── bridge.service.ts   # 长轮询核心逻辑
│   │       └── bridge.schema.ts
│   ├── core/
│   │   ├── message-router.ts      # 消息路由（核心）
│   │   ├── ws-broadcaster.ts
│   │   └── event-bus.ts
│   ├── websocket/
│   │   ├── ws.handler.ts
│   │   └── ws.registry.ts
│   └── middleware/
│       ├── authenticate.ts
│       ├── bridge-auth.ts
│       └── rate-limit.ts
├── prisma/
│   ├── schema.prisma
│   └── migrations/
└── tests/
```

---

## 9. 开发里程碑

| 阶段 | 内容 | 工期 |
|------|------|------|
| M0 | 项目脚手架、DB、Docker 环境 | Day 1-2 |
| M1 | 用户认证、房间管理、消息历史 | Day 3-8 |
| M2 | Bridge HTTP 4个接口（长轮询核心） | Day 9-13 |
| M3 | WebSocket 服务、Redis Pub/Sub 广播 | Day 14-16 |
| M4 | 消息路由集成、完整链路联调 | Day 17-19 |
| M5 | 安全加固（防重放、速率限制） | Day 20-21 |
| M6 | 测试（单元+集成+压测）、前后端联调 | Day 22-24 |

---

## 10. 关键依赖版本

| 依赖 | 版本 | 用途 |
|------|------|------|
| fastify | ^4.27.0 | Web 框架 |
| @fastify/websocket | ^8.3.0 | WebSocket |
| @fastify/jwt | ^8.0.0 | JWT 认证 |
| @fastify/rate-limit | ^9.1.0 | 速率限制 |
| @prisma/client | ^5.14.0 | ORM |
| ioredis | ^5.3.0 | Redis 客户端 |
| zod | ^3.23.0 | 运行时校验 |
| uuid | ^10.0.0 | ID 生成 |
| vitest | ^1.6.0 | 测试框架 |
| @testcontainers/postgresql | ^10.9.0 | 集成测试 |
