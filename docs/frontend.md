# 多智能体协同群组聊天室 — 前端开发文档

**版本**: v1.0.0  
**日期**: 2026-04-02  
**适用对象**: 前端开发工程师

---

## 1. 技术选型

| 类别 | 选型 | 理由 |
|------|------|------|
| 框架 | **React 18 + TypeScript** | Concurrent Mode 适配高频消息流；`useTransition` 可降级非紧急渲染，多 AI 并行推送时不卡顿 |
| 构建 | **Vite 5** | 开发冷启动 < 300ms，原生 ESM |
| 状态管理 | **Zustand 4** + **TanStack Query v5** | Zustand 管全局 UI 状态；Query 处理历史消息异步分页 |
| UI 组件 | **Radix UI Primitives** + **Tailwind CSS 3** | 无样式原语（Dialog/Popover/ScrollArea）+ 设计 token 统一 |
| 消息列表 | **react-virtuoso** | 虚拟滚动，万条消息场景 FPS 稳定 |
| 富文本输入 | **@tiptap/react** | 原生 @mention 插件支持 |
| 运行时校验 | **zod** | WebSocket 消息载荷 schema 验证 |
| 时间 | **date-fns** | 轻量无副作用 |
| 事件总线 | **mitt** | 解耦 WS 层与 UI 层 |

---

## 2. 页面结构设计

### 2.1 路由

```
/
├── /login                          # 登录页
├── /rooms                          # 房间列表页
│   └── /rooms/:roomId              # 聊天室主页（核心）
│       └── /rooms/:roomId/settings # 房间设置
└── /profile                        # 用户设置
```

### 2.2 聊天室主页三栏布局

```
┌─────────────────────────────────────────────────────┐
│  Header: 房间名 | AI 成员状态栏 | 设置入口             │
├──────────┬──────────────────────────┬────────────────┤
│          │                          │                │
│  侧边栏  │     消息流区域           │  成员面板       │
│  (房间   │  (MessageFeed)           │  (MemberPanel)  │
│   列表)  │                          │                │
│          ├──────────────────────────┤                │
│          │  输入区 (MessageInput)   │                │
└──────────┴──────────────────────────┴────────────────┘
```

移动端：侧边栏与成员面板折叠为 Drawer。

---

## 3. 组件设计

### 3.1 组件树

```
<ChatRoomPage>
├── <ChatRoomHeader>
│   ├── <RoomTitle />
│   └── <AgentStatusBar />        ← 显示各 AI 在线/思考状态
├── <Sidebar>
├── <MessageFeed>
│   ├── <VirtualMessageList>      ← react-virtuoso 容器
│   │   ├── <DateDivider />
│   │   ├── <HumanMessage />
│   │   ├── <AgentMessage />      ← 含 thinking/streaming/complete/error 四态
│   │   └── <SystemMessage />
│   └── <ScrollToBottomButton />
├── <MessageInput>
│   ├── <TiptapEditor />
│   ├── <MentionDropdown />
│   └── <SendButton />
└── <MemberPanel>
    ├── <HumanMemberItem />
    └── <AgentMemberItem />       ← 显示 AI 角色类型徽章
```

### 3.2 核心组件 Props 规范

#### `<AgentMessage>`

```typescript
type AgentType = 'platform_builtin' | 'user_agent' | 'moderator';
type AgentMessageStatus = 'thinking' | 'streaming' | 'complete' | 'error';

interface AgentMessageProps {
  messageId: string;
  agentId: string;
  agentName: string;
  agentType: AgentType;
  content: string;          // streaming 时为已接收部分
  status: AgentMessageStatus;
  timestamp: number;
  replyToMessageId?: string;
}
```

| status | 显示行为 |
|--------|---------|
| `thinking` | 三点脉冲动画，内容区为空 |
| `streaming` | 实时追加字符，末尾光标闪烁 |
| `complete` | 完整 Markdown 渲染，显示时间戳 |
| `error` | 红色提示 + Retry 按钮 |

#### `<MessageInput>`

```typescript
interface MessageInputProps {
  roomId: string;
  mentionableMembers: Member[];
  disabled?: boolean;           // WS 断连时禁用
  onSend: (payload: SendMessagePayload) => void;
}

interface SendMessagePayload {
  content: string;
  mentions: MentionItem[];
  clientMsgId: string;          // UUID v4，幂等键
}
```

---

## 4. WebSocket 客户端设计

### 4.1 架构分层

```
┌─────────────────────────────────────────────────────┐
│  平台层（React / 小程序 / 其他）                      │
│  组件层  →  Hooks（useWsConnection 等）              │
└──────────────────────┬──────────────────────────────┘
                       │  仅通过 store.subscribe / actions 交互
┌──────────────────────▼──────────────────────────────┐
│  平台无关核心层（core/）                              │
│  Zustand Store  ←→  WS Client  ←→  wsEventHandler  │
│  mentionParser  /  reconnectStrategy  /  types      │
└──────────────────────┬──────────────────────────────┘
                       │  WebSocket / HTTP
                  平台后端
```

> **设计原则**：`core/` 目录下的所有模块不得 import 任何 React API（包括 hooks、jsx、react-dom）。
> 这样未来迁移微信小程序时，只需替换平台层，核心层零改动。

### 4.2 连接状态

```typescript
type WsConnectionState =
  | 'idle' | 'connecting' | 'connected'
  | 'reconnecting' | 'disconnected' | 'error';
```

### 4.3 自动重连（指数退避 + 抖动）

```typescript
function calcBackoffDelay(attempt: number): number {
  const base = Math.min(1000 * Math.pow(2, attempt), 30_000);
  const jitter = base * 0.3 * (Math.random() * 2 - 1);
  return Math.max(0, Math.round(base + jitter));
}
```

| 关闭码 | 处理方式 |
|--------|---------|
| 1000/1001 | 不重连 |
| 1006 | 触发重连 |
| 4001（Token 过期） | 刷新 Token 后重连 |
| 4003（被踢出） | 不重连，提示用户 |

### 4.4 心跳

- 每 25 秒发送 `ping`
- 10 秒内未收到 `pong` → 关闭连接并触发重连

---

## 5. 状态管理设计

### 5.1 Store 划分

```
stores/
├── connectionStore.ts    # WS 连接状态
├── authStore.ts          # 登录用户信息
├── roomStore.ts          # 房间列表
├── messageStore.ts       # 消息流（核心）
├── memberStore.ts        # 成员与 AI 状态
└── uiStore.ts            # 纯 UI 状态
```

### 5.2 messageStore（核心）

```typescript
type MessageRecord = HumanMessageRecord | AgentMessageRecord | SystemMessageRecord;

interface MessageStoreState {
  messagesByRoom: Map<string, MessageRecord[]>;
  historyCursorByRoom: Map<string, string | null>;

  // 关键 Actions
  appendHumanMessage: (msg: HumanMessageRecord) => void;
  upsertOptimisticMessage: (msg: HumanMessageRecord) => void;
  confirmOptimisticMessage: (clientMsgId: string, serverMessageId: string) => void;
  startAgentMessage: (agentId: string, roomId: string) => string;  // 返回 messageId
  appendAgentChunk: (messageId: string, chunk: string) => void;
  finalizeAgentMessage: (messageId: string, fullContent: string, timestamp: number) => void;
  setAgentMessageError: (messageId: string, error: string) => void;
}
```

**关键设计：**
- `appendAgentChunk` 使用 immer 原地修改，避免整个列表重渲染
- 乐观更新：发送时立即追加 `status: 'sending'`，服务端确认后替换为 `messageId`
- 历史消息：游标分页，向上翻阅触发 `prependHistoryMessages`

---

## 6. 消息展示规范

### 6.1 气泡样式区分

| 消息角色 | 位置 | 背景色 Token | 徽章 |
|---------|------|------------|------|
| 当前用户 | 右对齐 | `--color-bubble-self`（蓝色系） | 无 |
| 其他真人 | 左对齐 | `--color-bubble-human`（灰白） | 无 |
| 平台内置 Agent | 左对齐 | `--color-bubble-platform-agent`（紫色系） | "官方" |
| 用户自带 Agent | 左对齐 | `--color-bubble-user-agent`（绿色系） | 显示 displayName（无额外标签） |
| Moderator | 居中全宽 | `--color-bubble-moderator`（琥珀色系） | "Moderator" |
| 系统消息 | 居中全宽 | 无背景，细线分隔 | 无 |

### 6.2 @mention 高亮

- 输入框中：Tiptap MentionNode 渲染为 pill 标签
  - `@真人`：`bg-blue-100 text-blue-800`
  - `@AI`：`bg-purple-100 text-purple-800`
- 消息展示中：解析 `@[name](type:id)` 标记，渲染高亮 span
- 被 @mention：消息气泡左侧显示蓝色竖线 accent

### 6.3 多 AI 并行响应

- 消息列表末尾同时展示多个 AI 气泡（按 `agent_thinking` 到达顺序排列）
- `AgentStatusBar` 轮播展示 "A 正在思考... / B 正在思考..."
- 不阻塞用户继续输入

### 6.4 时间戳规范

- 同一发送者连续消息（间隔 < 60s）：合并气泡，只显示最后一条时间戳
- 超过 10 分钟间隔：插入 `<DateDivider>`（如 `今天 14:30`）
- 悬停显示精确时间 Tooltip

---

## 7. 目录结构

```
src/
│
│  ── 平台无关核心层（未来迁移小程序时此目录零改动）──
│
├── core/                      # ⚠️ 禁止 import 任何 React API
│   ├── ws/
│   │   ├── wsClient.ts        # WebSocket 连接管理（原生 WebSocket / wx.connectSocket 适配）
│   │   ├── wsEventHandler.ts  # ServerEvent 分发，调用 store actions
│   │   └── reconnectStrategy.ts  # 指数退避算法（纯函数）
│   ├── stores/                # Zustand stores（纯 JS，无 React 依赖）
│   │   ├── connectionStore.ts
│   │   ├── authStore.ts
│   │   ├── roomStore.ts
│   │   ├── messageStore.ts    # 核心：消息流、乐观更新、流式追加
│   │   ├── memberStore.ts
│   │   └── uiStore.ts
│   ├── utils/
│   │   ├── mentionParser.ts   # @[name](type:id) 解析（纯函数）
│   │   ├── messageQueue.ts    # 待发送消息队列（纯 JS）
│   │   └── crypto.ts          # randomUUID 封装
│   └── types/
│       ├── wsProtocol.ts      # WS 消息协议类型（ServerEvent 联合类型）
│       ├── message.ts         # MessageRecord 数据模型
│       └── member.ts          # Member / AgentMember 类型
│
│  ── React 平台层（替换为小程序时只改这一层）──
│
├── routes/                    # 页面级组件
│   ├── LoginPage.tsx
│   ├── RoomListPage.tsx
│   ├── ChatRoomPage.tsx
│   └── RoomSettingsPage.tsx
├── components/
│   ├── chat/
│   │   ├── MessageFeed/
│   │   │   ├── MessageFeed.tsx
│   │   │   ├── AgentMessage.tsx
│   │   │   ├── HumanMessage.tsx
│   │   │   ├── ThinkingIndicator.tsx
│   │   │   └── StreamingCursor.tsx
│   │   ├── MessageInput/
│   │   │   ├── MessageInput.tsx
│   │   │   ├── TiptapEditor.tsx
│   │   │   └── MentionDropdown.tsx
│   │   └── MemberPanel/
│   └── common/
│       ├── Avatar.tsx
│       ├── Badge.tsx
│       └── ConnectionBanner.tsx
├── hooks/                     # React Hooks（封装 core/ 供组件使用）
│   ├── useWsConnection.ts     # 调用 core/ws/wsClient，管理生命周期
│   ├── useRoomMessages.ts     # 订阅 core/stores/messageStore
│   └── useScrollBehavior.ts
└── api/                       # HTTP REST（TanStack Query，历史消息分页）
    ├── client.ts
    └── messages.ts
```

**核心约束**：`core/` 下的文件执行 `grep -r "from 'react'" src/core/` 结果必须为空。
可在 CI 中加入此检查，防止平台层代码污染核心层。

---

## 8. 开发里程碑

| 里程碑 | 目标 | 工期 |
|--------|------|------|
| M1 | 项目脚手架、路由骨架、三栏布局 | 2天 |
| M2 | WS 连接管理、协议类型、Store 初始化 | 3天 |
| M3 | 消息收发 MVP（流式输出、乐观更新） | 4天 |
| M4 | @mention 输入、成员面板、AI 状态栏 | 3天 |
| M5 | 历史消息分页、虚拟滚动性能优化 | 3天 |
| M6 | 异常态处理、样式打磨、E2E 联调 | 3天 |

---

## 9. 关键依赖版本

| 依赖 | 版本 |
|------|------|
| react | ^18.3.0 |
| react-router-dom | ^6.23.0 |
| zustand | ^4.5.0 |
| @tanstack/react-query | ^5.40.0 |
| tailwindcss | ^3.4.0 |
| @tiptap/react | ^2.4.0 |
| react-virtuoso | ^4.7.0 |
| react-markdown | ^9.0.0 |
| zod | ^3.23.0 |
| immer | ^10.1.0 |

---

## 10. 未来迁移微信小程序的最小改动清单

> 基于 `core/` 平台无关设计，迁移时只需：

| 改动项 | 工作量 | 说明 |
|--------|--------|------|
| 替换 `wsClient.ts` 中的 `new WebSocket()` | < 1 天 | 改为 `wx.connectSocket()`，接口保持一致 |
| Token 传递：Header → URL Query | < 2 小时 | `wss://server/ws?token=xxx`（后端同步支持） |
| 替换 React 组件层为 WXML / Taro | 3-4 周 | 核心层零改动 |
| 替换 `localStorage` → `wx.setStorage` | < 半天 | 仅 `authStore.ts` 中的持久化部分 |
| setData 增量更新优化 | 2-3 天 | 避免触发小程序 1MB setData 限制 |

`core/` 层不需要任何改动。

---

## 11. 与后端协议对齐检查清单

- [ ] WS 连接 URL 格式及鉴权参数传递方式
- [ ] `agent_stream_chunk` 的 chunk 粒度
- [ ] 历史消息 REST API 分页游标字段名
- [ ] mention 标记在消息文本中的编码格式
- [ ] `clientMsgId` 的 ACK 机制
- [ ] Token 刷新机制
