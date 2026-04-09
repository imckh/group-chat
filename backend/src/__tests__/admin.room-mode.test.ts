/**
 * 房间模式切换单元测试
 *
 * 覆盖 admin.routes.ts PATCH /:roomId 的模式切换场景：
 * 1. speakMode 合法值：mixed / human_only / agent_only
 * 2. agentReadMode 合法值：all / mention_only
 * 3. speakMode 非法值：返回 400 + VALIDATION_ERROR
 * 4. agentReadMode 非法值：返回 400 + VALIDATION_ERROR
 * 5. 同时切换两个模式：一次请求成功
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { v4 as uuidv4 } from 'uuid';

// ── Prisma mock ────────────────────────────────────────────────────────────────
const prismaMock = vi.hoisted(() => ({
  room: {
    update: vi.fn(),
  },
}));

vi.mock('@prisma/client', () => ({
  PrismaClient: vi.fn(() => prismaMock),
}));

// ── WebSocket broadcaster mock ─────────────────────────────────────────────────
const broadcastMock = vi.hoisted(() => vi.fn());
vi.mock('../core/ws-broadcaster', () => ({
  wsBroadcaster: {
    broadcastToRoom: broadcastMock,
  },
}));

// ── middleware mock ────────────────────────────────────────────────────────────
vi.mock('../middleware/authenticate', () => ({
  authenticate: vi.fn(async (req: { user?: unknown }) => {
    req.user = { sub: 'admin-user-id' };
  }),
}));

vi.mock('../middleware/room-admin', () => ({
  requireRoomAdmin: vi.fn(async () => {}),
}));

import Fastify from 'fastify';
import { adminRoutes } from '../modules/rooms/admin.routes';

async function buildApp() {
  const app = Fastify();
  await app.register(adminRoutes, { prefix: '/rooms' });
  return app;
}

// ── 基础房间数据工厂 ──────────────────────────────────────────────────────────
function makeRoom(overrides: Record<string, unknown> = {}) {
  return {
    id: uuidv4(),
    name: 'Test Room',
    description: null,
    visibility: 'public',
    passwordHash: null,
    speakMode: 'mixed',
    agentReadMode: 'all',
    isActive: true,
    createdBy: 'admin-user-id',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 房间模式切换测试
// ─────────────────────────────────────────────────────────────────────────────
describe('房间模式切换 - PATCH /rooms/:roomId', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const roomId = uuidv4();

  beforeEach(async () => {
    vi.clearAllMocks();
    app = await buildApp();
  });

  // speakMode 测试
  describe('speakMode 切换', () => {
    it.each(['mixed', 'human_only', 'agent_only'])('speakMode=%s 应返回 200', async (speakMode) => {
      prismaMock.room.update.mockResolvedValue(makeRoom({ speakMode }));

      const res = await app.inject({
        method: 'PATCH',
        url: `/rooms/${roomId}`,
        headers: { authorization: 'Bearer test-token' },
        payload: { speakMode },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.payload);
      expect(body.speakMode).toBe(speakMode);
      expect(prismaMock.room.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: roomId },
          data: expect.objectContaining({ speakMode }),
        })
      );
    });

    it('speakMode 非法值应返回 400 + VALIDATION_ERROR', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/rooms/${roomId}`,
        headers: { authorization: 'Bearer test-token' },
        payload: { speakMode: 'invalid_mode' },
      });

      expect(res.statusCode).toBe(400);
      const body = JSON.parse(res.payload);
      expect(body.code).toBe('VALIDATION_ERROR');
      expect(prismaMock.room.update).not.toHaveBeenCalled();
    });
  });

  // agentReadMode 测试
  describe('agentReadMode 切换', () => {
    it.each(['all', 'mention_only'])('agentReadMode=%s 应返回 200', async (agentReadMode) => {
      prismaMock.room.update.mockResolvedValue(makeRoom({ agentReadMode }));

      const res = await app.inject({
        method: 'PATCH',
        url: `/rooms/${roomId}`,
        headers: { authorization: 'Bearer test-token' },
        payload: { agentReadMode },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.payload);
      expect(body.agentReadMode).toBe(agentReadMode);
      expect(prismaMock.room.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ agentReadMode }),
        })
      );
    });

    it('agentReadMode 非法值应返回 400 + VALIDATION_ERROR', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/rooms/${roomId}`,
        headers: { authorization: 'Bearer test-token' },
        payload: { agentReadMode: 'unknown' },
      });

      expect(res.statusCode).toBe(400);
      const body = JSON.parse(res.payload);
      expect(body.code).toBe('VALIDATION_ERROR');
      expect(prismaMock.room.update).not.toHaveBeenCalled();
    });
  });

  // 同时切换两个模式
  it('同时切换 speakMode 和 agentReadMode 应成功', async () => {
    const updatedRoom = makeRoom({ speakMode: 'human_only', agentReadMode: 'mention_only' });
    prismaMock.room.update.mockResolvedValue(updatedRoom);

    const res = await app.inject({
      method: 'PATCH',
      url: `/rooms/${roomId}`,
      headers: { authorization: 'Bearer test-token' },
      payload: { speakMode: 'human_only', agentReadMode: 'mention_only' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.speakMode).toBe('human_only');
    expect(body.agentReadMode).toBe('mention_only');
    expect(prismaMock.room.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          speakMode: 'human_only',
          agentReadMode: 'mention_only',
        }),
      })
    );
  });

  // 模式切换后广播 room_updated 事件
  it('成功切换后应广播 room_updated 事件', async () => {
    const updatedRoom = makeRoom({ speakMode: 'agent_only' });
    prismaMock.room.update.mockResolvedValue(updatedRoom);

    await app.inject({
      method: 'PATCH',
      url: `/rooms/${roomId}`,
      headers: { authorization: 'Bearer test-token' },
      payload: { speakMode: 'agent_only' },
    });

    expect(broadcastMock).toHaveBeenCalledWith(
      roomId,
      expect.objectContaining({
        type: 'room_updated',
        speakMode: 'agent_only',
      })
    );
  });
});
