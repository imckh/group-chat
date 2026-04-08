import type { AgentType } from './member';

export type AgentMessageStatus = 'thinking' | 'streaming' | 'complete' | 'error';

export interface HumanMessageRecord {
  id: string;
  clientMsgId: string;
  type: 'human';
  senderId: string;
  senderName: string;
  content: string;
  mentions: MentionItem[];
  timestamp: number;
  roomId: string;
  status: 'sending' | 'sent' | 'failed';
  failReason?: 'muted' | 'network' | string;
  deletedAt?: string;
}

export interface AgentMessageRecord {
  id: string;
  type: 'agent';
  agentId: string;
  agentName: string;
  agentType: AgentType;
  content: string;
  status: AgentMessageStatus;
  timestamp: number;
  roomId: string;
  replyToMessageId?: string;
  error?: string;
}

export interface SystemMessageRecord {
  id: string;
  type: 'system';
  content: string;
  timestamp: number;
  roomId: string;
}

export type MessageRecord = HumanMessageRecord | AgentMessageRecord | SystemMessageRecord;

export interface MentionItem {
  id: string;
  name: string;
  type: 'human' | 'agent';
}
