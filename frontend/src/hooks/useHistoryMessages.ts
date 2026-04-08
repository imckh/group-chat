import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { fetchMessageHistory } from '../api/messages';
import { useMessageStore } from '../core/stores/messageStore';
import type { MessageRecord, HumanMessageRecord, AgentMessageRecord, SystemMessageRecord, MentionItem } from '../core/types/message';

interface BackendMessage {
  id: string;
  roomId: string;
  senderId: string | null;
  senderType: string;
  senderName: string;
  content: string;
  mentions: unknown;
  clientMsgId: string | null;
  createdAt: string;
}

function mapBackendMessage(m: BackendMessage): MessageRecord {
  if (m.senderType === 'human') {
    return {
      id: m.id,
      clientMsgId: m.clientMsgId ?? m.id,
      type: 'human',
      senderId: m.senderId ?? '',
      senderName: m.senderName,
      content: m.content,
      mentions: (m.mentions as MentionItem[]) ?? [],
      timestamp: new Date(m.createdAt).getTime(),
      roomId: m.roomId,
      status: 'sent',
    } as HumanMessageRecord;
  }
  if (m.senderType === 'user_agent') {
    return {
      id: m.id,
      type: 'agent',
      agentId: m.senderId ?? m.id,
      agentName: m.senderName,
      agentType: 'user_agent',
      content: m.content,
      status: 'complete',
      timestamp: new Date(m.createdAt).getTime(),
      roomId: m.roomId,
    } as AgentMessageRecord;
  }
  return {
    id: m.id,
    type: 'system',
    content: m.content,
    timestamp: new Date(m.createdAt).getTime(),
    roomId: m.roomId,
  } as SystemMessageRecord;
}

export function useHistoryMessages(roomId: string) {
  const prependHistoryMessages = useMessageStore((s) => s.prependHistoryMessages);
  const clearRoomMessages = useMessageStore((s) => s.clearRoomMessages);
  const queryClient = useQueryClient();

  // 进入房间时同时清空 store 和 React Query 缓存，确保从服务端拉取最新数据
  useEffect(() => {
    clearRoomMessages(roomId);
    queryClient.removeQueries({ queryKey: ['history', roomId] });
  }, [roomId, clearRoomMessages, queryClient]);

  const query = useInfiniteQuery({
    queryKey: ['history', roomId],
    queryFn: async ({ pageParam }) => {
      const page = await fetchMessageHistory(roomId, pageParam as string | undefined);
      return page;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    getPreviousPageParam: (firstPage) => firstPage.nextCursor ?? undefined,
  });

  // pages 变化时将数据同步到 store
  useEffect(() => {
    if (!query.data?.pages.length) return;
    const allMessages = query.data.pages
      .flatMap((page) => (page.messages as unknown as BackendMessage[]).map(mapBackendMessage))
      .reverse();
    const lastPage = query.data.pages[query.data.pages.length - 1];
    prependHistoryMessages(roomId, allMessages, lastPage.nextCursor);
  }, [query.data?.pages, roomId, prependHistoryMessages]);

  return {
    fetchMore: query.fetchNextPage,
    isFetchingMore: query.isFetchingNextPage,
    hasMore: query.hasNextPage,
    isLoading: query.isLoading,
  };
}
