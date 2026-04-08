import { useCallback, useRef, useState } from 'react';

export function useScrollBehavior() {
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const virtuosoRef = useRef<{ scrollToIndex: (opts: { index: number; behavior: string }) => void } | null>(null);

  const scrollToBottom = useCallback(() => {
    virtuosoRef.current?.scrollToIndex({ index: Number.MAX_SAFE_INTEGER, behavior: 'smooth' });
  }, []);

  const handleAtBottomChange = useCallback((atBottom: boolean) => {
    setShowScrollBtn(!atBottom);
  }, []);

  return { virtuosoRef, showScrollBtn, scrollToBottom, handleAtBottomChange };
}
