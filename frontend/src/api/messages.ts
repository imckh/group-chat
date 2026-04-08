import { apiFetch } from './client';
import type { MessageRecord } from '../core/types/message';

interface HistoryPage {
  messages: MessageRecord[];
  nextCursor: string | null;
}

export async function fetchMessageHistory(
  roomId: string,
  cursor?: string,
  limit = 50,
): Promise<HistoryPage> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  return apiFetch<HistoryPage>(`/api/rooms/${roomId}/messages?${params}`);
}
