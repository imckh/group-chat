import { z } from 'zod';

// Server → Client 事件
export const AgentThinkingEventSchema = z.object({
  type: z.literal('agent_thinking'),
  agentId: z.string(),
  agentName: z.string(),
  agentType: z.enum(['platform_builtin', 'user_agent', 'moderator']).optional(),
  roomId: z.string(),
  replyToMessageId: z.string().optional(),
  tempMessageId: z.string().optional(),
});

export const AgentStreamChunkEventSchema = z.object({
  type: z.literal('agent_stream_chunk'),
  messageId: z.string(),
  chunk: z.string(),
});

export const AgentStreamDoneEventSchema = z.object({
  type: z.literal('agent_stream_done'),
  messageId: z.string(),
  dbMessageId: z.string().optional(),
  fullContent: z.string(),
  timestamp: z.number(),
});

export const AgentStreamErrorEventSchema = z.object({
  type: z.literal('agent_stream_error'),
  messageId: z.string(),
  error: z.string(),
});

export const NewHumanMessageEventSchema = z.object({
  type: z.literal('new_human_message'),
  messageId: z.string(),
  clientMsgId: z.string().optional(),
  senderId: z.string(),
  senderName: z.string(),
  content: z.string(),
  roomId: z.string(),
  timestamp: z.number(),
  mentions: z.array(z.object({
    id: z.string(),
    name: z.string(),
    type: z.enum(['human', 'agent']),
  })).optional(),
});

export const PresenceEventSchema = z.object({
  type: z.literal('presence'),
  roomId: z.string(),
  userId: z.string(),
  username: z.string(),
  action: z.enum(['join', 'leave']),
  onlineCount: z.number(),
});

export const ErrorEventSchema = z.object({
  type: z.literal('error'),
  code: z.string(),
  message: z.string(),
  messageId: z.string().optional(),
  clientMsgId: z.string().optional(),
});

export const PongEventSchema = z.object({
  type: z.literal('pong'),
});

export const MemberUpdateEventSchema = z.object({
  type: z.literal('member_update'),
  roomId: z.string(),
  memberId: z.string(),
  online: z.boolean(),
});

export const MessageDeletedEventSchema = z.object({
  type: z.literal('message_deleted'),
  messageId: z.string(),
  roomId: z.string(),
  deletedAt: z.string(),
});

export const RoomUpdatedEventSchema = z.object({
  type: z.literal('room_updated'),
  roomId: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  visibility: z.string().optional(),
  speakMode: z.enum(['mixed', 'human_only', 'agent_only']).optional(),
  agentReadMode: z.enum(['all', 'mention_only']).optional(),
});

export const RoomClosedEventSchema = z.object({
  type: z.literal('room_closed'),
  roomId: z.string(),
});

export const RoomAnnouncementUpdatedEventSchema = z.object({
  type: z.literal('room_announcement_updated'),
  roomId: z.string(),
  messageId: z.string().nullable(),
  content: z.string().optional(),
  senderName: z.string().optional(),
});

export const MemberJoinedEventSchema = z.object({
  type: z.literal('member_joined'),
  roomId: z.string(),
  userId: z.string(),
  username: z.string(),
});

export const MemberKickedEventSchema = z.object({
  type: z.literal('member_kicked'),
  userId: z.string(),
  roomId: z.string(),
  reason: z.enum(['kicked', 'banned']),
});

export const MemberLeftEventSchema = z.object({
  type: z.literal('member_left'),
  userId: z.string(),
  roomId: z.string(),
});

export const ServerEventSchema = z.discriminatedUnion('type', [
  AgentThinkingEventSchema,
  AgentStreamChunkEventSchema,
  AgentStreamDoneEventSchema,
  AgentStreamErrorEventSchema,
  NewHumanMessageEventSchema,
  PresenceEventSchema,
  ErrorEventSchema,
  PongEventSchema,
  MemberUpdateEventSchema,
  MessageDeletedEventSchema,
  RoomUpdatedEventSchema,
  RoomClosedEventSchema,
  RoomAnnouncementUpdatedEventSchema,
  MemberJoinedEventSchema,
  MemberKickedEventSchema,
  MemberLeftEventSchema,
]);

export type ServerEvent = z.infer<typeof ServerEventSchema>;

// Client → Server 消息
export interface SendMessagePayload {
  type: 'send_message';
  roomId: string;
  content: string;
  clientMsgId: string;
  mentions?: Array<{ id: string; name: string; type: 'human' | 'agent' }>;
}

export interface PingMessage {
  type: 'ping';
}

export interface SubscribeRoomMessage {
  type: 'subscribe_room';
  roomId: string;
}

export type ClientMessage = SendMessagePayload | PingMessage | SubscribeRoomMessage;
