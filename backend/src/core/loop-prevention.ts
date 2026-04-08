import { getRedis } from '../config/redis';

export const DEFAULT_MAX_PINGPONG_TURNS = 2;
const COUNTER_TTL_SECONDS = 300; // 5 minutes

/**
 * Key uses `loop:turns:` prefix to match QA test expectations.
 */
function roomLoopKey(roomId: string): string {
  return `loop:turns:${roomId}`;
}

export async function resetBotTurns(roomId: string): Promise<void> {
  const redis = getRedis();
  await redis.del(roomLoopKey(roomId));
}

export async function getBotTurns(roomId: string): Promise<number> {
  const redis = getRedis();
  const val = await redis.get(roomLoopKey(roomId));
  return val ? parseInt(val, 10) : 0;
}

/**
 * Returns true if the message should be BLOCKED (loop limit reached or exceeded).
 * Increments the counter for bot messages; resets for human messages.
 *
 * @param roomId   Room identifier
 * @param isBot    Whether the sender is a bot/agent
 * @param maxTurns Maximum allowed consecutive A2A turns
 */
export async function checkAndUpdateLoopCounter(
  roomId: string,
  isBot: boolean,
  maxTurns: number = DEFAULT_MAX_PINGPONG_TURNS
): Promise<{ blocked: boolean; turns: number }> {
  const redis = getRedis();
  const key = roomLoopKey(roomId);

  if (!isBot) {
    // Human message resets the counter
    await redis.set(key, '0', 'EX', COUNTER_TTL_SECONDS);
    return { blocked: false, turns: 0 };
  }

  const newCount = await redis.incr(key);
  await redis.expire(key, COUNTER_TTL_SECONDS);

  // maxTurns=0 means block immediately (newCount=1 > 0)
  const blocked = newCount > maxTurns;

  if (blocked) {
    // Cap counter at maxTurns so getBotTurns() reflects limit state
    await redis.set(key, String(maxTurns), 'EX', COUNTER_TTL_SECONDS);
    return { blocked: true, turns: maxTurns };
  }

  return { blocked: false, turns: newCount };
}

export type AllowBotsPolicy = 'all' | 'mentions' | 'none';

/**
 * Returns true if the bot message should be FILTERED (not forwarded).
 */
export function shouldFilterBotMessage(allowBots: AllowBotsPolicy, isMentioned: boolean): boolean {
  if (allowBots === 'none') return true;
  if (allowBots === 'mentions' && !isMentioned) return true;
  return false;
}
