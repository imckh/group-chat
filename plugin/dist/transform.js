"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.platformMessageToAgentMessage = platformMessageToAgentMessage;
exports.truncateReply = truncateReply;
const MAX_REPLY_LENGTH = 4096;
// 平台消息 → OpenClaw AgentMessage
function platformMessageToAgentMessage(msg) {
    return {
        content: `[群组消息 来自 ${msg.senderName}]:\n${msg.text}`,
        metadata: {
            source: 'groupchat',
            messageId: msg.messageId,
            groupId: msg.groupId,
            senderId: msg.senderId,
            senderName: msg.senderName,
            timestamp: msg.timestamp,
        },
    };
}
// 截断超长回复（服务端限制 64KB，插件层截断到 4096 字符）
function truncateReply(text) {
    if (text.length <= MAX_REPLY_LENGTH)
        return text;
    return text.slice(0, MAX_REPLY_LENGTH - 20) + '\n…（内容已截断）';
}
