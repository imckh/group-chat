import { useRef, useCallback, useState, useEffect } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import type { MessageRecord } from '../../../core/types/message';
import HumanMessage from './HumanMessage';
import AgentMessage from './AgentMessage';
import { useHistoryMessages } from '../../../hooks/useHistoryMessages';
import { useMessageStore } from '../../../core/stores/messageStore';

interface Props {
  roomId: string;
  messages: MessageRecord[];
  onRetry?: (clientMsgId: string) => void;
}

export default function MessageFeed({ roomId, messages, onRetry }: Props) {
  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const atBottomRef = useRef(true);
  // 用 roomId 追踪"当前房间是否已完成初始滚动"，切换房间时自动重置
  const initialScrollRoomRef = useRef<string | null>(null);
  const { fetchMore, isFetchingMore, hasMore, isLoading } = useHistoryMessages(roomId);
  // 监听用户发送消息的 signal（upsertOptimisticMessage 时递增）
  const scrollToBottomSignal = useMessageStore((s) => s.scrollToBottomSignal);

  const scrollToBottom = useCallback((behavior: 'auto' | 'smooth' = 'smooth') => {
    virtuosoRef.current?.scrollToIndex({ index: Number.MAX_SAFE_INTEGER, behavior });
  }, []);

  // 房间切换时重置初始滚动标记
  useEffect(() => {
    initialScrollRoomRef.current = null;
    atBottomRef.current = true;
  }, [roomId]);

  // 历史消息加载完成后跳到底部（每次切换房间都会重新执行）
  useEffect(() => {
    if (!isLoading && messages.length > 0 && initialScrollRoomRef.current !== roomId) {
      initialScrollRoomRef.current = roomId;
      // 双重保险：rAF 确保 Virtuoso 已渲染
      requestAnimationFrame(() => {
        virtuosoRef.current?.scrollToIndex({ index: Number.MAX_SAFE_INTEGER, behavior: 'auto' });
      });
    }
  }, [isLoading, messages.length, roomId]);

  // 用户自己发消息时（signal 递增），强制滚底
  useEffect(() => {
    if (initialScrollRoomRef.current !== roomId) return;
    scrollToBottom('smooth');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollToBottomSignal]);

  // 别人发来新消息时：若用户已在底部则跟随
  useEffect(() => {
    if (initialScrollRoomRef.current !== roomId) return;
    if (atBottomRef.current) {
      scrollToBottom('smooth');
    }
  }, [messages.length, roomId, scrollToBottom]);

  const handleAtBottomChange = useCallback((atBottom: boolean) => {
    atBottomRef.current = atBottom;
    setShowScrollBtn(!atBottom);
  }, []);

  const handleStartReached = useCallback(() => {
    if (hasMore && !isFetchingMore) {
      fetchMore();
    }
  }, [hasMore, isFetchingMore, fetchMore]);

  return (
    <div className="relative flex-1 min-h-0">
      {isFetchingMore && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-10 bg-white border border-gray-200 rounded-full px-3 py-1 text-xs text-gray-500 shadow-sm">
          加载历史消息...
        </div>
      )}
      <Virtuoso
        ref={virtuosoRef}
        data={messages}
        atBottomStateChange={handleAtBottomChange}
        atBottomThreshold={80}
        startReached={handleStartReached}
        firstItemIndex={Math.max(0, 100_000 - messages.length)}
        initialTopMostItemIndex={messages.length > 0 ? messages.length - 1 : 0}
        itemContent={(_, message) => (
          <div className="px-4 py-1">
            <MessageItem message={message} roomId={roomId} onRetry={onRetry} />
          </div>
        )}
        className="h-full"
      />
      {showScrollBtn && (
        <button
          onClick={() => scrollToBottom()}
          className="absolute bottom-4 right-4 bg-white border border-gray-200 shadow-md rounded-full px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50 transition-colors"
        >
          ↓ 滚动到底部
        </button>
      )}
    </div>
  );
}

function MessageItem({
  message,
  roomId,
  onRetry,
}: {
  message: MessageRecord;
  roomId: string;
  onRetry?: (clientMsgId: string) => void;
}) {
  if (message.type === 'human') {
    return <HumanMessage message={message} roomId={roomId} onRetry={onRetry} />;
  }
  if (message.type === 'agent') {
    return <AgentMessage message={message} />;
  }
  return (
    <div className="flex justify-center my-1">
      <span className="text-xs text-gray-400 bg-gray-100 rounded-full px-3 py-1">
        {message.content}
      </span>
    </div>
  );
}
