// 平台侧消息格式（/bridge/poll/v2 响应），与 bridge.schema.ts PollMessage 对齐
export interface PlatformMessage {
  messageId: string;   // UUID，全局唯一，用于幂等去重
  groupId: string;     // UUID
  senderName: string;
  senderId: string;    // UUID
  text: string;
  timestamp: number;   // Unix ms
  mentions?: Array<{ type: 'user' | 'agent'; id: string; name: string }>;
}

export interface PollResponse {
  messages: PlatformMessage[];
  cursor: string;      // 不透明字符串，下次轮询使用
}

// /bridge/reply 请求体
export interface ReplyPayload {
  messageId: string;         // UUID
  groupId: string;           // UUID
  replyText: string;
  idempotencyKey: string;    // UUID v4，服务端去重
  pluginId: string;          // UUID，注册时分配
  timestamp: number;
  nonce: string;             // UUID v4，防重放
}

// /bridge/register 请求体（与 bridge.schema.ts RegisterInput 对齐）
export interface RegisterPayload {
  pluginId: string;   // UUID v4，首次注册由客户端生成并持久化
  roomId: string;     // UUID，用户配置的房间 ID
  timestamp: number;
  nonce: string;      // UUID v4
}

// /bridge/register 响应体
export interface RegisterResponse {
  sessionId: string;  // UUID，服务端分配，后续 poll 使用
}

// OpenClaw 框架标准接口
export interface IChannel {
  register(bus: IAgentBus): void;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export interface IAgentBus {
  sendAndReceive(message: AgentMessage): Promise<AgentReply>;
}

export interface AgentMessage {
  content: string;
  metadata?: Record<string, unknown>;
}

export interface AgentReply {
  content: string;
  metadata?: Record<string, unknown>;
}

// 插件配置（来自 openclaw config channels.groupchat.<accountId>.*）
export interface GroupChatChannelConfig {
  token: string;               // 平台颁发的 Bearer Token
  serverUrl: string;           // 平台后端根地址，不含末尾斜杠
  pluginId: string;            // UUID v4，固定标识此插件实例
  roomId: string;              // UUID，绑定的群聊房间
  pollTimeoutSeconds?: number; // 服务端长轮询等待时长（秒），默认 30，最大 60
  maxRetries?: number;         // 连续失败达到此次数停止 channel，默认 5
  retryBaseDelayMs?: number;   // 指数退避基础等待时间（毫秒），默认 1000
}
