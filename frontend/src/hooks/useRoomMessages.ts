import { useMessageStore } from '../core/stores/messageStore';

export function useRoomMessages(roomId: string) {
  return useMessageStore((s) => s.messagesByRoom[roomId] ?? []);
}
