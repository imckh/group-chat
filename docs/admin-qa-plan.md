# 管理功能 QA 测试计划

**版本**: 1.0  
**日期**: 2026-04-02  
**对应**: admin-prd.md v1.0 + admin-backend-design.md v1.0

---

## 1. 测试范围

### 1.1 功能模块覆盖

| 模块 | 优先级 | 测试类型 |
|------|--------|---------|
| 权限中间件（requireRoomAdmin） | P0 | 单元 + 集成 |
| 禁言成员（含 WebSocket 拦截） | P0 | 单元 + 集成 + E2E |
| 踢出成员 | P0 | 集成 + E2E |
| 消息软删除 | P0 | 集成 + E2E |
| 房间信息编辑 | P0 | 集成 + E2E |
| Agent 白名单与速率限制 | P0 | 集成 |
| 角色变更（提升/降级） | P1 | 集成 + E2E |
| 公告置顶 | P1 | 集成 + E2E |
| 平台用户管理（superadmin） | P1 | 集成 |
| 全局房间监控 | P1 | 集成 |
| 全局插件封禁 | P1 | 集成 |
| 审计日志写入与查询 | P1 | 集成 |
| 举报系统 | P2 | 集成 |

### 1.2 不在范围内

- guest 角色（PRD 标注为未来可选）
- 前端 UI 样式验收（由前端单独处理）
- 性能压测（单独计划）

---

## 2. 单元测试重点

**框架**: vitest  
**位置**: `backend/src/**/*.test.ts`

### 2.1 权限校验逻辑

**文件**: `src/middleware/room-admin.test.ts`

```
测试函数: requireRoomAdmin

用例：
✓ JWT 有效 + 是房间 admin → 通过，挂载 req.roomMember
✓ JWT 有效 + 是 moderator → 403 FORBIDDEN
✓ JWT 有效 + 是普通 member → 403 FORBIDDEN
✓ JWT 有效 + 不是房间成员 → 403 FORBIDDEN
✓ JWT 无效 → 401 UNAUTHORIZED
✓ roomId 不存在 → 404 ROOM_NOT_FOUND
```

**文件**: `src/middleware/superadmin.test.ts`

```
用例：
✓ systemRole=superadmin → 通过
✓ systemRole=user → 403 FORBIDDEN
✓ isBanned=true → 401 USER_BANNED
```

### 2.2 禁言拦截逻辑

**文件**: `src/core/mute-check.test.ts`（或在 ws.handler 测试中）

```
测试函数: isMuted(member)

用例：
✓ mutedUntil=null → false（未禁言）
✓ mutedUntil=过去时间 → false（已到期，惰性解除）
✓ mutedUntil=未来时间 → true（禁言中）
✓ mutedUntil=永久标识 → true
```

### 2.3 角色判断逻辑

**文件**: `src/core/roles.test.ts`

```
测试函数: canPerformAction(actorRole, action)

用例：
✓ room_admin 可以 kickMember / muteUser / editRoom / deleteMessage
✓ moderator 可以 muteUser / deleteMessage，不可以 kickMember / editRoom
✓ member 不可以任何管理操作
✓ room_admin 不能设置另一个 room_admin（防权限滥用）
✓ superadmin 可以执行所有操作
```

### 2.4 Agent 速率限制计算

**文件**: `src/core/agent-rate-limiter.test.ts`

```
用例：
✓ 当前分钟消息数 < 限制 → 允许
✓ 当前分钟消息数 = 限制 → 拒绝
✓ 新的一分钟窗口 → 计数重置，允许
✓ Redis 不可用时 → 降级允许（fail open，记录告警）
```

---

## 3. 集成测试场景

**框架**: vitest + supertest  
**位置**: `backend/src/**/*.integration.test.ts`  
**约定**: 每个测试用例使用事务回滚，保证隔离。

### 3.1 禁言 API

**端点**: `POST /rooms/:roomId/members/:userId/mute`

| # | 场景 | 输入 | 期望结果 |
|---|------|------|---------|
| 1 | 正常禁言 | room_admin token，durationMinutes=60 | 200，mutedUntil 有值 |
| 2 | 永久禁言 | durationMinutes=null | 200，mutedUntil=永久标识 |
| 3 | 解除禁言 | DELETE mute 接口 | 200，mutedUntil=null |
| 4 | 非管理员禁言 | member token | 403 FORBIDDEN |
| 5 | moderator 禁言 | moderator token | 200（moderator 有禁言权） |
| 6 | 禁言另一个 admin | room_admin token，目标是 admin | 403 CANNOT_MUTE_ADMIN |
| 7 | 禁言自己 | room_admin token，目标是自己 | 400 CANNOT_MUTE_SELF |
| 8 | durationMinutes 越界 | 43201 分钟 | 400 INVALID_DURATION |
| 9 | 目标用户不在房间 | 任意 | 404 MEMBER_NOT_FOUND |
| 10 | 操作后审计日志 | 正常禁言 | AdminAuditLog 写入 mute_user 记录 |

**端点**: `DELETE /rooms/:roomId/members/:userId` (踢出)

| # | 场景 | 期望结果 |
|---|------|---------|
| 1 | 正常踢出 | 200，RoomMember 记录软删除（kickedAt 有值） |
| 2 | 被踢用户收到 WebSocket `kicked` 事件 | WS 连接断开 |
| 3 | moderator 踢人 | 403（只有 room_admin 可踢） |
| 4 | 踢出自己 | 400 CANNOT_KICK_SELF |
| 5 | 踢出唯一 admin | 400 LAST_ADMIN |
| 6 | 操作后审计日志写入 | AdminAuditLog.action=kick_member |

### 3.2 角色变更 API

**端点**: `PATCH /rooms/:roomId/members/:userId/role`

| # | 场景 | 期望结果 |
|---|------|---------|
| 1 | admin 提升 member → moderator | 200 |
| 2 | admin 提升 member → admin（自己已是 admin） | 200（superadmin 特权）/ 403（room_admin 禁止） |
| 3 | admin 降级 moderator → member | 200 |
| 4 | admin 降级自己（唯一 admin） | 400 LAST_ADMIN |
| 5 | member 尝试变更角色 | 403 FORBIDDEN |
| 6 | superadmin 可设置任意角色 | 200 |

### 3.3 消息软删除 API

**端点**: `DELETE /rooms/:roomId/messages/:messageId`

| # | 场景 | 期望结果 |
|---|------|---------|
| 1 | room_admin 删除任意消息 | 200，deletedAt 有值 |
| 2 | moderator 删除他人消息 | 200 |
| 3 | member 删除自己的消息 | 200 |
| 4 | member 删除他人消息 | 403 FORBIDDEN |
| 5 | 删除后 GET 历史消息不包含该消息 | 消息被过滤（deletedAt IS NULL） |
| 6 | 删除后广播 `message_deleted` 事件 | WS 事件推送到房间 |
| 7 | 重复删除 | 404 MESSAGE_NOT_FOUND 或幂等 200 |
| 8 | 审计日志写入 | AdminAuditLog.action=remove_message |

### 3.4 房间信息编辑 API

**端点**: `PATCH /rooms/:roomId`

| # | 场景 | 期望结果 |
|---|------|---------|
| 1 | 更新名称 | 200，返回更新后 Room |
| 2 | name 为空字符串 | 400 INVALID_NAME |
| 3 | name 长度 < 2 | 400 INVALID_NAME |
| 4 | name 长度 > 50 | 400 INVALID_NAME |
| 5 | 更新 visibility=private | 200 |
| 6 | 非 admin 编辑 | 403 FORBIDDEN |
| 7 | 更新后 WS 广播 `room_updated` | 事件推送 |

### 3.5 Agent 白名单 API

| # | 场景 | 端点 | 期望结果 |
|---|------|------|---------|
| 1 | 审批 user_agent | POST .../approve | 200，RoomAgentPolicy.status=approved |
| 2 | 拒绝 user_agent | POST .../reject | 200，status=rejected |
| 3 | 被拒绝 agent 发消息 | bridge/reply | 403 AGENT_NOT_APPROVED |
| 4 | platform_agent 默认无需审批 | bridge/reply | 正常处理 |
| 5 | 非 admin 审批 | member token | 403 FORBIDDEN |

### 3.6 插件速率限制

| # | 场景 | 期望结果 |
|---|------|---------|
| 1 | 未超限 | bridge/reply 正常 200 |
| 2 | 超过 agentRateLimit（默认 10/min） | 429 RATE_LIMITED |
| 3 | 新的一分钟窗口 | 重置计数，正常 200 |
| 4 | 房间设置不同限速 | 各房间独立计数 |

### 3.7 平台级 API（superadmin）

| # | 场景 | 端点 | 期望结果 |
|---|------|------|---------|
| 1 | 封禁用户 | PATCH /admin/users/:id | 200，isBanned=true |
| 2 | 封禁后 JWT 立即失效 | 使用被封禁用户的 token | 401 USER_BANNED |
| 3 | 封禁后 WS 断开 | WS 连接 | kicked 事件 |
| 4 | room_admin 访问 /admin 接口 | 403 FORBIDDEN |
| 5 | 关闭房间 | PATCH /admin/rooms/:id | 200，closedAt 有值 |
| 6 | 关闭后房间成员收到 `room_closed` | WS 事件 |
| 7 | 封禁插件 | PATCH /admin/plugins/:id | 200，isActive=false |
| 8 | 封禁后 bridge 请求 | bridge/poll/v2 | 401 PLUGIN_BANNED |

### 3.8 审计日志

| # | 场景 | 期望结果 |
|---|------|---------|
| 1 | 所有管理操作后日志存在 | GET /rooms/:id/audit-logs 包含记录 |
| 2 | 日志包含必填字段 | operatorId, action, targetId, createdAt |
| 3 | 按 action 过滤 | 返回指定类型 |
| 4 | 非 admin 查询日志 | 403 FORBIDDEN |
| 5 | 操作失败（事务回滚）不写日志 | 无孤立日志记录 |

---

## 4. E2E 测试流程

**框架**: Playwright  
**位置**: `frontend/e2e/admin/`  
**前提**: 后端和前端均已启动（localhost:8080 + localhost:5173）

### 4.1 房间管理员完整旅程

**文件**: `e2e/admin/room-admin-flow.spec.ts`

```
场景: 管理员禁言 → 踢出 → 编辑房间

步骤:
1. 以 room_admin 登录，进入房间
2. 打开成员列表
3. 对目标成员点击「禁言 1 小时」
   → 断言: 成员列表出现禁言图标和剩余时间
   → 断言: 被禁言用户发消息收到 MUTED 提示
4. 对同一成员点击「踢出」
   → 断言: 成员列表该成员消失
   → 断言: 被踢用户界面跳转到房间列表
5. 点击「房间设置」
6. 修改房间名称为「Test Room Edited」
   → 断言: 保存后标题实时更新
   → 断言: 同一房间的其他在线用户也看到新名称（WS room_updated）
```

### 4.2 版主消息管理旅程

**文件**: `e2e/admin/moderator-flow.spec.ts`

```
场景: 版主删除消息 → 置顶公告

步骤:
1. 以 moderator 登录
2. 右键点击某条消息 → 「删除」
   → 断言: 消息变为「该消息已被删除」灰色文本
   → 断言: 其他用户页面同步显示（WS message_deleted）
3. 右键另一条消息 → 「设为公告」
   → 断言: 聊天界面顶部出现公告区域
   → 断言: 公告内容正确
4. 尝试点击「踢出成员」按钮
   → 断言: 按钮不可见或点击后 403 提示
```

### 4.3 超级管理员平台操作旅程

**文件**: `e2e/admin/superadmin-flow.spec.ts`

```
场景: 封禁用户 → 关闭房间

步骤:
1. 以 superadmin 登录，访问 /admin
   → 断言: 用户列表、房间列表正常加载
2. 搜索目标用户
3. 点击「封禁」
   → 断言: 状态变为「已封禁」
   → 断言: 目标用户的活跃 WS 连接断开（可通过 API 轮询验证）
4. 进入房间列表，关闭测试房间
   → 断言: 房间状态变为「已关闭」
   → 断言: 房间内成员收到关闭通知
5. 进入插件列表，封禁测试插件
   → 断言: 插件状态变为「已封禁」
```

### 4.4 权限边界 E2E 验证

**文件**: `e2e/admin/permission-boundary.spec.ts`

```
场景: 普通成员无法访问管理操作

步骤:
1. 以 member 登录
2. 直接访问 /admin 路由
   → 断言: 重定向或 403 页面
3. 右键消息，断言无「删除」「置顶」选项
4. 查看成员列表，断言无「踢出」「禁言」按钮
```

---

## 5. 安全测试要点

### 5.1 权限越权测试矩阵

对每个管理操作，以下角色均需测试（期望均为 403）：

| 操作 | 应有权限 | 越权测试角色 |
|------|---------|------------|
| 踢出成员 | room_admin+ | member, moderator, 其他房间的 room_admin |
| 禁言成员 | moderator+ | member, 其他房间的 moderator |
| 消息删除（他人） | moderator+ | member |
| 编辑房间信息 | room_admin+ | member, moderator |
| Agent 审批 | room_admin+ | member, moderator |
| /admin/users | superadmin | room_admin, member |
| /admin/rooms | superadmin | room_admin |
| /admin/plugins | superadmin | room_admin |
| 审计日志查看 | room_admin+ | member |

**跨房间越权**（重点）：

```
测试: room_admin of room-A 尝试操作 room-B 的成员
期望: 403 FORBIDDEN（不是 room-B 的成员/admin）
```

### 5.2 参数注入与边界

| 测试点 | 方法 |
|--------|------|
| userId 使用不存在 ID | 期望 404，不返回 500 |
| roomId 使用 SQL 注入字符串 | Prisma 参数化查询，期望 400 |
| durationMinutes 传字符串 | 400 INVALID_DURATION |
| reason 字段超长（>500字符） | 400 或截断，不崩溃 |
| 并发禁言同一用户（竞态） | 最终状态一致，不产生重复日志 |

### 5.3 JWT 失效验证

```
步骤:
1. 获取有效 JWT token
2. 封禁对应用户（PATCH /admin/users/:id isBanned=true）
3. 使用旧 token 请求任意接口
期望: 401 USER_BANNED（Redis 黑名单生效）
```

### 5.4 审计日志完整性

```
验证: 每个管理操作必须产生对应日志
- 操作成功 → 日志存在
- 操作失败（事务回滚）→ 日志不存在
- 日志不可被普通用户读取
- 日志不可被删除（无 DELETE 接口）
```

---

## 6. 测试优先级与排期建议

### P0（阻断发布）

以下测试必须 100% 通过才可发布：

1. `requireRoomAdmin` 中间件单元测试（全用例）
2. 禁言 API 集成测试（正常流程 + 拦截逻辑）
3. 踢出成员集成测试
4. 消息软删除 API 测试
5. 越权测试矩阵中 P0 功能列
6. JWT 黑名单验证

### P1（发布前修复）

1. 角色变更集成测试
2. Agent 白名单 + 速率限制
3. 平台级 superadmin API
4. 审计日志完整性
5. 房间管理员 E2E 旅程

### P2（可跟踪修复）

1. 举报系统集成测试
2. 版主消息管理 E2E
3. 边界参数注入测试
4. 超级管理员 E2E 旅程

---

## 7. 测试数据 Fixtures

建议在 `backend/tests/fixtures/admin.ts` 中统一定义：

```typescript
// 角色 fixture
export const fixtures = {
  superadmin: { systemRole: 'superadmin', isBanned: false },
  roomAdmin: { role: 'admin' },        // RoomMember
  moderator: { role: 'moderator' },
  member: { role: 'member' },
  mutedMember: { role: 'member', mutedUntil: future(60) },  // 禁言 60 分钟
  expiredMutedMember: { role: 'member', mutedUntil: past(10) }, // 已到期
};
```

---

## 8. CI 集成要求

- 单元测试 + 集成测试在 PR 时自动运行（`npm test`）
- E2E 测试在合并主分支后运行（需完整环境）
- 测试覆盖率门禁：新增管理模块代码覆盖率 ≥ 80%
- 安全越权矩阵测试作为独立测试套件运行（`npm run test:security`）
