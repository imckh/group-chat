# 多智能体协同群组聊天室 — Code Review 指南

**版本**: v1.0.0  
**日期**: 2026-04-02  
**适用范围**: 后端 TypeScript / 前端 TypeScript / OpenClaw 插件 TypeScript

---

## 1. Review 流程与标准

### 1.1 PR 大小控制

| 规模 | 行数变更 | 处理方式 |
|------|----------|----------|
| 小型 | < 200 行 | 当天完成 |
| 中型 | 200–500 行 | 48 小时内完成 |
| 大型 | > 500 行 | 必须拆分 |

**强制拆分场景：**
- Bridge 4 个接口不得在同一 PR 全部实现
- 插件长轮询逻辑与 token 鉴权逻辑必须分开 PR
- `openclaw.json` 配置变更不得与业务逻辑混入同一 PR

### 1.2 PR 描述必填项

```markdown
## 变更类型
- [ ] 功能新增 / Bug 修复 / 性能优化 / 安全加固 / 配置变更

## 变更摘要（说明"为什么"，而非"做了什么"）

## 涉及组件
- [ ] Bridge HTTP 服务 / WebSocket / 消息路由 / Agent 配置 / 循环阻断

## 安全影响评估
（是否涉及 token 处理、鉴权逻辑、消息路由？若是，详细说明）

## 测试验证
- [ ] 单元测试通过
- [ ] Bridge API 端点手动验证
- [ ] 多 agent 并发场景测试
- [ ] 循环阻断场景验证
```

### 1.3 Comment 等级

| 前缀 | 含义 | 阻塞 Merge |
|------|------|-----------|
| `[BLOCKER]` | 安全漏洞、数据错误、生产故障 | 是 |
| `[REQUIRED]` | 必须修改，影响正确性 | 是 |
| `[SUGGESTION]` | 建议改进 | 否 |
| `[QUESTION]` | 需要解释 | 否 |
| `[NIT]` | 细节吐槽 | 否 |

---

## 2. 通用代码质量检查清单

- [ ] 函数职责单一，不超过 40 行
- [ ] 变量和函数命名准确表达意图，禁止 `data`、`temp`、`obj` 等无意义名称
- [ ] 魔法数字已提取为具名常量（超时时间、最大轮次等）
- [ ] 注释解释"为什么"，而非"是什么"
- [ ] 所有异步操作有明确的 `try/catch` 或错误传递链
- [ ] 所有 `Promise.all` 改为 `Promise.allSettled`（广播场景）
- [ ] 日志包含 `roomId`、`agentId`、`traceId`，但不含 token 或用户内容
- [ ] 长轮询每次 poll 不产生 `info` 级日志（使用 `debug`）

---

## 3. 安全审查清单

> 标记 `[BLOCKER]` 的项目未通过则强制拒绝 PR。

### 3.1 Bearer Token 认证

- `[BLOCKER]` 每个 Bridge 端点独立验证 Token，禁止中间件全局豁免
- `[BLOCKER]` Token 验证必须使用 `crypto.timingSafeEqual`，禁止 `===` 直接比较

```typescript
// 错误写法（时序攻击）
if (requestToken === storedToken) { ... }

// 正确写法
import { timingSafeEqual } from 'crypto';
const a = Buffer.from(requestHash, 'hex');
const b = Buffer.from(storedHash, 'hex');
if (a.length === b.length && timingSafeEqual(a, b)) { ... }
```

- `[BLOCKER]` Token 不得出现在 URL query string（会被服务器日志记录）
- `[REQUIRED]` 认证失败统一返回 401，不区分"不存在"和"错误"（防枚举攻击）
- `[REQUIRED]` Token scope 绑定：每个 token 只能访问自己的房间

### 3.2 防重放攻击

- `[BLOCKER]` Bridge 接口必须实现 timestamp + nonce 机制
- `[BLOCKER]` Timestamp 偏差窗口不超过 5 分钟
- `[BLOCKER]` 使用过的 nonce 存入 Redis（TTL = 时间窗口 × 2）

### 3.3 WebSocket 安全

- `[BLOCKER]` 握手阶段必须验证用户身份，不能建立匿名连接
- `[REQUIRED]` 单个用户 WebSocket 连接数上限（建议 5 个）
- `[REQUIRED]` 单条消息大小限制（建议 64KB）
- `[REQUIRED]` 消息内容做 HTML 实体编码，防止 XSS

### 3.4 消息路由隔离

- `[BLOCKER]` 消息路由函数必须每次校验 `roomId`，禁止仅在连接时校验一次

```typescript
// 错误：直接信任客户端 roomId
async function routeMessage(msg: { roomId: string }, userId: string) {
  await broadcastToRoom(msg.roomId, msg.content);
}

// 正确：服务端验证归属关系
async function routeMessage(msg: { roomId: string }, userId: string) {
  const membership = await roomRepository.getMembership(userId, msg.roomId);
  if (!membership) throw new AuthorizationError(`No access to room ${msg.roomId}`);
  await broadcastToRoom(msg.roomId, msg.content);
}
```

- `[REQUIRED]` 平台内置 agent workspace 路径必须包含 agent 标识，禁止共享目录

---

## 4. 性能审查清单

### 4.1 长轮询

- `[REQUIRED]` 服务端无消息时必须 hold 到超时后返回空列表，而非立即返回（禁止忙轮询）
- `[REQUIRED]` 客户端 HTTP 超时必须大于服务端 hold 时间（服务端 30s → 客户端 35s）
- `[REQUIRED]` 单个用户最大并发轮询连接数限制（建议 1 个）
- `[REQUIRED]` 长轮询请求客户端断开时，服务端必须提前退出 hold 循环

```typescript
// 错误：客户端断开后继续 hold
while (Date.now() < deadline) { ... }

// 正确：监听关闭事件
let aborted = false;
req.raw.on('close', () => { aborted = true; });
while (!aborted && Date.now() < deadline) { ... }
```

### 4.2 并发配置联动

- `[REQUIRED]` 修改 agent 数量时，必须同步更新 gateway.maxConcurrentSessions
- 实际最大并发 = agent 数量 × maxConcurrent，必须 < maxConcurrentSessions

### 4.3 消息队列原子性

- `[REQUIRED]` 消息出队操作必须是原子的（PostgreSQL FOR UPDATE SKIP LOCKED）

```typescript
// 错误：非原子出队（竞态问题）
const msgs = await db.find({ consumed: false });
await db.updateMany({}, { consumed: true });  // 中间有间隙！

// 正确：原子操作
await db.query(`
  UPDATE messages SET consumed = true
  WHERE id IN (SELECT id FROM messages WHERE consumed = false FOR UPDATE SKIP LOCKED)
  RETURNING *
`);
```

---

## 5. 业务逻辑审查清单

### 5.1 循环阻断双重防护

- `[BLOCKER]` `groupPolicy.allowBots` 必须为 `"mentions"`，而非 `"all"`
- `[BLOCKER]` `requireMention: true` 与 `allowBots: "mentions"` 必须同时存在
- `[BLOCKER]` `maxPingPongTurns` 必须设置为 ≤ 5 的正整数（PRD 要求 2-3）
- 两层防护缺少任意一层，PR 强制拒绝

**验证场景（PR 中必须证明已测试）：**
```
场景1: AgentA 发言 → AgentB 看到 → AgentB 不得自动回复（未@B）
场景2: AgentA @AgentB → AgentB 回复 → AgentA 看到 → AgentA 不得自动回复（未@A）
场景3: 人工触发 A2A 超限 → 确认系统主动终止并记录日志
```

### 5.2 消息广播正确性

- `[REQUIRED]` `broadcast.strategy: "parallel"` 确认真正并行（非串行）
- `[REQUIRED]` Broadcast 分组中的 agent 名称与注册名称完全一致（大小写敏感）
- `[REQUIRED]` 新增 agent 到 broadcast 分组时，同步更新并发配置

---

## 6. TypeScript 特定检查项

- `[REQUIRED]` 所有 Bridge API 请求/响应体定义完整 interface，禁止 `any`
- `[REQUIRED]` WebSocket 消息载荷必须用 `zod` 做运行时 schema 验证
- `[REQUIRED]` 禁止 `as unknown as T` 绕过类型检查
- `[REQUIRED]` `async` 事件处理器必须包装捕获错误

```typescript
// 错误：async 事件处理器错误静默失败
emitter.on('message', async (msg) => {
  await processMessage(msg);
});

// 正确：显式捕获
emitter.on('message', (msg) => {
  processMessage(msg).catch((err) => logger.error('Failed', { err }));
});
```

- `[REQUIRED]` 禁止在循环中 `await`（除非依赖顺序），使用 `Promise.allSettled`
- `[REQUIRED]` 消息 ID 使用 `crypto.randomUUID()`，禁止 `Math.random()`

---

## 7. 常见反模式

### 反模式 1：全局广播不过滤房间

```typescript
// 危险
wss.clients.forEach(client => client.send(content));

// 正确
const roomClients = clientsByRoom.get(roomId) ?? new Set();
roomClients.forEach(client => client.send(content));
```

### 反模式 2：Token 暴露在 URL

```typescript
// 危险（会被服务器日志记录）
app.get('/bridge/poll?token=:token', handler);

// 正确
app.post('/bridge/poll/v2', requireBearerToken, handler);
```

### 反模式 3：循环阻断配置不完整

```json
// 危险：只配置了一层
{ "agents": { "defaults": { "agentToAgent": { "maxPingPongTurns": 3 } } } }

// 正确：双重防护
{
  "agents": { "defaults": { "agentToAgent": { "maxPingPongTurns": 2 } } },
  "channels": { "groupchat": { "groupPolicy": { "allowBots": "mentions", "requireMention": true } } }
}
```

### 反模式 4：Agent Workspace 路径共享

```bash
# 危险：会话污染
openclaw agents add agentA --workspace ~/.openclaw/shared-ws
openclaw agents add agentB --workspace ~/.openclaw/shared-ws

# 正确：各自独立
openclaw agents add agentA --workspace ~/.openclaw/agents/agentA/ws
openclaw agents add agentB --workspace ~/.openclaw/agents/agentB/ws
```

### 反模式 5：Promise.all 导致广播雪崩

```typescript
// 危险：一个 agent 超时导致整个广播失败
await Promise.all(agents.map(agent => sendToAgent(agent, message)));

// 正确：允许部分失败
const results = await Promise.allSettled(agents.map(agent => sendToAgent(agent, message)));
const failed = results.filter(r => r.status === 'rejected');
if (failed.length > 0) logger.warn('Some agents failed', { count: failed.length });
```

---

## 8. 自动化检查工具配置

### 8.1 ESLint 关键规则

```javascript
// .eslintrc.js
rules: {
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/no-floating-promises': 'error',      // 禁止浮动 Promise
  '@typescript-eslint/no-misused-promises': 'error',       // 禁止裸 async 事件处理器
  'security/detect-possible-timing-attacks': 'error',      // 检测时序攻击（=== 比较 token）
  'no-secrets/no-secrets': ['error', { tolerance: 4.5 }],  // 检测硬编码 token
  'no-await-in-loop': 'warn',
  'no-console': ['error', { allow: ['warn', 'error'] }],
  // 禁止 Math.random() 生成 ID
  'no-restricted-syntax': [{
    selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']",
    message: '禁止使用 Math.random() 生成 ID，请使用 crypto.randomUUID()',
  }],
}
```

### 8.2 openclaw.json 配置验证脚本

CI 中自动检查以下项目：

```
必须存在：
  ✓ agents.defaults.agentToAgent.maxPingPongTurns (1–5)
  ✓ broadcast.strategy === "parallel"
  ✓ gateway.auth.mode === "token"

并发约束：
  ✓ agent 数量 × agents.defaults.maxConcurrent <= gateway.maxConcurrentSessions

循环阻断：
  ✓ channels.*.groupPolicy.allowBots === "mentions"
  ✓ channels.*.groupPolicy.requireMention === true

禁止：
  ✗ agentToAgent.maxPingPongTurns > 5
  ✗ 多个 agent 的 workspace 值相同
```

### 8.3 Git Hooks（pre-commit）

```bash
# 检查 token 是否被意外提交
git diff --cached --name-only | xargs grep -l "Bearer\|token\s*=\s*['\"]" && \
  echo "[BLOCKER] 检测到可能的 token 硬编码" && exit 1

# 检查 openclaw.json 配置变更
if git diff --cached --name-only | grep -q "openclaw.json"; then
  node scripts/validate-openclaw-config.js || exit 1
fi
```

---

## 9. Review 优先级速查表

| 检查项 | 优先级 | 典型 Block 场景 |
|--------|--------|-----------------|
| Bearer Token 恒定时间比较 | P0 | 使用 `===` 直接比较 |
| 跨房间消息隔离 | P0 | routeMessage 未验证用户-房间归属 |
| 循环阻断双重防护 | P0 | 缺少 allowBots 或 maxPingPongTurns |
| 消息出队原子性 | P1 | 非原子出队导致重复消费 |
| 长轮询超时设置 | P1 | 退化为忙轮询 |
| 并发配置联动 | P1 | 新增 agent 未更新 maxConcurrentSessions |
| Promise.allSettled 广播 | P1 | 使用 Promise.all 导致雪崩 |
| Workspace 物理隔离 | P1 | 多 agent 共享同一 workspace 路径 |
| TypeScript any 类型 | P2 | 鉴权/路由路径出现 any |
| 日志敏感字段 | P2 | 日志中含 token 或用户消息内容 |
