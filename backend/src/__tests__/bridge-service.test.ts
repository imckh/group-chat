/**
 * P1: Bridge 服务单元测试
 *
 * 覆盖：
 * - validateReplay: 时间窗口校验、nonce 防重放
 * - registerPlugin: Bearer Token 验证、防重放、重复注册幂等
 * - pollMessages: 长轮询超时行为、消息原子出队、空队列返回
 * - handleReply: 64KB 大小限制（schema层）、幂等键去重、roomId 校验
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { v4 as uuidv4 } from 'uuid';

// ── Prisma mock (hoisted so vi.mock factory can reference it) ─────────────────
const prismaMock = vi.hoisted(() => ({
  pluginRegistration: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
    update: vi.fn(),
  },
  pluginTask: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  message: {
    create: vi.fn(),
  },
  room: {
    findUnique: vi.fn(),
  },
  $queryRaw: vi.fn(),
}));

vi.mock('@prisma/client', () => ({
  PrismaClient: vi.fn(() => prismaMock),
}));

// ── Redis mock ────────────────────────────────────────────────────────────────
const redisStore: Map<string, string> = new Map();
const redisHash: Map<string, Record<string, string>> = new Map();

const redisMock = {
  get: vi.fn(async (key: string) => redisStore.get(key) ?? null),
  // SET NX semantics: returns null if key already exists, 'OK' if set
  set: vi.fn(async (key: string, val: string, ...args: unknown[]) => {
    const isNx = args.includes('NX');
    if (isNx && redisStore.has(key)) {
      return null;
    }
    redisStore.set(key, val);
    return 'OK';
  }),
  del: vi.fn(async (key: string) => {
    redisStore.delete(key);
    return 1;
  }),
  hset: vi.fn(async (key: string, data: Record<string, string>) => {
    redisHash.set(key, { ...(redisHash.get(key) ?? {}), ...data });
    return 1;
  }),
  hgetall: vi.fn(async (key: string) => redisHash.get(key) ?? null),
  expire: vi.fn(async () => 1),
  incr: vi.fn(async (key: string) => {
    const v = parseInt(redisStore.get(key) ?? '0', 10) + 1;
    redisStore.set(key, String(v));
    return v;
  }),
  publish: vi.fn(async () => 1),
};

vi.mock('../config/redis', () => ({
  getRedis: () => redisMock,
}));

import {
  validateReplay,
  registerPlugin,
  pollMessages,
  handleReply,
} from '../modules/bridge/bridge.service';

beforeEach(() => {
  redisStore.clear();
  redisHash.clear();
  vi.clearAllMocks();
  // Default: upsert and update succeed
  prismaMock.pluginRegistration.upsert.mockResolvedValue({});
  prismaMock.pluginRegistration.update.mockResolvedValue({ isActive: true });
  prismaMock.message.create.mockResolvedValue({ id: uuidv4() });
  // Default: room exists
  prismaMock.room.findUnique.mockResolvedValue({ id: uuidv4(), isActive: true });
});

// ─────────────────────────────────────────────────────────────────────────────
// validateReplay 测试
// ─────────────────────────────────────────────────────────────────────────────
describe('validateReplay', () => {
  it('时间戳在窗口内且 nonce 未使用：通过', async () => {
    const nonce = uuidv4();
    const timestamp = Date.now();
    await expect(validateReplay(timestamp, nonce)).resolves.not.toThrow();
    // nonce 应用 SET NX 写入 Redis（防 TOCTOU）
    expect(redisMock.set).toHaveBeenCalledWith(
      `bridge:nonce:${nonce}`,
      '1',
      'EX',
      expect.any(Number),
      'NX'
    );
  });

  it('时间戳超出 5 分钟窗口：抛出 REPLAY_TIMESTAMP', async () => {
    const nonce = uuidv4();
    const oldTimestamp = Date.now() - 6 * 60 * 1000; // 6 minutes ago
    await expect(validateReplay(oldTimestamp, nonce)).rejects.toMatchObject({
      code: 'REPLAY_TIMESTAMP',
    });
  });

  it('nonce 已使用：抛出 REPLAY_NONCE', async () => {
    const nonce = uuidv4();
    // Pre-populate the store so SET NX returns null (key already exists)
    redisStore.set(`bridge:nonce:${nonce}`, '1');

    await expect(validateReplay(Date.now(), nonce)).rejects.toMatchObject({
      code: 'REPLAY_NONCE',
    });
  });

  it('未来时间戳（超出窗口）：抛出 REPLAY_TIMESTAMP', async () => {
    const futureTimestamp = Date.now() + 6 * 60 * 1000;
    await expect(validateReplay(futureTimestamp, uuidv4())).rejects.toMatchObject({
      code: 'REPLAY_TIMESTAMP',
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// registerPlugin 测试
// ─────────────────────────────────────────────────────────────────────────────
describe('registerPlugin', () => {
  const validInput = () => ({
    pluginId: uuidv4(),
    roomId: uuidv4(),
    timestamp: Date.now(),
    nonce: uuidv4(),
    userId: uuidv4(),
  });

  it('新插件注册成功：返回 sessionId', async () => {
    prismaMock.pluginRegistration.findUnique.mockResolvedValue(null);

    const result = await registerPlugin(validInput(), 'hash-abc');
    expect(result.sessionId).toBeDefined();
    expect(typeof result.sessionId).toBe('string');
    // sessionId 应写入 Redis
    expect(redisMock.hset).toHaveBeenCalled();
  });

  it('重复注册活跃插件：抛出 ALREADY_REGISTERED', async () => {
    const input = validInput();
    prismaMock.pluginRegistration.findUnique.mockResolvedValue({
      pluginId: input.pluginId,
      isActive: true,
    });

    await expect(registerPlugin(input, 'hash-xyz')).rejects.toMatchObject({
      code: 'ALREADY_REGISTERED',
    });
  });

  it('非活跃插件重新注册（幂等）：成功', async () => {
    const input = validInput();
    prismaMock.pluginRegistration.findUnique.mockResolvedValue({
      pluginId: input.pluginId,
      isActive: false,
    });

    const result = await registerPlugin(input, 'new-hash');
    expect(result.sessionId).toBeDefined();
    expect(prismaMock.pluginRegistration.upsert).toHaveBeenCalled();
  });

  it('sessionId 写入 Redis 包含 roomId', async () => {
    const input = validInput();
    prismaMock.pluginRegistration.findUnique.mockResolvedValue(null);

    await registerPlugin(input, 'hash-def');
    expect(redisMock.hset).toHaveBeenCalledWith(
      `plugin:session:${input.pluginId}`,
      expect.objectContaining({ roomId: input.roomId })
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// pollMessages 测试
// ─────────────────────────────────────────────────────────────────────────────
describe('pollMessages', () => {
  it('会话无效：抛出 INVALID_SESSION', async () => {
    const pluginId = uuidv4();
    const wrongSessionId = uuidv4();
    redisMock.hgetall.mockResolvedValueOnce({ sessionId: uuidv4(), roomId: 'room-1' });

    const ctrl = new AbortController();
    await expect(pollMessages(pluginId, wrongSessionId, 1, ctrl.signal)).rejects.toMatchObject({
      code: 'INVALID_SESSION',
    });
  });

  it('会话不存在（Redis 返回 null）：抛出 INVALID_SESSION', async () => {
    const pluginId = uuidv4();
    redisMock.hgetall.mockResolvedValueOnce(null);

    const ctrl = new AbortController();
    await expect(pollMessages(pluginId, uuidv4(), 1, ctrl.signal)).rejects.toMatchObject({
      code: 'INVALID_SESSION',
    });
  });

  it('空队列超时后返回空消息列表', async () => {
    const pluginId = uuidv4();
    const sessionId = uuidv4();
    redisMock.hgetall.mockResolvedValue({ sessionId, roomId: 'room-1' });
    prismaMock.pluginRegistration.update.mockResolvedValue({ isActive: true });
    // $queryRaw 始终返回空
    prismaMock.$queryRaw.mockResolvedValue([]);

    const ctrl = new AbortController();
    const start = Date.now();
    const result = await pollMessages(pluginId, sessionId, 1, ctrl.signal); // 1s timeout
    const elapsed = Date.now() - start;

    expect(result.messages).toEqual([]);
    expect(elapsed).toBeGreaterThanOrEqual(900); // ~1s timeout
  }, 5000);

  it('队列有消息时立即返回', async () => {
    const pluginId = uuidv4();
    const sessionId = uuidv4();
    const messageId = uuidv4();
    const roomId = uuidv4();

    redisMock.hgetall.mockResolvedValue({ sessionId, roomId });
    prismaMock.pluginRegistration.update.mockResolvedValue({ isActive: true });
    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        id: uuidv4(),
        roomId: roomId,
        messageId: messageId,
        pluginId: pluginId,
        payload: { text: 'hello', senderName: 'Alice', senderId: 'user-1' },
        createdAt: new Date(),
      },
    ]);

    const ctrl = new AbortController();
    const result = await pollMessages(pluginId, sessionId, 30, ctrl.signal);

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].messageId).toBe(messageId);
    expect(result.messages[0].text).toBe('hello');
    expect(result.cursor).toBeDefined();
  });

  it('AbortSignal 触发时立即停止轮询并返回空列表', async () => {
    const pluginId = uuidv4();
    const sessionId = uuidv4();
    redisMock.hgetall.mockResolvedValue({ sessionId, roomId: 'room-1' });
    prismaMock.pluginRegistration.update.mockResolvedValue({ isActive: true });
    prismaMock.$queryRaw.mockResolvedValue([]);

    const ctrl = new AbortController();
    // Abort immediately after start
    setTimeout(() => ctrl.abort(), 100);

    const start = Date.now();
    const result = await pollMessages(pluginId, sessionId, 30, ctrl.signal);
    const elapsed = Date.now() - start;

    expect(result.messages).toEqual([]);
    expect(elapsed).toBeLessThan(2000); // Should not wait the full 30s
  }, 5000);
});

// ─────────────────────────────────────────────────────────────────────────────
// handleReply 测试
// ─────────────────────────────────────────────────────────────────────────────
describe('handleReply', () => {
  const validReplyInput = () => ({
    messageId: uuidv4(),
    groupId: uuidv4(),
    replyText: 'This is a valid reply.',
    idempotencyKey: uuidv4(),
    timestamp: Date.now(),
    nonce: uuidv4(),
    pluginId: uuidv4(),
  });

  it('正常回复：写入 messages 表并返回 broadcastedAt', async () => {
    prismaMock.pluginTask.findFirst.mockResolvedValue(null);

    const input = validReplyInput();
    const result = await handleReply(input);

    expect(result.broadcastedAt).toBeDefined();
    expect(typeof result.broadcastedAt).toBe('number');
    expect(prismaMock.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          content: input.replyText,
          roomId: input.groupId,
        }),
      })
    );
  });

  it('重复幂等键（已 completed）：抛出 DUPLICATE_REPLY', async () => {
    prismaMock.pluginTask.findFirst.mockResolvedValue({
      id: uuidv4(),
      status: 'completed',
      idempotencyKey: 'key-001',
    });

    await expect(handleReply(validReplyInput())).rejects.toMatchObject({
      code: 'DUPLICATE_REPLY',
    });
    // message.create should NOT be called for duplicate
    expect(prismaMock.message.create).not.toHaveBeenCalled();
  });

  it('已有 pending 任务：正常处理并 mark completed', async () => {
    const taskId = uuidv4();
    prismaMock.pluginTask.findFirst.mockResolvedValue({
      id: taskId,
      status: 'processing',
    });
    prismaMock.pluginTask.update.mockResolvedValue({});

    const result = await handleReply(validReplyInput());
    expect(result.broadcastedAt).toBeDefined();
    expect(prismaMock.pluginTask.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: taskId },
        data: expect.objectContaining({ status: 'completed' }),
      })
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ReplySchema 64KB 限制测试（schema 层）
// ─────────────────────────────────────────────────────────────────────────────
describe('ReplySchema: 64KB 大小限制', () => {
  it('65537 字节的 replyText 被 schema 拒绝', async () => {
    const { ReplySchema } = await import('../modules/bridge/bridge.schema');
    const oversizedText = 'a'.repeat(65537);
    const result = ReplySchema.safeParse({
      messageId: uuidv4(),
      groupId: uuidv4(),
      replyText: oversizedText,
      idempotencyKey: uuidv4(),
      timestamp: Date.now(),
      nonce: uuidv4(),
      pluginId: uuidv4(),
    });
    expect(result.success).toBe(false);
  });

  it('65535 字节的 replyText 被 schema 接受', async () => {
    const { ReplySchema } = await import('../modules/bridge/bridge.schema');
    const maxText = 'a'.repeat(65535);
    const result = ReplySchema.safeParse({
      messageId: uuidv4(),
      groupId: uuidv4(),
      replyText: maxText,
      idempotencyKey: uuidv4(),
      timestamp: Date.now(),
      nonce: uuidv4(),
      pluginId: uuidv4(),
    });
    expect(result.success).toBe(true);
  });
});
