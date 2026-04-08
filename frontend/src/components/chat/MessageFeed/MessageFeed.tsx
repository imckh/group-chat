import { useRef, useCallback, useState, useEffect } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import type { MessageRecord } from '../../../core/types/message';
import HumanMessage from './HumanMessage';
import AgentMessage from './AgentMessage';
import { useHistoryMessages } from '../../../hooks/useHistoryMessages';

interface Props {
  roomId: string;
  messages: MessageRecord[];
  onRetry?: (clientMsgId: string) => void;
}

export default function MessageFeed({ roomId, messages, onRetry }: Props) {
  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const atBottomRef = useRef(true);
  const initialScrollDoneRef = useRef(false);
  const { fetchMore, isFetchingMore, hasMore, isLoading } = useHistoryMessages(roomId);

  const scrollToBottom = useCallback(() => {
    virtuosoRef.current?.scrollToIndex({ index: Number.MAX_SAFE_INTEGER, behavior: 'smooth' });
  }, []);

  // 历史消息首次加载完成后，立即跳到底部
  useEffect(() => {
    if (!isLoading && messages.length > 0 && !initialScrollDoneRef.current) {
      initialScrollDoneRef.current = true;
      virtuosoRef.current?.scrollToIndex({ index: Number.MAX_SAFE_INTEGER, behavior: 'auto' });
    }
  }, [isLoading, messages.length]);

  // 新消息到来时，若用户已在底部则自动跟随
  useEffect(() => {
    if (!initialScrollDoneRef.current) return;
    if (atBottomRef.current) {
      virtuosoRef.current?.scrollToIndex({ index: Number.MAX_SAFE_INTEGER, behavior: 'smooth' });
    }
  }, [messages.length]);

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
          onClick={scrollToBottom}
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
