export interface PlatformMessage {
    messageId: string;
    groupId: string;
    senderName: string;
    senderId: string;
    text: string;
    timestamp: number;
}
export interface PollResponse {
    messages: PlatformMessage[];
    cursor: string;
}
export interface ReplyPayload {
    messageId: string;
    groupId: string;
    replyText: string;
    idempotencyKey: string;
    pluginId: string;
    timestamp: number;
    nonce: string;
}
export interface RegisterPayload {
    pluginId: string;
    roomId: string;
    timestamp: number;
    nonce: string;
}
export interface RegisterResponse {
    sessionId: string;
}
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
export interface GroupChatChannelConfig {
    token: string;
    serverUrl: string;
    pluginId: string;
    roomId: string;
    pollTimeoutSeconds?: number;
    maxRetries?: number;
    retryBaseDelayMs?: number;
}
