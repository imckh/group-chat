import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock config/redis to bypass env validation
const redisMock = {
  get: vi.fn(),
  set: vi.fn(),
  hset: vi.fn(),
  hgetall: vi.fn(),
  publish: vi.fn(),
};

vi.mock('../src/config/redis', () => ({
  getRedis: () => redisMock,
}));

// Mock core/redis-subscriber to avoid importing env
vi.mock('../src/core/redis-subscriber', () => ({
  REDIS_CHANNEL: {
    ROOM_MESSAGE: (id: string) => `room:${id}:message`,
    ROOM_STREAM: (id: string) => `room:${id}:stream`,
    ROOM_PRESENCE: (id: string) => `room:${id}:presence`,
  },
}));

// Mock PrismaClient
vi.mock('@prisma/client', () => ({
  PrismaClient: vi.fn().mockImplementation(() => ({
    pluginRegistration: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    pluginTask: { findFirst: vi.fn(), update: vi.fn() },
    message: { create: vi.fn() },
    room: { findUnique: vi.fn() },
  })),
}));

describe('Replay Protection (M5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('accepts a fresh nonce (SET NX returns OK)', async () => {
    redisMock.set.mockResolvedValue('OK');
    const { validateReplay } = await import('../src/modules/bridge/bridge.service');

    await expect(validateReplay(Date.now(), 'test-nonce-1')).resolves.toBeUndefined();
    expect(redisMock.set).toHaveBeenCalledWith(
      'bridge:nonce:test-nonce-1',
      '1',
      'EX',
      300, // 5-minute TTL
      'NX'
    );
  });

  it('rejects a replayed nonce (SET NX returns null)', async () => {
    redisMock.set.mockResolvedValue(null); // NX condition failed — key already exists
    const { validateReplay } = await import('../src/modules/bridge/bridge.service');

    await expect(validateReplay(Date.now(), 'used-nonce')).rejects.toMatchObject({
      code: 'REPLAY_NONCE',
    });
  });

  it('rejects timestamps outside 5-minute window', async () => {
    redisMock.set.mockResolvedValue('OK');
    const { validateReplay } = await import('../src/modules/bridge/bridge.service');

    const staleTimestamp = Date.now() - 6 * 60 * 1000;
    await expect(validateReplay(staleTimestamp, 'fresh-nonce')).rejects.toMatchObject({
      code: 'REPLAY_TIMESTAMP',
    });
  });

  it('rejects future timestamps outside window', async () => {
    redisMock.set.mockResolvedValue('OK');
    const { validateReplay } = await import('../src/modules/bridge/bridge.service');

    const futureTimestamp = Date.now() + 6 * 60 * 1000;
    await expect(validateReplay(futureTimestamp, 'fresh-nonce')).rejects.toMatchObject({
      code: 'REPLAY_TIMESTAMP',
    });
  });
});
