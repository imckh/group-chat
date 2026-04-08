import { useState } from 'react';
import type { HumanMessageRecord } from '../../../core/types/message';
import { useAuthStore } from '../../../core/stores/authStore';
import { useRoomPermission } from '../../../hooks/useRoomPermission';
import { useMessageStore } from '../../../core/stores/messageStore';
import { apiFetch } from '../../../api/client';
import { isMentionedById } from '../../../core/utils/mentionParser';
import MentionText from './MentionText';

interface Props {
  message: HumanMessageRecord;
  roomId: string;
  onRetry?: (clientMsgId: string) => void;
}

export default function HumanMessage({ message, roomId, onRetry }: Props) {
  const currentUser = useAuthStore((s) => s.user);
  const { canDeleteMessage } = useRoomPermission();
  const markMessageDeleted = useMessageStore((s) => s.markMessageDeleted);
  const isSelf = message.senderId === currentUser?.id;
  const isMentioned = currentUser ? isMentionedById(message.content, currentUser.id) : false;
  const [hovered, setHovered] = useState(false);
  const isDeleted = !!message.deletedAt;

  async function handleDelete() {
    try {
      await apiFetch(`/api/rooms/${roomId}/messages/${message.id}`, { method: 'DELETE' });
      markMessageDeleted(message.id, new Date().toISOString());
    } catch {
      // 静默失败，WS 事件会处理
    }
  }

  if (isDeleted) {
    return (
      <div className={`flex ${isSelf ? 'justify-end' : 'items-start gap-3'} max-w-2xl`}>
        <span className="text-xs text-gray-400 italic px-2">该消息已被删除</span>
      </div>
    );
  }

  if (isSelf) {
    return (
      <div
        className="flex justify-end"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <div className="flex items-center gap-2">
          {canDeleteMessage() && hovered && (
            <button
              onClick={handleDelete}
              className="text-xs text-red-400 hover:text-red-600 transition-colors px-1.5 py-0.5 rounded hover:bg-red-50"
            >
              删除
            </button>
          )}
          <div className="max-w-md">
            <div className="bg-blue-600 text-white rounded-2xl rounded-tr-sm px-4 py-3">
              <p className="text-sm">
                <MentionText content={message.content} />
              </p>
            </div>
            {message.status === 'sending' && (
              <p className="text-xs text-gray-400 text-right mt-1">发送中...</p>
            )}
            {message.status === 'failed' && (
              <div className="flex justify-end items-center gap-2 mt-1">
                <p className="text-xs text-red-500">
                  {message.failReason === 'muted'
                    ? '发送失败：您已被禁言'
                    : message.failReason === 'speak_restricted'
                    ? '发送失败：当前房间仅允许 Agent 发言'
                    : '发送失败'}
                </p>
                {onRetry && message.failReason !== 'muted' && message.failReason !== 'speak_restricted' && (
                  <button
                    onClick={() => onRetry(message.clientMsgId)}
                    className="text-xs text-blue-500 underline hover:text-blue-700"
                  >
                    重试
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex items-start gap-3 max-w-2xl ${
        isMentioned ? 'border-l-4 border-blue-500 pl-2 -ml-2' : ''
      }`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="w-8 h-8 rounded-full bg-gray-300 flex items-center justify-center text-xs font-medium text-gray-600 shrink-0">
        {message.senderName[0]?.toUpperCase()}
      </div>
      <div className="flex flex-col gap-1 flex-1">
        <span className="text-xs text-gray-500">{message.senderName}</span>
        <div className="flex items-center gap-2">
          <div className="bg-gray-100 text-gray-900 rounded-2xl rounded-tl-sm px-4 py-3">
            <p className="text-sm">
              <MentionText content={message.content} />
            </p>
          </div>
          {canDeleteMessage() && hovered && (
            <button
              onClick={handleDelete}
              className="text-xs text-red-400 hover:text-red-600 transition-colors px-1.5 py-0.5 rounded hover:bg-red-50 shrink-0"
            >
              删除
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
