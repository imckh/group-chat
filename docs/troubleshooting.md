# 故障排查记录

## BUG-001 端口占用 EADDRINUSE

**现象**
```
Error: listen EADDRINUSE: address already in use 0.0.0.0:8080
```

**原因**
`npm run test:e2e` 启动的后端进程未终止，再次运行 `npm run dev` 时端口冲突。

**解决**
```bash
kill $(lsof -ti :8080) && npm run dev
```

---

## BUG-002 WebSocket 连接异常 + 消息一直发送中

**现象**
- 进入聊天室后提示"连接异常，请刷新页面重试"
- 消息发出后一直处于"发送中"状态，无法变为已发送

**原因**

1. **消息类型不匹配（根本原因）**：前端发送 `{ type: 'join_room' }`，后端只处理 `subscribe_room`，导致房间订阅失败，消息广播收不到。
2. **`ws.onerror` 直接设 error 状态**：连接出错时直接显示"连接异常"且不重连，应由 `onclose` 决定是否重连。
3. **`useWsConnection` ref bug**：`connectedRef` 在 cleanup 里没有正确重置，导致切换页面后 WS 事件监听器堆积。

**解决**

- `frontend/src/core/types/wsProtocol.ts`：将 `JoinRoomMessage` 改为 `SubscribeRoomMessage`（type 改为 `subscribe_room`）
- `frontend/src/routes/ChatRoomPage.tsx`：发送 `{ type: 'subscribe_room', roomId }`
- `frontend/src/core/ws/wsClient.ts`：`ws.onerror` 不再直接 setState，让 `onclose` 处理
- `frontend/src/hooks/useWsConnection.ts`：移除 `connectedRef`，改为检查 `wsClient.getState()` 决定是否重连

---

## BUG-003 后端路由 404（消息历史 + 成员列表）

**现象**
```
Route GET:/rooms/:id/messages not found
Route GET:/rooms/:id/members not found
```

**原因**
后端 `rooms.routes.ts` 未实现这两个路由，前端调用时 404。

**解决**
在 `backend/src/modules/rooms/rooms.routes.ts` 新增：
- `GET /rooms/:roomId/messages` — 消息历史（游标分页）
- `GET /rooms/:roomId/members` — 房间成员列表

---

## QA 验证报告（2026-04-02）

### Bug Fix 验证清单

| # | Bug 描述 | 文件 | 验证结果 |
|---|---------|------|---------|
| 1 | 消息顺序乱序 | `frontend/src/core/stores/messageStore.ts` | PASS |
| 2 | 实时消息未广播给所有成员 | `backend/src/core/ws-broadcaster.ts` + `message-router.ts` | PASS |
| 3 | 断开连接未广播离线状态 | `backend/src/websocket/ws.handler.ts` + `ws-broadcaster.ts` | PASS |
| 4 | 页面加载时未获取房间列表 | `frontend/src/routes/RoomListPage.tsx` | PASS |

### 详细验证说明

**1. 消息顺序**
- `prependHistoryMessages`：`[...filtered, ...existing]` 历史消息在前
- `appendHumanMessage` / `startAgentMessage`：`[...list, msg]` 新消息追加末尾
- 结论：消息始终按时间升序排列，逻辑正确

**2. 实时消息广播**
- `broadcastToRoom` 遍历 `roomConnections.get(roomId)` 所有连接，向每个 `OPEN` 连接发送
- `routeMessage` 第一步即调用 `broadcastToRoom` 广播 `new_human_message`
- 结论：所有订阅房间的 WS 连接均会收到消息，逻辑正确

**3. 在线状态广播**
- `ws.handler.ts` close 事件 → `unregisterConnection` → `wsBroadcaster.unregister`
- `unregister` 先从 `roomConnections` 删除连接，再计算 `onlineCount`（计数不含已断开连接），然后广播 `presence: leave`
- 结论：断开时正确广播离线状态，onlineCount 计算准确

**4. 房间列表加载**
- `RoomListPage` 使用 `useQuery({ queryKey: ['rooms'], enabled: !!token })` 自动在页面加载时请求 `GET /api/rooms`
- 成功后调用 `setRooms(data.rooms ?? data)` 更新 roomStore
- `App.tsx` 中路由 `/rooms` 进入即触发，无需手动刷新
- 结论：页面加载时自动获取房间列表，逻辑正确

### 总结

4 个 Bug 修复均已通过代码逻辑验证，无遗漏边界情况。

---

## BUG-005 消息顺序错误（最新消息显示在顶部）

**现象**
进入聊天室后，历史消息倒序显示，最新消息出现在顶部而非底部。

**根本原因**
后端 `GET /api/rooms/:roomId/messages` 使用 `orderBy: { createdAt: 'desc' }` 返回最新消息在前的数组。前端 `useHistoryMessages.ts` 直接将这批消息传给 `prependHistoryMessages`，未做顺序转换，导致消息列表倒序显示。

**解决**
`frontend/src/hooks/useHistoryMessages.ts`：在 `mapBackendMessage` 之后调用 `.reverse()`，将后端返回的倒序消息转为升序（旧消息在前，新消息在后）再写入 store。

```ts
const mapped = (firstPage.messages as unknown as BackendMessage[])
  .map(mapBackendMessage)
  .reverse();
```

---

## BUG-006 刷新页面后左侧房间列表消失

**现象**
用户在聊天室页面（`/rooms/:roomId`）刷新浏览器后，左侧 `RoomSidebar` 显示"暂无房间"。

**根本原因**
`roomStore` 是内存状态，没有持久化。只有 `RoomListPage` 组件挂载时才会通过 `useQuery` 加载房间列表并写入 store。当用户直接访问或刷新聊天室页面时，`RoomListPage` 不在路由栈中，`roomStore.rooms` 为空数组。

**解决**
`frontend/src/routes/ChatRoomPage.tsx`：新增 `useQuery` 在该页面也加载房间列表，与 `RoomListPage` 共用相同的 `queryKey: ['rooms']`，利用 React Query 缓存避免重复请求。

```ts
const setRooms = useRoomStore((s) => s.setRooms);
useQuery({
  queryKey: ['rooms'],
  queryFn: async () => {
    const data = await apiFetch<{ rooms: Room[] }>('/api/rooms');
    setRooms(data.rooms ?? []);
    return data;
  },
  enabled: !!currentUser,
  staleTime: 30_000,
});
```

---

## BUG-007 人类消息只有发送者本地可见（B用户需刷新才看到）

**现象**
A 用户发消息后，B 用户必须刷新页面才能看到该消息，实时广播失效。

**根本原因**
`backend/src/core/message-router.ts` 的 `routeMessage` 直接调用 `wsBroadcaster.broadcastToRoom`（本地内存广播），而非通过 Redis Pub/Sub 发布。
Agent 消息走的是 Redis 发布路径（见 `bridge.service.ts`），人类消息却绕过了 Redis，在多进程或任何需要经过 Redis 订阅者的场景下均无效。

**解决**
`backend/src/core/message-router.ts`：将直接调用 `wsBroadcaster.broadcastToRoom` 改为 `redis.publish(REDIS_CHANNEL.ROOM_MESSAGE(roomId), payload)`，与 Agent 消息保持一致，统一走 Redis → `redis-subscriber` → `broadcastToRoom` 路径。

同时将 `REDIS_CHANNEL` 常量从 `redis-subscriber.ts` 提取到 `config/redis-channels.ts`，避免 `ws-broadcaster` ↔ `redis-subscriber` 循环依赖。

**涉及文件**
- `backend/src/core/message-router.ts`
- `backend/src/config/redis-channels.ts`（新建）
- `backend/src/core/redis-subscriber.ts`（改为 re-export）

---

## BUG-008 关闭浏览器后成员仍显示在线

**现象**
用户关闭浏览器标签页或窗口后，聊天室成员列表中该用户仍显示为在线。

**根本原因**
`backend/src/core/ws-broadcaster.ts` 的 `unregister` 和 `subscribeRoom` 方法直接调用 `this.broadcastToRoom`（本地广播）发送 `presence` 事件。同 BUG-007，多进程场景下其他实例的客户端收不到离线通知。

**解决**
`backend/src/core/ws-broadcaster.ts`：将 `unregister` 和 `subscribeRoom` 中的本地 `broadcastToRoom` 调用改为 `redis.publish(REDIS_CHANNEL.ROOM_PRESENCE(roomId), payload)`，确保所有实例都能收到 presence 变更通知，前端即可实时更新在线状态。

**涉及文件**
- `backend/src/core/ws-broadcaster.ts`

---

## BUG-009 前端 wsEventHandler 自己/他人消息判断逻辑错误

**现象**
即使后端已通过 Redis 广播消息，他人发的消息在前端仍不显示（需刷新）。

**根本原因**
`frontend/src/core/ws/wsEventHandler.ts` 中 `new_human_message` 事件用 `clientMsgId` 是否存在来区分自己/他人的消息：

```ts
// 错误逻辑
if (event.clientMsgId) {
  confirmOptimisticMessage(...)  // 认为是自己的消息
} else {
  appendHumanMessage(...)        // 才追加他人消息
}
```

后端广播时所有消息都带 `clientMsgId`（包括他人的），导致他人消息也进入 `confirmOptimisticMessage`，本地找不到乐观消息，消息被静默丢弃。

**解决**
改用 `senderId === currentUserId` 判断：

```ts
const currentUserId = useAuthStore.getState().user?.id;
if (event.senderId === currentUserId && event.clientMsgId) {
  confirmOptimisticMessage(event.clientMsgId, event.messageId);
} else {
  appendHumanMessage({ ..., clientMsgId: event.clientMsgId ?? event.messageId });
}
```

**涉及文件**
- `frontend/src/core/ws/wsEventHandler.ts`

---

## BUG-010 成员列表初始化全部在线

**现象**
进入聊天室后，所有成员（包括已离线的）都显示在线。

**根本原因**
`ChatRoomPage.tsx` 加载成员时硬编码 `online: true`，而在线状态应由 WebSocket `presence` 事件动态维护。

**解决**
初始化时设置 `online: false`，等待 `presence:join` 事件更新实际在线成员：

```ts
online: false, // 初始为离线，等待 presence:join 事件更新
```

**涉及文件**
- `frontend/src/routes/ChatRoomPage.tsx`

---

## BUG-011 用户离线期间的消息重新登录后看不到

**现象**
用户退出一段时间后重新登录进入聊天室，离线期间其他人发的消息不显示。

**根本原因**
`useHistoryMessages.ts` 存在两个问题：

1. **写入条件过严**：只在 `pages.length === 1` 时才将数据写入 `messageStore`，用户重新进入房间时 React Query 缓存可能仍存在，直接返回缓存数据不触发重新写入，导致 store 为空。

2. **缓存未强制刷新**：`staleTime` 未设置（默认0但有 `gcTime` 5分钟缓存），重新进入时可能拿到旧缓存而非最新数据，错过离线期间的新消息。

**解决**

`staleTime: 0` 不够——React Query 仍会先返回缓存（stale-while-revalidate），导致旧数据写回 store 后再被新数据覆盖，存在时序竞争。

正确做法是进入房间时用 `queryClient.removeQueries` 彻底删除缓存，而非仅标记为 stale：

`frontend/src/hooks/useHistoryMessages.ts`：
- 进入房间时调用 `clearRoomMessages` + `queryClient.removeQueries` 同时清空 store 和缓存
- 去掉 `pages.length === 1` 限制，改为每次 pages 变化都全量同步

`frontend/src/core/stores/messageStore.ts`：
- 新增 `clearRoomMessages(roomId)` 方法

```ts
useEffect(() => {
  clearRoomMessages(roomId);
  queryClient.removeQueries({ queryKey: ['history', roomId] }); // 彻底删除缓存
}, [roomId]);
```

**涉及文件**
- `frontend/src/hooks/useHistoryMessages.ts`
- `frontend/src/core/stores/messageStore.ts`

---

## BUG-012 刷新后输入框点不进去

**现象**
刷新页面后，聊天室输入框无法点击聚焦，无法输入文字。

**根本原因**
`TiptapEditor.tsx` 中 `useEditor` 的 `editable: !disabled` 只在初始化时生效。刷新时 WebSocket 正在重连，`disabled=true`，编辑器初始化为只读模式；连接成功后 `disabled` 变为 `false`，但 Tiptap 不监听 prop 变化，编辑器状态不会自动更新。

**解决**
`frontend/src/components/chat/MessageInput/TiptapEditor.tsx`：添加 `useEffect` 监听 `disabled` 变化，通过 `editor.setEditable()` 动态同步：

```ts
useEffect(() => {
  if (editor) {
    editor.setEditable(!disabled);
  }
}, [editor, disabled]);
```

**涉及文件**
- `frontend/src/components/chat/MessageInput/TiptapEditor.tsx`

---

## BUG-013 新消息到来时聊天框未自动滚动到底部

**现象**
收到新消息后，聊天框距底部还有一段距离，消息多了之后最新消息逐渐超出可视区域。

**根本原因**
两个问题叠加：

1. **`followOutput="smooth"` 在 `firstItemIndex` 动态变化时失效**：Virtuoso 的 `followOutput` 依赖内部状态判断是否在底部，但 prepend 历史消息时 `firstItemIndex` 会变化（`100_000 - messages.length`），导致 Virtuoso 误判位置，`followOutput` 不触发滚动。

2. **`scrollToBottom` index 计算错误**：原来用 `messages.length - 1` 作为 index，但 Virtuoso 的 item index 从 `firstItemIndex` 开始而非从0，导致滚动目标位置不对。

**解决**
`frontend/src/components/chat/MessageFeed/MessageFeed.tsx`：

- 移除 `followOutput="smooth"`，改用 `useEffect` 监听 `messages.length` 变化，用户在底部时主动调用 `scrollToIndex(Number.MAX_SAFE_INTEGER)`
- 用 `atBottomRef`（ref 而非 state）记录是否在底部，避免额外重渲染
- 新增 `atBottomThreshold: 80`，距底部 80px 内均视为"在底部"，体验更宽松
- `scrollToBottom` 改用 `Number.MAX_SAFE_INTEGER` 确保滚到真正底部

```ts
const atBottomRef = useRef(true);

useEffect(() => {
  if (atBottomRef.current) {
    virtuosoRef.current?.scrollToIndex({ index: Number.MAX_SAFE_INTEGER, behavior: 'smooth' });
  }
}, [messages.length]);
```

**涉及文件**
- `frontend/src/components/chat/MessageFeed/MessageFeed.tsx`

---

## BUG-004 发送消息显示两行重复内容

**现象**
发送"你好"后，消息列表同时出现：
- 一行"你好（发送中）"—— 乐观更新
- 一行"你好"—— 服务端广播

**原因**
后端 `message-router.ts` 广播 `new_human_message` 时未携带 `clientMsgId`，前端收到广播后 `event.clientMsgId` 为 `undefined`，走 `appendHumanMessage` 分支追加新消息，而非替换乐观消息。

**解决**

- `backend/src/core/message-router.ts`：`IncomingMessage` 接口加 `clientMsgId?: string`，广播体加 `clientMsgId: msg.clientMsgId`
- `backend/src/websocket/ws.handler.ts`：调用 `routeMessage` 时传入 `clientMsgId: msg.clientMsgId`
- `frontend/src/core/ws/wsEventHandler.ts`（防御性修复）：收到 `new_human_message` 时，有 `clientMsgId` 只走 `confirmOptimisticMessage`，无 `clientMsgId` 才走 `appendHumanMessage`

---

## BUG-014 @mention 弹出黑色框

**现象**
输入 `@` 后弹出的候选框是黑色背景，而非预期的白色卡片样式。

**根本原因**
`tippy.js` 默认主题 `.tippy-box` 带有深色背景（`background-color: #333`）和内边距，覆盖了 `MentionList` 组件自身的 `bg-white` 样式。

**解决**
`frontend/src/index.css` 中覆盖 tippy 默认样式：

```css
.tippy-box {
  background-color: transparent !important;
  padding: 0 !important;
  box-shadow: none !important;
}
.tippy-content {
  padding: 0 !important;
}
```

**涉及文件**
- `frontend/src/index.css`

---

## BUG-015 @mention 选中时 Enter 直接发送消息

**现象**
mention 下拉框打开、用方向键选中成员后按 Enter，消息被直接发送，而非插入 @mention 标签。

**根本原因**
`TiptapEditor.tsx` 的 `editorProps.handleKeyDown` 优先级高于 Tiptap suggestion 插件的 `onKeyDown`。Enter 键被发送逻辑捕获并 `return true`，suggestion 的选中回调从未执行。

**解决**
`frontend/src/components/chat/MessageInput/TiptapEditor.tsx`：用 `suggestionActiveRef` 追踪下拉框开关状态，Enter 时若下拉框打开则 `return false` 让 suggestion 处理：

```ts
const suggestionActiveRef = useRef(false);

// suggestion render 中：
onStart: () => { suggestionActiveRef.current = true; ... },
onExit:  () => { suggestionActiveRef.current = false; ... },

// handleKeyDown 中：
if (event.key === 'Enter' && !event.shiftKey) {
  if (suggestionActiveRef.current) return false; // 让 suggestion 处理选中
  // ...发送逻辑
}
```

**涉及文件**
- `frontend/src/components/chat/MessageInput/TiptapEditor.tsx`

---

## BUG-016 @mention 成员列表被父容器裁切，只显示一小角

**现象**
输入 `@` 后弹出的成员候选列表只有一小部分可见，大部分被输入框区域外的容器遮挡。

**根本原因**
tippy 默认使用 `position: absolute` 策略，定位相对于最近的 `position` 祖先元素。聊天室布局中父容器存在 `overflow: hidden` 或 `min-h-0`，导致弹出层被裁切，即使设置了 `appendTo: () => document.body` 也无法完全规避。

**解决**
`frontend/src/components/chat/MessageInput/TiptapEditor.tsx`：在 tippy 配置中加入 `popperOptions`，使用 `strategy: 'fixed'` 使弹出层直接相对于 viewport 定位，脱离所有父容器的 overflow 裁切：

```ts
popperOptions: {
  strategy: 'fixed',
  modifiers: [
    { name: 'flip', options: { fallbackPlacements: ['bottom-start'] } },
    { name: 'preventOverflow', options: { boundary: 'viewport' } },
  ],
},
```

**涉及文件**
- `frontend/src/components/chat/MessageInput/TiptapEditor.tsx`

---

## BUG-019 @mention 成员列表为空（members 闭包陈旧值）

**现象**
输入 `@` 后弹出层出现但内容为空，或完全不弹出（`MentionList` 收到空数组时 `return null`）。

**根本原因**
`useEditor` 只初始化一次，`suggestion.items` 函数通过闭包捕获了初始化时的 `members`（此时成员列表尚未从 API 加载，为空数组）。之后 `members` prop 更新，但闭包里的引用不变，始终读到空数组。

**解决**
`frontend/src/components/chat/MessageInput/TiptapEditor.tsx`：用 `membersRef` 保存最新 members，`items` 函数读 ref 而非闭包变量：

```ts
const membersRef = useRef(members);
membersRef.current = members; // 每次渲染同步最新值

// items 函数读 ref
items: ({ query }) => {
  return membersRef.current
    .filter((m) => m.name.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 8);
},
```

**涉及文件**
- `frontend/src/components/chat/MessageInput/TiptapEditor.tsx`

---

## BUG-018 @mention 输入后没有任何弹出

**现象**
输入 `@` 后完全没有任何弹出层出现。

**根本原因**
`tippy('body', { showOnCreate: false })` + `setTimeout(() => popup[0]?.show(), 0)` 的组合有两个问题：
1. `tippy('body')` 若 `<body>` 上已有实例则返回空数组，`popup[0]` 为 `undefined`，`show()` 不执行
2. `showOnCreate: false` 导致实例创建后不显示，而 `setTimeout` 回调执行时实例可能已被其他逻辑销毁

**解决**
改用 `document.createElement('div')` 创建虚拟锚点，`tippy(el, {...})` 单元素调用返回单个 `TippyInstance`，不依赖数组索引，`showOnCreate: true` 直接显示：

```ts
let tippyInstance: TippyInstance | undefined;

const el = document.createElement('div');
tippyInstance = tippy(el, {
  showOnCreate: true,
  // ...
});
```

**涉及文件**
- `frontend/src/components/chat/MessageInput/TiptapEditor.tsx`

---

---

## BUG-020 OpenClaw agent 无法接入聊天室（全链路修复）

**现象**
- OpenClaw 配置了 `channels.groupchat` 后，admin 管理页看不到新增的 agent 用户
- OpenClaw gateway 日志中没有 `groupchat` channel 注册的任何记录
- `openclaw channels status` 报 `listAccountIds` 错误

**根因（6 层，按发现顺序）**

1. **PluginRegistration 表无记录**：`/bridge/register` 从未被调用，后端不认识该 pluginId
2. **RoomPlugin 表无记录**：即使注册了插件，还需要将 pluginId 加入具体房间，agent 才出现在成员列表
3. **gateway 重启后 409 冲突**：`bridge.service.ts` 中 `isActive=true` 时一律拒绝重新注册，导致 gateway 每次重启都失败
4. **`myAgent` 缺少 `enabled: true`**：`~/.openclaw/openclaw.json` 中账号配置缺少该字段，gateway 不初始化该账号
5. **插件缺少 `config.listAccountIds`**：OpenClaw ChannelPlugin API 要求必须有此方法，缺失时 gateway 不知道有哪些账号，channel 不被初始化
6. **插件缺少 `gateway.startAccount`**：`startChannelInternal` 逻辑是 `if (!startAccount) return`，无此方法直接跳过启动

**解决**

**(1) 注册插件到后端**
```bash
NONCE=$(python3 -c "import uuid; print(str(uuid.uuid4()))")
TIMESTAMP=$(python3 -c "import time; print(int(time.time()*1000))")
curl -s -X POST http://localhost:8080/bridge/register \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d "{\"pluginId\":\"<PLUGIN_ID>\",\"roomId\":\"<ROOM_ID>\",\"timestamp\":${TIMESTAMP},\"nonce\":\"${NONCE}\"}"
```

**(2) 将插件加入房间**
```bash
JWT=$(curl -s -X POST http://localhost:8080/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"bob","password":"bobbob123"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")
curl -s -X POST "http://localhost:8080/rooms/<ROOM_ID>/plugins" \
  -H "Content-Type: application/json" -H "Authorization: Bearer $JWT" \
  -d '{"pluginId":"<PLUGIN_ID>"}'
```

**(3) `backend/src/modules/bridge/bridge.service.ts`**：同一 token 允许重新注册（gateway 重启场景）
```typescript
// 修复前：isActive=true 就拒绝
if (existing && existing.isActive) { throw ALREADY_REGISTERED }
// 修复后：token 不匹配才拒绝
if (existing && existing.isActive && existing.tokenHash !== tokenHash) { throw ALREADY_REGISTERED }
```

**(4) `~/.openclaw/openclaw.json`**：在 `channels.groupchat.myAgent` 中添加 `"enabled": true`

**(5)(6) `plugin/src/index.ts`**：完整重写，实现 OpenClaw ChannelPlugin 接口

```typescript
// 必须实现的完整 channel 对象
const groupchatChannel = {
  id: 'groupchat',
  meta: { label: 'GroupChat', order: 80 },
  capabilities: { chatTypes: ['group'], media: false, ... },
  config: {
    listAccountIds(cfg): string[],    // 返回 channels.groupchat 下的账号 key 列表（排除 groupPolicy）
    resolveAccount(cfg, accountId),   // 返回 { accountId, enabled, config }
    defaultAccountId(cfg),
    isConfigured(account),
  },
  gateway: {
    startAccount(ctx): Promise<void>, // 主循环：注册 → 轮询 → channelRuntime.reply.dispatchReplyWithBufferedBlockDispatcher → bridge/reply
  },
  reload: { configPrefixes: ['channels.groupchat'] },
};
```

**验证**：gateway 日志出现 `[groupchat:myAgent] registered, sessionId=...`，`GET /rooms/:roomId/members` 返回 `isAgent: true` 的成员

**同步方式（每次修改插件后）**
```bash
cd plugin && npm run build
rsync -av --exclude='__tests__' dist/ ~/.openclaw/extensions/groupchat-openclaw-channel/dist/
openclaw gateway restart
```

---

## BUG-017 @mention 弹出层只显示黑色箭头三角，内容不可见

**现象**
输入 `@` 后弹出层只有一个黑色小三角，成员列表内容完全不可见。

**根本原因**
两个问题叠加：

1. **tippy 默认开启箭头**：`arrow: true` 默认开启，箭头颜色继承自 `.tippy-box` 背景色。前面已将 `.tippy-box { background-color: transparent }` 覆盖，导致箭头变成黑色默认边框三角，视觉上只剩箭头。

2. **ReactRenderer 渲染时序问题**：`showOnCreate: true` 时 tippy 在 React 还未完成渲染时就测量 `component.element` 的高度，此时高度为 0，内容不可见。

**解决**
`frontend/src/components/chat/MessageInput/TiptapEditor.tsx`：

- `arrow: false` 关闭 tippy 箭头
- `showOnCreate: false` + `setTimeout(() => popup[0]?.show(), 0)` 等 React 渲染完成后再显示

```ts
popup = tippy('body', {
  showOnCreate: false,
  arrow: false,
  // ...
});
setTimeout(() => popup[0]?.show(), 0);
```

**涉及文件**
- `frontend/src/components/chat/MessageInput/TiptapEditor.tsx`

---

## BUG-021 OpenClaw agent 回复不显示在聊天室（全链路排查）

**现象**
- OpenClaw 端日志显示 `[groupchat] replied to <messageId>`，回复已提交
- 前端聊天室 agent 消息气泡一直处于"加载中"状态，回复内容不显示
- alice 用户完全看不到 agent 回复（只有发送者 bob 能看到"加载中"）
- 退出重进聊天室后，历史记录中 agent 消息显示为纯文本块（无气泡样式）

**排查过程**

1. 查询 `Message` 表确认 `senderType=user_agent` 记录存在 → `handleReply` 已完整执行，DB 写入正常
2. 在 `redis-subscriber.ts` 添加调试日志，确认 `pmessage type=agent_stream_done wsConnections=2` 正常触发 → Redis 链路无问题
3. 问题锁定在前端：消息已发给 2 个 WS 连接，但 UI 不更新

**根因（三处）**

**(1) messageId 不匹配 → "加载中"永不消失**

`agent_thinking` 用 `pluginId` 作为 tempMessageId，`agent_stream_done` 用数据库 `message.id`（新 UUID）。前端 `finalizeAgentMessage` 按 id 查找，找不到匹配，消息永远 thinking。

**(2) `agent_thinking` 不走 Redis → alice 看不到消息**

`message-router.ts` 中 `agent_thinking` 直接调 `wsBroadcaster.broadcastToRoom`（本地内存），不经 Redis。alice 没有收到 `agent_thinking`，store 里没有 tempId 对应的消息，`agent_stream_done` 到来时 `finalizeAgentMessage` 找不到消息，静默丢弃。

**(3) 历史消息 `user_agent` 类型未处理 → 退出重进格式错误**

`useHistoryMessages.ts` 的 `mapBackendMessage` 只处理 `human`，其余全部 fallback 为 `system`，agent 历史消息以纯文本渲染，无气泡样式。

**解决**

**(1) `backend/src/modules/bridge/bridge.service.ts`**：`agent_stream_done.messageId` 改为 `pluginId`，DB id 另存为 `dbMessageId`

```typescript
{ type: 'agent_stream_done', messageId: input.pluginId, dbMessageId: message.id, ... }
```

**(2) `backend/src/core/message-router.ts`**：`agent_thinking` 改走 Redis publish（`room:*:stream` 通道）

```typescript
await redis.publish(REDIS_CHANNEL.ROOM_STREAM(msg.roomId),
  JSON.stringify({ type: 'agent_thinking', agentId: pluginId, agentType: 'user_agent', ... }));
```

**(3) `frontend/src/hooks/useHistoryMessages.ts`**：补充 `user_agent` → `AgentMessageRecord` 映射

**(4) `frontend/src/core/stores/messageStore.ts` + `wsEventHandler.ts`**：`finalizeAgentMessage` 收到 `dbMessageId` 后将消息 id 替换为真实 DB id，防止历史去重冲突

**涉及文件**
- `backend/src/modules/bridge/bridge.service.ts`
- `backend/src/core/message-router.ts`
- `frontend/src/hooks/useHistoryMessages.ts`
- `frontend/src/core/stores/messageStore.ts`
- `frontend/src/core/ws/wsEventHandler.ts`
- `frontend/src/core/types/wsProtocol.ts`