import { z } from 'zod';

export const RegisterSchema = z.object({
  pluginId: z.string().uuid(),
  roomId: z.string().uuid(),
  timestamp: z.number().int(),
  nonce: z.string().uuid(),
  // token hash for first-time registration is provided via Bearer token header
  // userId is derived from the JWT token during initial registration
  userId: z.string().uuid().optional(),
  displayName: z.string().max(64).optional(),
});

export const PollSchema = z.object({
  pluginId: z.string().uuid(),
  sessionId: z.string().uuid(),
  cursor: z.string().default(''),
  timeout: z.number().int().min(1).max(60).default(30),
  timestamp: z.number().int(),
  nonce: z.string().uuid(),
});

export const ReplySchema = z.object({
  messageId: z.string().uuid(),
  groupId: z.string().uuid(),
  replyText: z.string().min(1).max(65536), // 64KB limit
  idempotencyKey: z.string().uuid(),
  timestamp: z.number().int(),
  nonce: z.string().uuid(),
  pluginId: z.string().uuid(),
  mentions: z
    .array(
      z.object({
        type: z.enum(['user', 'agent']),
        id: z.string(),
        name: z.string(),
      })
    )
    .optional()
    .default([]),
});

export const StreamSchema = z.object({
  messageId: z.string().uuid(),
  groupId: z.string().uuid(),
  action: z.enum(['start', 'chunk', 'end', 'error']),
  chunk: z.string().max(65536).optional(),
  idempotencyKey: z.string().uuid(),
  pluginId: z.string().uuid(),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type PollInput = z.infer<typeof PollSchema>;
export type ReplyInput = z.input<typeof ReplySchema>;
export type StreamInput = z.infer<typeof StreamSchema>;

export interface PollMessage {
  messageId: string;
  groupId: string;
  senderName: string;
  senderId: string;
  text: string;
  timestamp: number;
  mentions?: Array<{ type: 'user' | 'agent'; id: string; name: string }>;
}

export interface PollResponse {
  messages: PollMessage[];
  cursor: string;
  pluginBanned?: boolean;
}
