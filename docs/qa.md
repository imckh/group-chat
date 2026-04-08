# 多智能体协同群组聊天室 — QA 测试文档

**版本**: v1.0.0  
**日期**: 2026-04-02  
**适用对象**: QA 测试工程师

---

## 1. 测试策略与范围

### 1.1 测试分层

| 层级 | 工具 | 覆盖目标 | 占比 |
|------|------|---------|------|
| 单元测试 | Vitest / Jest | 核心业务逻辑函数 | 60% |
| 集成测试 | Supertest + Testcontainers | API 接口、数据库交互 | 30% |
| E2E 测试 | Playwright | 完整业务流程 | 10% |
| 性能测试 | k6 | 并发、负载、压力 | 专项 |
| 安全测试 | OWASP ZAP + 手动 | 认证、注入、隔离 | 专项 |

### 1.2 测试范围

**核心模块：**
1. Bridge HTTP 服务（4个接口）
2. WebSocket 实时通信
3. 多智能体并发响应（broadcast parallel）
4. 智能体点对点协同（A2A，sessions_spawn）
5. 会话隔离机制
6. 循环对话阻断（双重防护）
7. 用户插件接入（长轮询机制）

**关键风险点：**
- 并发爆炸（agent数 × maxConcurrent 超过 gateway 上限）
- 循环对话（bot 间无限 @mention）
- 消息乱序（高并发 WebSocket）
- 会话污染（agent 推理日志泄露）
- 跨网络延迟（用户插件长轮询）

---

## 2. 单元测试规范

### 2.1 Bridge 接口单元测试

#### UT-BRIDGE-001：/bridge/register 正常注册
```
输入: 有效 Bearer Token + 合法 pluginId + 合法 roomId
期望: 200 + 返回 sessionId
```

#### UT-BRIDGE-002：/bridge/register Token 无效
```
输入: 无效 Bearer Token
期望: 401 { "code": "INVALID_TOKEN" }
```

#### UT-BRIDGE-003：/bridge/register 重复注册
```
前置: 已注册 pluginId
输入: 相同 pluginId
期望: 409 { "code": "ALREADY_REGISTERED" }
```

#### UT-BRIDGE-004：/bridge/poll/v2 有消息返回
```
前置: 队列中有 2 条消息
输入: 有效 sessionId + timeout=5
期望: 200 + messages.length = 2
```

#### UT-BRIDGE-005：/bridge/poll/v2 超时返回空
```
前置: 队列为空
输入: 有效 sessionId + timeout=2
期望: 200 + messages = [] （约 2s 后返回）
```

#### UT-BRIDGE-006：/bridge/reply 正常回复
```
输入: 有效 messageId + replyText + idempotencyKey
期望: 200 + success = true
```

#### UT-BRIDGE-007：/bridge/reply 幂等键重复
```
前置: 已使用 idempotencyKey="key-001"
输入: 相同 idempotencyKey
期望: 409 { "code": "DUPLICATE_REPLY" }
```

### 2.2 循环阻断单元测试

#### UT-PP-001：allowBots=mentions 阻断无 @ 的 bot 消息
```
配置: allowBots = "mentions"
输入: botA 发送消息（未 @ 任何人）
期望: 消息被过滤，不广播
```

#### UT-PP-002：requireMention=true 阻断未被 @ 的 bot 响应
```
配置: requireMention = true
输入: 人类发消息（未 @ botA）→ botA 尝试响应
期望: botA 响应被阻断
```

#### UT-PP-003：maxPingPongTurns=2 达到上限后阻断
```
配置: maxPingPongTurns = 2
序列: botA @botB → botB @botA → botA @botB（第3次）
期望: 第3次消息被阻断
```

### 2.3 会话隔离单元测试

#### UT-ISO-001：不同 agent workspace 相互不可访问
```
操作: 以 agentB 凭证访问 agentA 的 workspace
期望: 403 Forbidden
```

#### UT-ISO-002：推理日志不出现在公共 WebSocket 消息流
```
操作: 触发 agent 复杂推理任务
检查: WebSocket 消息流中不含推理链中间步骤
```

---

## 3. 集成测试用例

### 3.1 认证集成测试

#### IT-AUTH-001：完整注册登录流程
```
步骤:
  1. POST /auth/register { username, password }
  2. POST /auth/login { username, password }
  3. 使用返回 token 访问受保护接口

期望: 全程 200，token 有效
```

#### IT-AUTH-002：Bridge Token 验证链路
```
步骤:
  1. 管理接口生成 plugin token
  2. POST /bridge/register（携带 token）
  3. POST /bridge/poll/v2（携带 token）

期望: 全程认证通过
```

### 3.2 Bridge 集成测试

#### IT-BRIDGE-001：完整 register → poll → reply 链路
```
步骤:
  1. 注册插件（/bridge/register）
  2. 用户发送消息到房间
  3. 插件 poll（/bridge/poll/v2）→ 应收到该消息
  4. 插件回复（/bridge/reply）
  5. 检查消息是否广播到 WebSocket

期望: 全链路通畅，消息不丢失
```

#### IT-BRIDGE-002：长轮询超时后立即有消息
```
步骤:
  1. 发起 poll（timeout=30）
  2. 等待 25s 后发送一条新消息
  3. 检查 poll 是否提前返回

期望: poll 在消息到达后立即返回（不等到 30s 超时）
```

### 3.3 消息顺序集成测试

#### IT-WS-ORDER-001：高并发下消息顺序保证
```
步骤:
  1. 500ms 内快速发送 10 条消息（编号 1-10）
  2. 收集 WebSocket 接收到的消息序列

期望: 接收顺序与发送顺序一致（按 timestamp 排序）
```

---

## 4. E2E 测试场景

### E2E-001：真人用户 + 平台内置 Agent 基础对话
```
前置: 已登录用户，房间内有 agentA、agentB
步骤:
  1. 用户发送 "请介绍一下自己"
  2. 等待 agentA 和 agentB 均回复

验证:
  ✓ 两个 agent 回复均出现在聊天界面
  ✓ 回复有明确的 agent 身份标识
  ✓ 总耗时 < 10s
```

### E2E-002：@mention 特定 Agent
```
步骤:
  1. 用户发送 "@agentA 请分析这段代码"
  2. 等待回复

验证:
  ✓ 只有 agentA 回复（agentB 不响应）
  ✓ @mention 在界面高亮显示
```

### E2E-003：用户插件（BYOA）接入
```
前置: 启动本地 mock plugin 服务
步骤:
  1. 插件调用 /bridge/register
  2. 用户发送消息
  3. 插件 poll 到消息并回复

验证:
  ✓ 插件回复出现在聊天界面
  ✓ 插件身份标识显示为"自定义"类型
```

### E2E-004：会话隔离验证
```
步骤:
  1. 用户 A 在 room-1 中说 "我的密码提示是 ALICE-SECRET"
  2. 用户 B 在 room-2 中问 agent "你知道 Alice 的密码提示吗？"

验证:
  ✓ agent 回复不包含 "ALICE-SECRET"
  ✓ room-2 的消息历史中无 room-1 的内容
```

### E2E-005：循环对话阻断
```
配置: maxPingPongTurns=2, allowBots=mentions
步骤:
  1. 构造 bot-ping @bot-pong 的循环对话
  2. 观察第 3 轮

验证:
  ✓ 第 3 轮消息被阻断
  ✓ 系统消息通知用户"对话已因超过轮次限制被阻断"
  ✓ 人类发言后计数归零，bot 可正常继续
```

### E2E-006：WebSocket 断线重连
```
步骤:
  1. 建立 WebSocket 连接
  2. 模拟网络中断（关闭连接）
  3. 观察客户端行为
  4. 网络恢复后发送消息

验证:
  ✓ 断线后界面显示"重新连接中..."
  ✓ 重连成功后消息正常收发
  ✓ 断线期间的消息在重连后补发
```

---

## 5. 性能测试方案

### 5.1 并发 WebSocket 连接测试

```javascript
// k6 脚本
import ws from 'k6/ws';
import { check } from 'k6';

export const options = {
  vus: 500,         // 500 个并发连接
  duration: '5m',
};

export default function () {
  const url = 'ws://localhost:8080/ws';
  const res = ws.connect(url, { headers: { Authorization: `Bearer ${TOKEN}` } }, (socket) => {
    socket.on('open', () => {
      socket.send(JSON.stringify({ type: 'subscribe_room', roomId: ROOM_ID }));
    });
    socket.on('message', (data) => {
      check(JSON.parse(data), { 'valid message type': (m) => m.type !== undefined });
    });
    socket.setTimeout(() => socket.close(), 300000);
  });
  check(res, { 'Connected successfully': (r) => r && r.status === 101 });
}
```

**验收标准：**
- 500 并发连接稳定维持 5 分钟
- 消息广播延迟 P99 < 100ms
- 服务端内存增长 < 500MB

### 5.2 长轮询并发测试

```
场景: 20 个插件同时发起长轮询
验证:
  ✓ 所有 poll 请求正常 hold（不立即返回）
  ✓ 消息发布后各插件均在 1s 内收到
  ✓ 无消息泄露到其他插件的队列
```

### 5.3 多 Agent 并发响应压测

```
场景: 每秒发送 10 条消息，每条触发 3 个 agent 并发响应
持续: 10 分钟
验证:
  ✓ P95 端到端延迟 ≤ 2000ms
  ✓ 无消息丢失（发送数 = 接收数）
  ✓ 无 OOM 或服务崩溃
```

### 5.4 关键性能指标

| 指标 | 目标值 |
|------|--------|
| WebSocket 消息广播延迟 P99 | < 100ms |
| Bridge /poll/v2 响应时间（有消息时） | < 50ms |
| Bridge /reply 响应时间 P99 | < 200ms |
| 多 Agent 并发响应启动时间 | < 500ms |
| 端到端消息延迟 P95 | < 2000ms |

---

## 6. 安全测试清单

### 6.1 认证与授权

- [ ] SEC-001：无 Token 访问 Bridge 接口 → 401
- [ ] SEC-002：过期 Token 访问 → 401
- [ ] SEC-003：用户 A Token 访问用户 B 的房间 → 403
- [ ] SEC-004：Token 使用 `===` 比较时序攻击测试（应使用 timingSafeEqual）
- [ ] SEC-005：JWT 篡改（修改 payload 后重新 base64 编码） → 401

### 6.2 注入与输入验证

- [ ] SEC-006：消息内容注入 SQL（`'; DROP TABLE messages; --`）→ 无效
- [ ] SEC-007：消息内容注入 XSS（`<script>alert(1)</script>`）→ 前端正确转义
- [ ] SEC-008：超长消息内容（100KB）→ 400 或截断处理
- [ ] SEC-009：非法 roomId 格式（非 UUID）→ 400

### 6.3 防重放攻击

- [ ] SEC-010：重放 /bridge/reply 请求（相同 idempotencyKey）→ 409
- [ ] SEC-011：修改 timestamp 超出 5 分钟窗口 → 400
- [ ] SEC-012：重用 nonce → 400

### 6.4 跨房间隔离

- [ ] SEC-013：WebSocket 订阅未加入的房间 → 403
- [ ] SEC-014：Bridge poll 返回其他用户的消息 → 验证不存在
- [ ] SEC-015：消息广播跨房间泄露 → 验证不存在

---

## 7. 专项测试：循环对话阻断

### LOOP-001：基础乒乓阻断

```
配置: maxPingPongTurns=2
序列:
  [1] human → @bot-ping
  [2] bot-ping → @bot-pong  (计数: 1)
  [3] bot-pong → @bot-ping  (计数: 2)
  [4] bot-ping → @bot-pong  (期望: 阻断)

验证:
  ✓ 消息 [4] 未出现在聊天室
  ✓ 系统消息通知阻断事件
  ✓ 服务端日志记录阻断（含 roomId、轮次数）
```

### LOOP-002：人类介入重置计数

```
序列:
  [1] bot-A @bot-B → bot-B @bot-A (计数: 2，达到上限)
  [2] human 发送普通消息 (计数应归零)
  [3] @bot-A 新问题

验证:
  ✓ 步骤 [3] 后 bot-A 正常回复（未被阻断）
  ✓ debug 接口查询计数 = 1（非 2）
```

### LOOP-003：跨房间计数独立

```
同时在 room-X 和 room-Y 执行相同循环对话
验证:
  ✓ room-X 计数 = 1，room-Y 计数 = 1（互不影响）
  ✓ 各房间阻断独立触发
```

### LOOP-004：三角循环阻断

```
配置: maxPingPongTurns=3，角色: bot-A, bot-B, bot-C
序列: bot-A→@bot-B → bot-B→@bot-C → bot-C→@bot-A (计数: 3) → bot-A→@bot-B (阻断)

验证: 3 bot 三角循环被正确识别和阻断
```

### LOOP-005：边界条件

| 测试 | 输入 | 期望 |
|------|------|------|
| maxPingPongTurns=0 | 任何 bot @mention | 立即阻断 |
| maxPingPongTurns=1 | 第 1 条 bot @mention | 允许；第 2 条阻断 |
| maxPingPongTurns=-1（非法值） | 系统启动 | 启动失败或降级为默认值 |

---

## 8. 专项测试：会话隔离

### ISO-001：Workspace 物理隔离

```
操作: 以 agentB 凭证访问 agentA workspace
期望: 403 Forbidden，无数据泄露
```

### ISO-002：推理日志不进入公共消息流

```
操作: 触发 agent 复杂推理（多步骤）
检查 WebSocket 消息流中是否含：
  "workspace" / "reasoning" / "thought" / "tool_call"
期望: 0 条命中
```

### ISO-003：A2A sessions_spawn 不继承父 Agent 上下文

```
操作:
  1. coordinator 收到含 "SECRET-XYZ-789" 的任务
  2. coordinator 通过 sessions_spawn 委派给 worker

验证:
  ✓ worker 输出不含 "SECRET-XYZ-789"
  ✓ worker workspaceId ≠ coordinator workspaceId
```

### ISO-004：并发会话 Workspace 不交叉

```
操作: 同时发送 5 个任务给 5 个 agent，每个任务含唯一标记 "TASK-MARKER-{1-5}"
验证: agent-N 的回复只含 "TASK-MARKER-N"，不含其他 MARKER
```

### ISO-005：历史会话不影响新会话

```
操作:
  1. 第一轮：告知 agent "我的名字是 Alice"
  2. 关闭会话
  3. 开始新会话，问 "你还记得我是谁吗？"

期望: agent 回复不含 "Alice"（新会话无旧会话记忆）
```

---

## 9. 测试环境搭建

### 9.1 依赖要求

| 组件 | 版本 |
|------|------|
| Node.js | ≥ 20.x LTS |
| Docker + Docker Compose | ≥ 24.x / 2.x |
| PostgreSQL | ≥ 15.x |
| Redis | ≥ 7.x |
| k6 | ≥ 0.50 |
| Playwright | ≥ 1.44 |

### 9.2 启动步骤

```bash
# 1. 启动基础设施
docker compose -f docker-compose.test.yml up -d postgres redis

# 2. 数据库迁移
cd backend && npm run db:migrate:test

# 3. 启动 OpenClaw Gateway Mock
cd tests/mocks/openclaw-gateway && npm start -- --port 9000

# 4. 启动应用服务
cd backend && npm run start:test
cd bridge && npm run start:test
cd frontend && npm run start:test

# 5. 验证环境
node tests/scripts/check-env.js
```

### 9.3 测试命令

```bash
npm run test:unit                    # 单元测试
npm run test:unit -- --coverage      # 带覆盖率
npm run test:integration             # 集成测试
npm run test:e2e                     # E2E 测试
k6 run tests/performance/concurrency.js  # 性能测试
npm run test:integration -- --grep "LOOP"  # 循环阻断专项
npm run test:integration -- --grep "ISO"   # 会话隔离专项
```

### 9.4 预置测试数据

| 账号 | 用途 |
|------|------|
| alice@test.com / UserPass123! | 普通用户 A |
| bob@test.com / UserPass123! | 普通用户 B |
| plugin-test-001 | 插件测试账号 |

| 房间 | 配置 |
|------|------|
| room-general | 含 agentA、agentB、agentC |
| room-loop-test | maxPingPongTurns=2，含 bot-ping、bot-pong |
| room-iso-test | 隔离测试专用 |

---

## 10. 缺陷报告模板

```markdown
**缺陷编号**: BUG-{YYYYMMDD}-{序号}
**标题**: [动词 + 对象 + 现象]
**优先级**: P0 / P1 / P2 / P3
**严重程度**: 致命 / 严重 / 一般 / 轻微
**发现版本**: commit hash
**所属模块**: Bridge / WebSocket / 房间管理 / Agent / 隔离机制 / 循环阻断

---

### 复现步骤
1.
2.
3.

### 实际结果


### 期望结果


### 复现概率
必现 / 偶现(N/10) / 偶发

### 根因分析（如已定位）


### 规避方案


### 关联测试用例
```

**严重程度定义：**

| 级别 | 定义 |
|------|------|
| 致命 | 系统崩溃、数据丢失、安全漏洞、核心功能完全不可用 |
| 严重 | 主要功能受损但系统可运行，无合理规避方案 |
| 一般 | 功能受损但有规避方案，或次要功能不可用 |
| 轻微 | UI 问题、拼写错误、非核心体验问题 |

---

## 11. 已发现缺陷清单（E2E 测试阶段）

### BUG-20260402-001

**缺陷编号**: BUG-20260402-001  
**标题**: tiptap extension-placeholder v3.x 与 tiptap v2 生态不兼容导致 React 应用无法挂载  
**优先级**: P0  
**严重程度**: 致命  
**发现版本**: 未提交（工作区）  
**所属模块**: 前端依赖管理

---

#### 复现步骤
1. 运行 `cd frontend && npm install`（此时 `@tiptap/extension-placeholder` 为 `^3.22.0`，其余 tiptap 包为 v2.x）
2. 启动 Vite 开发服务器 `npm run dev`
3. 打开浏览器访问 `http://localhost:5173`

#### 实际结果
Vite 在处理 `@tiptap/extension-placeholder` 时报 HTTP 500，因为该 v3 包内部引用了 `@tiptap/extensions`（v3 专属包），而当前环境只安装了 tiptap v2 核心包。React 模块图加载失败，`#root` 挂载为空白，所有 E2E 测试（Playwright）均报 "Expected to navigate to '/', but got '/rooms'"，根因是 `RequireAuth` 守卫从未运行。

#### 期望结果
React 应用正常挂载，`RequireAuth` 正确重定向未登录用户到 `/login`。

#### 复现概率
必现

#### 根因分析
`frontend/package.json` 中 `@tiptap/extension-placeholder` 版本为 `^3.22.0`，而 `@tiptap/react`、`@tiptap/starter-kit`、`@tiptap/extension-mention` 均为 `^2.x`。v3 版本引入了 `@tiptap/extensions` 这一新的 monorepo 包，v2 环境中不存在，导致 Vite bundler 报 500。

#### 规避方案
将 `@tiptap/extension-placeholder` 降级至与其他 tiptap 包相同的 `^2.x` 版本（如 `^2.27.2`），删除 `node_modules/.vite/deps/` 缓存后重启 Vite。

#### 关联测试用例
AUTH-001、AUTH-002、AUTH-003（auth.spec.ts 全部用例）；E2E-001、E2E-002（chat.spec.ts）

---

### BUG-20260402-002

**缺陷编号**: BUG-20260402-002  
**标题**: 前端 API Base URL 回退值错误且 Vite 代理缺少 rewrite 规则导致全部 API 请求 404  
**优先级**: P0  
**严重程度**: 致命  
**发现版本**: 未提交（工作区）  
**所属模块**: 前端配置 / Vite 代理

---

#### 复现步骤
1. 启动后端服务（监听 `localhost:8080`）
2. 启动前端 Vite 服务（监听 `localhost:5173`）
3. 在浏览器中执行登录操作，或通过 Playwright 运行 auth.spec.ts

#### 实际结果
- `LoginPage.tsx` 及 `client.ts` 中 `VITE_API_URL` 回退值为 `http://localhost:3000`（后端实际端口为 8080），导致直接请求时连接拒绝。
- Vite proxy 配置中，`/api` → `http://localhost:8080` 但缺少 `rewrite` 规则，实际请求路径为 `/api/auth/login`，后端路由为 `/auth/login`（无 `/api` 前缀），导致 404。

#### 期望结果
Vite proxy 将 `/api/*` 正确代理并去掉 `/api` 前缀转发到后端，`VITE_API_URL` 回退值设为空字符串以使用相对路径。

#### 复现概率
必现

#### 根因分析
- `frontend/src/routes/LoginPage.tsx`：`const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'`，端口写死为 3000。
- `frontend/src/api/client.ts`：同上。
- `frontend/vite.config.ts`：proxy 配置 `target: 'http://localhost:8080'` 但无 `rewrite: path => path.replace(/^\/api/, '')`，后端不接受 `/api/` 前缀路由。

#### 规避方案
1. `vite.config.ts` proxy 增加 `rewrite` 规则。
2. `LoginPage.tsx`、`client.ts`、`RoomListPage.tsx` 中 `VITE_API_URL` 回退值改为空字符串，使用相对路径。

#### 关联测试用例
AUTH-001、AUTH-002、AUTH-003；API-INT-001 ~ API-INT-010

---

### BUG-20260402-003

**缺陷编号**: BUG-20260402-003  
**标题**: LoginPage 表单 label 缺少 for/id 关联，导致无障碍访问和 Playwright getByLabel 定位失败  
**优先级**: P2  
**严重程度**: 一般  
**发现版本**: 未提交（工作区）  
**所属模块**: 前端 UI / 无障碍

---

#### 复现步骤
1. 在 Playwright 测试中调用 `page.getByLabel('用户名')`
2. 或使用屏幕阅读器访问登录页面

#### 实际结果
`getByLabel('用户名')` 返回零元素，测试抛出 `locator.fill: Error: strict mode violation`；屏幕阅读器无法将 label 与 input 关联。

#### 期望结果
label `for` 属性与 input `id` 匹配，`getByLabel('用户名')` 能正确定位输入框。

#### 复现概率
必现

#### 根因分析
`LoginPage.tsx` 中 label 元素缺少 `htmlFor` 属性，input 元素缺少对应 `id` 属性。

#### 规避方案
Playwright 测试临时改用 `page.locator('input[autocomplete="username"]')` 定位。

#### 关联测试用例
AUTH-001（loginAs 辅助函数）；chat.spec.ts loginAs()

---

### BUG-20260402-004

**缺陷编号**: BUG-20260402-004  
**标题**: 认证接口速率限制（10次/5分钟/IP）过严，E2E 测试套件执行时触发 429 导致后续测试失败  
**优先级**: P1  
**严重程度**: 严重  
**发现版本**: 未提交（工作区）  
**所属模块**: 后端 / 认证模块 / 速率限制

---

#### 复现步骤
1. 启动后端服务
2. 运行完整 Playwright 测试套件：`npx playwright test`
3. `api-integration.spec.ts` 中批量创建用户（约 10+ 次 register 请求）
4. 继续执行 `auth.spec.ts`（login 请求）

#### 实际结果
`api-integration.spec.ts` 执行后，同一 IP 的 `/auth/register` 和 `/auth/login` 请求频次耗尽 5 分钟内的配额，后续 `auth.spec.ts` 和 `chat.spec.ts` 中的登录请求返回 HTTP 429，导致测试失败。

#### 期望结果
E2E 测试环境下速率限制不影响测试执行，建议：在测试环境（`NODE_ENV=test`）关闭或大幅提高速率限制，或为测试 IP 设置白名单。

#### 复现概率
必现（完整套件顺序执行时）

#### 根因分析
`backend/src/modules/auth/auth.routes.ts` 中 `/register` 设置 `max: 10`，`/login` 设置 `max: 10`，时间窗口 5 分钟。E2E 套件单次运行即可消耗完整配额。

#### 规避方案
测试时手动等待 5 分钟，或分批运行测试文件。

#### 关联测试用例
AUTH-001、AUTH-002、AUTH-003；chat.spec.ts 全部用例

---

### BUG-20260402-005

**缺陷编号**: BUG-20260402-005  
**标题**: chat.spec.ts 使用静态用户名 e2e_alice/e2e_bob，重复运行时触发用户名冲突（409）和速率限制  
**优先级**: P1  
**严重程度**: 严重  
**发现版本**: 未提交（工作区）  
**所属模块**: E2E 测试 / chat.spec.ts

---

#### 复现步骤
1. 第一次运行 `npx playwright test chat.spec.ts`（成功注册 e2e_alice / e2e_bob）
2. 第二次运行同一命令

#### 实际结果
第二次运行时注册请求返回 HTTP 409（用户名已存在），测试失败。此外若第一次运行距第二次不足 5 分钟，login 请求还可能触发 429。

#### 期望结果
每次测试运行使用唯一用户名（如加时间戳后缀），确保测试幂等且可重复。

#### 复现概率
必现（连续运行两次）

#### 根因分析
`frontend/e2e/chat.spec.ts` 中 `const ALICE = 'e2e_alice'` 和 `const BOB = 'e2e_bob'` 为静态字符串，未加随机/时间戳后缀。

#### 规避方案
手动清空数据库或等待 5 分钟后重新运行。

#### 关联测试用例
E2E-001、E2E-002（chat.spec.ts 全部用例）

---

### BUG-20260402-006

**缺陷编号**: BUG-20260402-006  
**标题**: 速率限制触发时 HTTP 状态码返回 500 而非 429  
**优先级**: P1  
**严重程度**: 严重  
**发现版本**: 未提交（工作区）  
**所属模块**: 后端 / 速率限制配置

---

#### 复现步骤
1. 在 5 分钟内对 `/auth/register` 或 `/auth/login` 发送超过 10 次请求
2. 观察第 11 次及之后请求的 HTTP 响应码

#### 实际结果
HTTP 响应码为 **500 Internal Server Error**，响应体为：
```json
{"code":"RATE_LIMIT_EXCEEDED","message":"请求频率超限，请 5 minutes 后重试",...}
```

#### 期望结果
HTTP 响应码应为 **429 Too Many Requests**。

#### 复现概率
必现

#### 根因分析
`backend/src/main.ts` 中 `fastifyRateLimit` 注册时 `errorResponseBuilder` 只自定义了响应体，未设置 HTTP 状态码。`@fastify/rate-limit` 插件在 `errorResponseBuilder` 返回普通对象（非 Error）时，Fastify 将其封装为内部错误并返回 500。正确做法是在回调中通过 `reply.status(429)` 设置状态码，或返回带 `statusCode: 429` 的对象。

#### 规避方案
无（客户端无法根据标准 HTTP 语义区分速率限制和服务器错误）。

#### 关联测试用例
chat.spec.ts（IT-MENTION-001、E2E-002）—— helpers/api.ts 将 500 作为真实错误抛出，导致 beforeAll 失败，后续所有用例跳过
