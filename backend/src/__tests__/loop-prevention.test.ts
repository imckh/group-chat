/**
 * LOOP-001 ~ LOOP-005: 循环阻断专项测试
 *
 * 测试策略：通过 mock Redis（ioredis-mock）隔离外部依赖，
 * 专注验证循环阻断逻辑的正确性。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

// ── Mock ioredis & config/redis ──────────────────────────────────────────────
// Use a real in-memory map to simulate Redis INCR / GET / SET / DEL / EXPIRE
const redisStore: Map<string, string> = new Map();

const redisMock = {
  incr: vi.fn(async (key: string) => {
    const current = parseInt(redisStore.get(key) ?? '0', 10);
    const next = current + 1;
    redisStore.set(key, String(next));
    return next;
  }),
  get: vi.fn(async (key: string) => redisStore.get(key) ?? null),
  set: vi.fn(async (key: string, val: string, ..._args: unknown[]) => {
    redisStore.set(key, val);
    return 'OK';
  }),
  del: vi.fn(async (key: string) => {
    redisStore.delete(key);
    return 1;
  }),
  expire: vi.fn(async () => 1),
};

vi.mock('../config/redis', () => ({
  getRedis: () => redisMock,
}));

// ── Import SUT after mocks are registered ───────────────────────────────────
import {
  checkAndUpdateLoopCounter,
  getBotTurns,
  resetBotTurns,
  shouldFilterBotMessage,
} from '../core/loop-prevention';

// ── Helpers ──────────────────────────────────────────────────────────────────
function makeRoomId(suffix: string) {
  return `room-${suffix}`;
}

beforeEach(() => {
  redisStore.clear();
  vi.clearAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// LOOP-001: maxPingPongTurns=2，第3轮 A2A 调用被阻断
// ─────────────────────────────────────────────────────────────────────────────
describe('LOOP-001: 基础乒乓阻断 (maxPingPongTurns=2)', () => {
  it('第1轮允许，第2轮允许，第3轮被阻断', async () => {
    const roomId = makeRoomId('001');
    const MAX = 2;

    // [1] human → @bot-ping (human message resets counter)
    const human = await checkAndUpdateLoopCounter(roomId, false, MAX);
    expect(human.blocked).toBe(false);
    expect(human.turns).toBe(0);

    // [2] bot-ping → @bot-pong (turn 1, allowed)
    const turn1 = await checkAndUpdateLoopCounter(roomId, true, MAX);
    expect(turn1.blocked).toBe(false);
    expect(turn1.turns).toBe(1);

    // [3] bot-pong → @bot-ping (turn 2, allowed — equals maxTurns)
    const turn2 = await checkAndUpdateLoopCounter(roomId, true, MAX);
    expect(turn2.blocked).toBe(false);
    expect(turn2.turns).toBe(2);

    // [4] bot-ping → @bot-pong (turn 3, BLOCKED — exceeds maxTurns)
    const turn3 = await checkAndUpdateLoopCounter(roomId, true, MAX);
    expect(turn3.blocked).toBe(true);
  });

  it('阻断后计数归零（等待下一条人类消息可重置）', async () => {
    const roomId = makeRoomId('001b');
    const MAX = 2;

    await checkAndUpdateLoopCounter(roomId, true, MAX); // turn 1
    await checkAndUpdateLoopCounter(roomId, true, MAX); // turn 2
    await checkAndUpdateLoopCounter(roomId, true, MAX); // turn 3 → blocked, counter reset to MAX

    // After block, counter should be at MAX (capped)
    const turns = await getBotTurns(roomId);
    expect(turns).toBe(MAX);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// LOOP-002: 人类用户发言后，pingpong 计数归零
// ─────────────────────────────────────────────────────────────────────────────
describe('LOOP-002: 人类介入重置计数', () => {
  it('bot 轮次达到上限后，人类发言使计数归零，bot 可继续', async () => {
    const roomId = makeRoomId('002');
    const MAX = 2;

    // [1] Bot A → Bot B (turn 1)
    await checkAndUpdateLoopCounter(roomId, true, MAX);
    // [2] Bot B → Bot A (turn 2, reaches max)
    await checkAndUpdateLoopCounter(roomId, true, MAX);
    expect(await getBotTurns(roomId)).toBe(MAX);

    // [3] Human sends message → counter resets
    const humanResult = await checkAndUpdateLoopCounter(roomId, false, MAX);
    expect(humanResult.blocked).toBe(false);
    expect(humanResult.turns).toBe(0);
    expect(await getBotTurns(roomId)).toBe(0);

    // [4] @bot-A new question → bot-A should respond (turn 1, not blocked)
    const afterReset = await checkAndUpdateLoopCounter(roomId, true, MAX);
    expect(afterReset.blocked).toBe(false);
    expect(afterReset.turns).toBe(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// LOOP-003: 跨房间的 pingpong 计数互相独立
// ─────────────────────────────────────────────────────────────────────────────
describe('LOOP-003: 跨房间计数独立', () => {
  it('room-X 和 room-Y 的计数互不影响', async () => {
    const roomX = makeRoomId('003X');
    const roomY = makeRoomId('003Y');
    const MAX = 2;

    // Both rooms get 1 bot turn each
    await checkAndUpdateLoopCounter(roomX, true, MAX);
    await checkAndUpdateLoopCounter(roomY, true, MAX);

    expect(await getBotTurns(roomX)).toBe(1);
    expect(await getBotTurns(roomY)).toBe(1);

    // Reset room-X via human message — room-Y should be unaffected
    await checkAndUpdateLoopCounter(roomX, false, MAX);
    expect(await getBotTurns(roomX)).toBe(0);
    expect(await getBotTurns(roomY)).toBe(1);
  });

  it('room-X 达到阻断不会影响 room-Y', async () => {
    const roomX = makeRoomId('003X2');
    const roomY = makeRoomId('003Y2');
    const MAX = 1;

    // room-X: reaches limit then blocked
    await checkAndUpdateLoopCounter(roomX, true, MAX); // turn 1 allowed
    const blockedX = await checkAndUpdateLoopCounter(roomX, true, MAX); // turn 2 blocked
    expect(blockedX.blocked).toBe(true);

    // room-Y: still at 0, first turn should be allowed
    const roomYResult = await checkAndUpdateLoopCounter(roomY, true, MAX);
    expect(roomYResult.blocked).toBe(false);
    expect(roomYResult.turns).toBe(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// LOOP-004: 三角循环 (A→B→C→A) 在第2轮被阻断
// ─────────────────────────────────────────────────────────────────────────────
describe('LOOP-004: 三角循环阻断', () => {
  it('A→B→C→A 序列中第3次 bot 消息被阻断（maxPingPongTurns=2）', async () => {
    const roomId = makeRoomId('004');
    const MAX = 2;

    // Triangle: bot-A → @bot-B (turn 1)
    const t1 = await checkAndUpdateLoopCounter(roomId, true, MAX);
    expect(t1.blocked).toBe(false);
    expect(t1.turns).toBe(1);

    // bot-B → @bot-C (turn 2)
    const t2 = await checkAndUpdateLoopCounter(roomId, true, MAX);
    expect(t2.blocked).toBe(false);
    expect(t2.turns).toBe(2);

    // bot-C → @bot-A (turn 3, BLOCKED)
    const t3 = await checkAndUpdateLoopCounter(roomId, true, MAX);
    expect(t3.blocked).toBe(true);
  });

  it('maxPingPongTurns=3 的三角循环：第4次被阻断', async () => {
    const roomId = makeRoomId('004b');
    const MAX = 3;

    await checkAndUpdateLoopCounter(roomId, true, MAX); // A→B (1)
    await checkAndUpdateLoopCounter(roomId, true, MAX); // B→C (2)
    const t3 = await checkAndUpdateLoopCounter(roomId, true, MAX); // C→A (3) - allowed
    expect(t3.blocked).toBe(false);

    const t4 = await checkAndUpdateLoopCounter(roomId, true, MAX); // A→B (4) - BLOCKED
    expect(t4.blocked).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// LOOP-005: allowBots=mentions 时，未被@的 bot 不响应
// ─────────────────────────────────────────────────────────────────────────────
describe('LOOP-005: allowBots=mentions 策略', () => {
  it('allowBots=mentions 且未被@时，bot 消息应被过滤', () => {
    expect(shouldFilterBotMessage('mentions', false)).toBe(true);
  });

  it('allowBots=mentions 且被@时，bot 消息不过滤', () => {
    expect(shouldFilterBotMessage('mentions', true)).toBe(false);
  });

  it('allowBots=all 时，无论是否被@都不过滤', () => {
    expect(shouldFilterBotMessage('all', false)).toBe(false);
    expect(shouldFilterBotMessage('all', true)).toBe(false);
  });

  it('allowBots=none 时，无论何种情况都过滤', () => {
    expect(shouldFilterBotMessage('none', false)).toBe(true);
    expect(shouldFilterBotMessage('none', true)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 边界条件 (LOOP-005 中的 boundary cases)
// ─────────────────────────────────────────────────────────────────────────────
describe('边界条件', () => {
  it('maxPingPongTurns=0：任何 bot 消息立即阻断', async () => {
    const roomId = makeRoomId('bound-0');
    const result = await checkAndUpdateLoopCounter(roomId, true, 0);
    expect(result.blocked).toBe(true);
  });

  it('maxPingPongTurns=1：第1条 bot 消息允许，第2条阻断', async () => {
    const roomId = makeRoomId('bound-1');
    const t1 = await checkAndUpdateLoopCounter(roomId, true, 1);
    expect(t1.blocked).toBe(false);

    const t2 = await checkAndUpdateLoopCounter(roomId, true, 1);
    expect(t2.blocked).toBe(true);
  });

  it('resetBotTurns 直接清零', async () => {
    const roomId = makeRoomId('bound-reset');
    await checkAndUpdateLoopCounter(roomId, true, 5);
    await checkAndUpdateLoopCounter(roomId, true, 5);
    expect(await getBotTurns(roomId)).toBe(2);

    await resetBotTurns(roomId);
    expect(await getBotTurns(roomId)).toBe(0);
  });
});
