// Redis Pub/Sub channel name constants — shared across modules to avoid circular deps
export const REDIS_CHANNEL = {
  ROOM_MESSAGE: (roomId: string) => `room:${roomId}:message`,
  ROOM_STREAM: (roomId: string) => `room:${roomId}:stream`,
  ROOM_PRESENCE: (roomId: string) => `room:${roomId}:presence`,
} as const;
