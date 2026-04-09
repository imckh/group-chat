import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { MessageRecord, HumanMessageRecord, AgentMessageRecord } from '../types/message';
import type { AgentType } from '../types/member';

interface MessageStoreState {
  messagesByRoom: Record<string, MessageRecord[]>;
  historyCursorByRoom: Record<string, string | null>;
  finalizedDbIds: Record<string, true>;
  // 每次用户自己发消息时递增，MessageFeed 监听此值强制滚底
  scrollToBottomSignal: number;

  appendHumanMessage: (msg: HumanMessageRecord) => void;
  upsertOptimisticMessage: (msg: HumanMessageRecord) => void;
  confirmOptimisticMessage: (clientMsgId: string, serverMessageId: string) => void;
  startAgentMessage: (
    agentId: string,
    agentName: string,
    agentType: AgentType,
    roomId: string,
    tempMessageId: string,
    replyToMessageId?: string,
  ) => void;
  appendAgentChunk: (messageId: string, chunk: string) => void;
  finalizeAgentMessage: (messageId: string, fullContent: string, timestamp: number, dbMessageId?: string) => void;
  setAgentMessageError: (messageId: string, error: string) => void;
  setHumanMessageFailed: (clientMsgId: string, reason?: string) => void;
  getAgentMessage: (messageId: string) => AgentMessageRecord | null;
  markMessageDeleted: (messageId: string, deletedAt: string) => void;
  prependHistoryMessages: (roomId: string, msgs: MessageRecord[], cursor: string | null) => void;
  clearRoomMessages: (roomId: string) => void;
  getMessages: (roomId: string) => MessageRecord[];
}

export const useMessageStore = create<MessageStoreState>()(
  immer((set, get) => ({
    messagesByRoom: {},
    historyCursorByRoom: {},
    finalizedDbIds: {},
    scrollToBottomSignal: 0,

    appendHumanMessage: (msg) =>
      set((state) => {
        const list = state.messagesByRoom[msg.roomId] ?? [];
        // 避免重复追加已确认的乐观消息
        const existsOptimistic = list.findIndex(
          (m) => m.type === 'human' && (m as HumanMessageRecord).clientMsgId === msg.clientMsgId,
        );
        if (existsOptimistic !== -1) return;
        state.messagesByRoom[msg.roomId] = [...list, msg];
      }),

    upsertOptimisticMessage: (msg) =>
      set((state) => {
        const list = state.messagesByRoom[msg.roomId] ?? [];
        const idx = list.findIndex(
          (m) => m.type === 'human' && (m as HumanMessageRecord).clientMsgId === msg.clientMsgId,
        );
        if (idx === -1) {
          state.messagesByRoom[msg.roomId] = [...list, msg];
          // 新消息追加时递增 signal，通知 MessageFeed 强制滚底
          state.scrollToBottomSignal += 1;
        } else {
          (state.messagesByRoom[msg.roomId][idx] as HumanMessageRecord) = msg;
        }
      }),

    confirmOptimisticMessage: (clientMsgId, serverMessageId) =>
      set((state) => {
        for (const roomId of Object.keys(state.messagesByRoom)) {
          const list = state.messagesByRoom[roomId];
          const idx = list.findIndex(
            (m) => m.type === 'human' && (m as HumanMessageRecord).clientMsgId === clientMsgId,
          );
          if (idx !== -1) {
            (state.messagesByRoom[roomId][idx] as HumanMessageRecord).id = serverMessageId;
            (state.messagesByRoom[roomId][idx] as HumanMessageRecord).status = 'sent';
            return;
          }
        }
      }),

    startAgentMessage: (agentId, agentName, agentType, roomId, tempMessageId, replyToMessageId) =>
      set((state) => {
        const msg: AgentMessageRecord = {
          id: tempMessageId,
          type: 'agent',
          agentId,
          agentName,
          agentType,
          content: '',
          status: 'thinking',
          timestamp: Date.now(),
          roomId,
          replyToMessageId,
        };
        const list = state.messagesByRoom[roomId] ?? [];
        state.messagesByRoom[roomId] = [...list, msg];
      }),

    appendAgentChunk: (messageId, chunk) =>
      set((state) => {
        for (const roomId of Object.keys(state.messagesByRoom)) {
          const list = state.messagesByRoom[roomId];
          const idx = list.findIndex((m) => m.id === messageId);
          if (idx !== -1) {
            const msg = state.messagesByRoom[roomId][idx] as AgentMessageRecord;
            msg.content += chunk;
            msg.status = 'streaming';
            return;
          }
        }
      }),

    finalizeAgentMessage: (messageId, fullContent, timestamp, dbMessageId) =>
      set((state) => {
        for (const roomId of Object.keys(state.messagesByRoom)) {
          const list = state.messagesByRoom[roomId];
          const idx = list.findIndex((m) => m.id === messageId);
          if (idx !== -1) {
            const msg = state.messagesByRoom[roomId][idx] as AgentMessageRecord;
            msg.content = fullContent;
            msg.status = 'complete';
            msg.timestamp = timestamp;
            // Replace tempMessageId with real DB id to prevent history dedup conflicts
            if (dbMessageId) {
              msg.id = dbMessageId;
              state.finalizedDbIds[dbMessageId] = true;
            }
            return;
          }
        }
      }),

    setAgentMessageError: (messageId, error) =>
      set((state) => {
        for (const roomId of Object.keys(state.messagesByRoom)) {
          const list = state.messagesByRoom[roomId];
          const idx = list.findIndex((m) => m.id === messageId);
          if (idx !== -1) {
            const msg = state.messagesByRoom[roomId][idx] as AgentMessageRecord;
            msg.status = 'error';
            msg.error = error;
            return;
          }
        }
      }),

    setHumanMessageFailed: (clientMsgId, reason) =>
      set((state) => {
        for (const roomId of Object.keys(state.messagesByRoom)) {
          const idx = state.messagesByRoom[roomId].findIndex(
            (m) => m.type === 'human' && (m as HumanMessageRecord).clientMsgId === clientMsgId,
          );
          if (idx !== -1) {
            (state.messagesByRoom[roomId][idx] as HumanMessageRecord).status = 'failed';
            if (reason) {
              (state.messagesByRoom[roomId][idx] as HumanMessageRecord).failReason = reason;
            }
            return;
          }
        }
      }),

    getAgentMessage: (messageId) => {
      const state = get();
      for (const roomId of Object.keys(state.messagesByRoom)) {
        const msg = state.messagesByRoom[roomId].find((m) => m.id === messageId);
        if (msg?.type === 'agent') return msg as AgentMessageRecord;
      }
      return null;
    },

    markMessageDeleted: (messageId, deletedAt) =>
      set((state) => {
        for (const roomId of Object.keys(state.messagesByRoom)) {
          const idx = state.messagesByRoom[roomId].findIndex((m) => m.id === messageId);
          if (idx !== -1 && state.messagesByRoom[roomId][idx].type === 'human') {
            (state.messagesByRoom[roomId][idx] as HumanMessageRecord).content = '该消息已被删除';
            (state.messagesByRoom[roomId][idx] as HumanMessageRecord).deletedAt = deletedAt;
            return;
          }
        }
      }),

    prependHistoryMessages: (roomId, msgs, cursor) =>
      set((state) => {
        const existing = state.messagesByRoom[roomId] ?? [];
        const existingIds = new Set(existing.map((m) => m.id));
        const existingClientIds = new Set(
          existing
            .filter((m) => m.type === 'human')
            .map((m) => (m as HumanMessageRecord).clientMsgId),
        );
        const filtered = msgs.filter(
          (m) =>
            !existingIds.has(m.id) &&
            !(
              m.type === 'human' &&
              existingClientIds.has((m as HumanMessageRecord).clientMsgId)
            ) &&
            !(m.type === 'agent' && state.finalizedDbIds[m.id]),
        );
        state.messagesByRoom[roomId] = [...filtered, ...existing];
        state.historyCursorByRoom[roomId] = cursor;
      }),

    clearRoomMessages: (roomId) =>
      set((state) => {
        delete state.messagesByRoom[roomId];
        delete state.historyCursorByRoom[roomId];
      }),

    getMessages: (roomId) => get().messagesByRoom[roomId] ?? [],
  })),
);
