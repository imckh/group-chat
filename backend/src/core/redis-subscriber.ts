import Redis from 'ioredis';
import { env } from '../config/env';
import { wsBroadcaster } from './ws-broadcaster';

// Re-export channel constants for backward compatibility
export { REDIS_CHANNEL } from '../config/redis-channels';

// Dedicated subscriber connection (cannot use same client for both pub and sub)
let subscriberClient: Redis | null = null;

export function getSubscriber(): Redis {
  if (!subscriberClient) {
    subscriberClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null, // Subscriber should retry indefinitely
      lazyConnect: false,
    });
  }
  return subscriberClient;
}

interface RedisPayload {
  type: string;
  roomId: string;
  [key: string]: unknown;
}

/**
 * Start subscribing to all room-level Redis channels.
 * Called once at app startup. Incoming messages are forwarded to WsBroadcaster.
 */
export function startRedisSubscriber(): void {
  const sub = getSubscriber();

  // Subscribe to pattern: room:*:message, room:*:stream, room:*:presence
  sub.psubscribe('room:*:message', 'room:*:stream', 'room:*:presence', (err) => {
    if (err) {
      process.stderr.write(`Redis psubscribe error: ${err.message}\n`);
    }
  });

  sub.on('pmessage', (_pattern: string, _channel: string, rawMessage: string) => {
    let payload: RedisPayload;
    try {
      payload = JSON.parse(rawMessage);
    } catch {
      return;
    }

    const { roomId } = payload;
    if (!roomId) return;

    const connCount = wsBroadcaster.getRoomOnlineCount(roomId);
    process.stderr.write(
      `[redis-sub] pmessage type=${payload.type} roomId=${roomId} wsConnections=${connCount}\n`
    );

    // Forward directly to all WS connections in the room
    wsBroadcaster.broadcastToRoom(roomId, payload);
  });

  sub.on('error', (err) => {
    process.stderr.write(`Redis subscriber error: ${err.message}\n`);
  });
}

export async function closeSubscriber(): Promise<void> {
  if (subscriberClient) {
    await subscriberClient.quit();
    subscriberClient = null;
  }
}
