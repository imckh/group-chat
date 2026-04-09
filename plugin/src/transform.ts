import type { PlatformMessage, AgentMessage } from './types';

const MAX_REPLY_LENGTH = 4096;

// 平台消息 → OpenClaw AgentMessage
export function platformMessageToAgentMessage(msg: PlatformMessage): AgentMessage {
  const mentionSuffix =
    msg.mentions && msg.mentions.length > 0
      ? `\n[被@: ${msg.mentions.map((m) => m.name).join(', ')}]`
      : '';

  return {
    content: `[群组消息 来自 ${msg.senderName}]:\n${msg.text}${mentionSuffix}`,
    metadata: {
      source: 'groupchat',
      messageId: msg.messageId,
      groupId: msg.groupId,
      senderId: msg.senderId,
      senderName: msg.senderName,
      timestamp: msg.timestamp,
      ...(msg.mentions && msg.mentions.length > 0 ? { mentions: msg.mentions } : {}),
    },
  };
}

// 截断超长回复（服务端限制 64KB，插件层截断到 4096 字符）
export function truncateReply(text: string): string {
  if (text.length <= MAX_REPLY_LENGTH) return text;
  return text.slice(0, MAX_REPLY_LENGTH - 20) + '\n…（内容已截断）';
}
