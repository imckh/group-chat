import type { ServerEvent } from '../types/wsProtocol';
import { useMessageStore } from '../stores/messageStore';
import { useMemberStore } from '../stores/memberStore';
import { useAuthStore } from '../stores/authStore';
import { useRoomStore } from '../stores/roomStore';

// 导航回调，由页面组件注入
let _navigateFn: ((path: string) => void) | null = null;
export function setNavigate(fn: (path: string) => void) {
  _navigateFn = fn;
}

// Toast 回调，由页面组件注入
let _toastFn: ((msg: string, type: 'success' | 'error' | 'warning' | 'info') => void) | null = null;
export function setToastFn(fn: (msg: string, type: 'success' | 'error' | 'warning' | 'info') => void) {
  _toastFn = fn;
}

export function handleServerEvent(event: ServerEvent): void {
  const messageStore = useMessageStore.getState();
  const memberStore = useMemberStore.getState();
  const currentUserId = useAuthStore.getState().user?.id;
  const roomStore = useRoomStore.getState();

  switch (event.type) {
    case 'agent_thinking': {
      messageStore.startAgentMessage(
        event.agentId,
        event.agentName,
        event.agentType ?? 'platform_builtin',
        event.roomId,
        event.tempMessageId ?? event.agentId,
        event.replyToMessageId,
      );
      memberStore.setAgentThinking(event.agentId, true);
      break;
    }
    case 'agent_stream_chunk': {
      messageStore.appendAgentChunk(event.messageId, event.chunk);
      break;
    }
    case 'agent_stream_done': {
      const msg = messageStore.getAgentMessage(event.messageId);
      if (msg) {
        memberStore.setAgentThinking(msg.agentId, false);
      }
      messageStore.finalizeAgentMessage(event.messageId, event.fullContent, event.timestamp, event.dbMessageId);
      break;
    }
    case 'agent_stream_error': {
      const msg = messageStore.getAgentMessage(event.messageId);
      if (msg) {
        memberStore.setAgentThinking(msg.agentId, false);
      }
      messageStore.setAgentMessageError(event.messageId, event.error);
      break;
    }
    case 'new_human_message': {
      if (event.senderId === currentUserId && event.clientMsgId) {
        // 自己发的消息：将乐观消息更新为已发送状态（替换，不新增）
        messageStore.confirmOptimisticMessage(event.clientMsgId, event.messageId);
      } else {
        // 他人发的消息：直接追加
        messageStore.appendHumanMessage({
          id: event.messageId,
          clientMsgId: event.clientMsgId ?? event.messageId,
          type: 'human',
          senderId: event.senderId,
          senderName: event.senderName,
          content: event.content,
          mentions: event.mentions ?? [],
          timestamp: event.timestamp,
          roomId: event.roomId,
          status: 'sent',
        });
      }
      break;
    }
    case 'presence': {
      memberStore.setMemberOnline(event.userId, event.action === 'join');
      break;
    }
    case 'error': {
      if (event.code === 'MUTED' && event.clientMsgId) {
        messageStore.setHumanMessageFailed(event.clientMsgId, 'muted');
        if (_toastFn) _toastFn('您已被禁言，无法发送消息', 'error');
      } else if (event.code === 'SPEAK_MODE_RESTRICTED' && event.clientMsgId) {
        messageStore.setHumanMessageFailed(event.clientMsgId, 'speak_restricted');
        if (_toastFn) _toastFn('当前房间仅允许 Agent 发言', 'error');
      } else if (event.messageId) {
        messageStore.setAgentMessageError(event.messageId, event.message);
      }
      break;
    }
    case 'member_update': {
      memberStore.setMemberOnline(event.memberId, event.online);
      break;
    }
    case 'message_deleted': {
      messageStore.markMessageDeleted(event.messageId, event.deletedAt);
      break;
    }
    case 'room_updated': {
      const existing = roomStore.rooms.find((r) => r.id === event.roomId);
      roomStore.upsertRoom({
        ...existing!,
        id: event.roomId,
        name: event.name ?? existing?.name ?? '',
        description: event.description ?? existing?.description,
        memberCount: existing?.memberCount ?? 0,
        ...(event.speakMode !== undefined && { speakMode: event.speakMode }),
        ...(event.agentReadMode !== undefined && { agentReadMode: event.agentReadMode }),
      });
      break;
    }
    case 'room_closed': {
      const activeRoomId = roomStore.activeRoomId;
      roomStore.setRooms(roomStore.rooms.filter((r) => r.id !== event.roomId));
      if (activeRoomId === event.roomId) {
        if (_toastFn) _toastFn('房间已被关闭', 'warning');
        if (_navigateFn) _navigateFn('/rooms');
      }
      break;
    }
    case 'room_announcement_updated': {
      if (event.messageId === null) {
        roomStore.setAnnouncement(null);
      } else if (event.content && event.senderName) {
        roomStore.setAnnouncement({
          messageId: event.messageId,
          content: event.content,
          senderName: event.senderName,
        });
      }
      break;
    }
    case 'member_joined': {
      if (event.userId === currentUserId) break;
      memberStore.addMember(event.roomId, {
        id: event.userId,
        type: 'human',
        name: event.username,
        online: true,
      });
      break;
    }
    case 'member_kicked': {
      if (event.userId === currentUserId) {
        roomStore.setActiveRoom(null);
        const msg = event.reason === 'banned' ? '您已被封禁，无法再进入该房间' : '您已被踢出房间';
        if (_toastFn) _toastFn(msg, 'error');
        if (_navigateFn) _navigateFn('/rooms');
      } else {
        memberStore.removeMemberLocal(event.roomId, event.userId);
      }
      break;
    }
    case 'member_left': {
      memberStore.removeMemberLocal(event.roomId, event.userId);
      break;
    }
  }
}
