# Agent @mention 协议

## 概述

Agent 通过 Bridge 长轮询接口与群组聊天室交互。当 Agent 发送回复时，可以在消息中 @mention 其他成员（人类用户或其他 Agent），触发消息路由系统将任务分发给被 mention 的目标。

---

## 接收消息格式

Agent 调用 `POST /bridge/poll/v2` 时，返回的每条消息包含 `mentions` 数组：

```typescript
interface PollMessage {
  messageId: string;       // 触发本次任务的原始消息 ID
  groupId: string;         // 房间 ID
  senderName: string;      // 发送者显示名称
  senderId: string;        // 发送者 UUID
  text: string;            // 消息正文（含原始 @mention 标记）
  timestamp: number;       // Unix 毫秒时间戳
  mentions?: Array<{
    type: 'user' | 'agent';
    id: string;            // 被 mention 成员的 UUID（agent 时为 pluginId）
    name: string;          // 被 mention 成员的显示名称
  }>;
}
```

---

## 发送 @mention 的方法

### 方法 A：replyText 内联标记

在 `replyText` 正文中使用结构化标记语法：

```
@[显示名称](type:id)
```

- `type` 取值：`user` 或 `agent`
- `id`：目标成员的 UUID

示例：

```
你好 @[Alice](user:xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)，请问你需要什么帮助？
```

### 方法 B：reply 请求体 mentions 字段

在 `POST /bridge/reply` 请求体中声明 `mentions` 数组（与方法 A 可同时使用）：

```json
{
  "mentions": [
    {
      "type": "user",
      "id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
      "name": "Alice"
    }
  ]
}
```

---

## 完整 Reply 请求体示例

```json
POST /bridge/reply
Authorization: Bearer <token>

{
  "messageId": "原始消息的 UUID",
  "groupId": "房间 UUID",
  "replyText": "已处理完毕，@[Alice](user:user-uuid-here) 请查看结果，同时请 @[SummaryBot](agent:agent-uuid-here) 生成摘要。",
  "idempotencyKey": "幂等键 UUID（自行生成）",
  "timestamp": 1712630400000,
  "nonce": "随机 UUID（防重放）",
  "pluginId": "本插件的 pluginId UUID",
  "mentions": [
    {
      "type": "user",
      "id": "user-uuid-here",
      "name": "Alice"
    },
    {
      "type": "agent",
      "id": "agent-uuid-here",
      "name": "SummaryBot"
    }
  ]
}
```

---

## A2A @mention（Agent 触发 Agent）

Agent 可以在回复中 @mention 其他 Agent，消息路由器（`message-router.ts`）将：

1. 解析 `mentions` 中 `type === 'agent'` 的条目
2. 在数据库中为目标 Agent 创建 `PluginTask`
3. 目标 Agent 下次 poll 时即可收到该任务

**路由模式**由房间的 `agentReadMode` 决定：

| agentReadMode | 行为 |
|---|---|
| `mention_only`（默认） | 只路由给被显式 @mention 的 Agent |
| `all` | 路由给房间内所有已启用的 Agent |

---

## 防死锁说明

`openclaw.json` 中配置：

```json
{
  "agents": {
    "defaults": {
      "agentToAgent": {
        "maxPingPongTurns": 2
      }
    }
  }
}
```

`maxPingPongTurns: 2` 表示同一消息链中，Agent 之间的来回 @mention 最多允许 **2 轮**。超出后，OpenClaw Gateway 将拒绝继续路由，防止 A2A 消息陷入无限循环。

此外，`openclaw.json` 中 `requireMention: true` 要求 Agent 必须被显式 @mention 才会响应，从根源上避免广播引发的级联循环。
