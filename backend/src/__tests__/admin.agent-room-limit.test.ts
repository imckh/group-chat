/**
 * Agent 单房间限制单元测试
 *
 * 覆盖 admin.routes.ts POST /:roomId/plugins 的三种场景：
 * 1. 首次注册：pluginId 注册到 roomA，成功
 * 2. 幂等重复注册：pluginId 再次注册到 roomA，返回 409 + PLUGIN_ALREADY_ADDED
 * 3. 跨房间注册：pluginId 已在 roomA，尝试注册到 roomB，返回 409 + AGENT_ALREADY_IN_ROOM
 *
 * 注：PLUGIN_ALREADY_ADDED 是同房间重复，AGENT_ALREADY_IN_ROOM 是跨房间冲突
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { v4 as uuidv4 } from 'uuid';

// ── Prisma mock ────────────────────────────────────────────────────────────────
const prismaMock = vi.hoisted(() => ({
  pluginRegistration: {
    findUnique: vi.fn(),
  },
  roomPlugin: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
  },
  adminAuditLog: {
    create: vi.fn(),
  },
  $transaction: vi.fn(),
}));

vi.mock('@prisma/client', () => ({
  PrismaClient: vi.fn(() => prismaMock),
}));

// ── WebSocket broadcaster mock ─────────────────────────────────────────────────
vi.mock('../core/ws-broadcaster', () => ({
  wsBroadcaster: {
    broadcastToRoom: vi.fn(),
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

// ── 构建测试 app ──────────────────────────────────────────────────────────────
async function buildApp() {
  const app = Fastify();
  await app.register(adminRoutes, { prefix: '/rooms' });
  return app;
}

// ─────────────────────────────────────────────────────────────────────────────
// Agent 单房间限制测试
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent 单房间限制 - POST /rooms/:roomId/plugins', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const roomA = uuidv4();
  const roomB = uuidv4();
  const pluginId = uuidv4();
  const newRoomPlugin = { id: uuidv4(), roomId: roomA, pluginId, addedBy: 'admin-user-id' };

  beforeEach(async () => {
    vi.clearAllMocks();
    app = await buildApp();

    // 默认：插件已注册且活跃
    prismaMock.pluginRegistration.findUnique.mockResolvedValue({
      pluginId,
      isActive: true,
    });

    // 默认：$transaction 执行并返回 roomPlugin
    prismaMock.$transaction.mockImplementation(
      async (fn: (tx: typeof prismaMock) => Promise<unknown>) => {
        const txMock = {
          roomPlugin: { create: vi.fn().mockResolvedValue(newRoomPlugin) },
          adminAuditLog: { create: vi.fn().mockResolvedValue({}) },
        };
        return fn(txMock as unknown as typeof prismaMock);
      }
    );
  });

  it('1. 首次注册：pluginId 注册到 roomA，应成功返回 201', async () => {
    // 同房间无重复
    prismaMock.roomPlugin.findUnique.mockResolvedValue(null);
    // 其他房间无冲突
    prismaMock.roomPlugin.findFirst.mockResolvedValue(null);

    const res = await app.inject({
      method: 'POST',
      url: `/rooms/${roomA}/plugins`,
      headers: { authorization: 'Bearer test-token' },
      payload: { pluginId },
    });

    expect(res.statusCode).toBe(201);
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
  });

  it('2. 幂等重复注册：pluginId 再次注册到 roomA，应返回 409 + PLUGIN_ALREADY_ADDED', async () => {
    // 同房间已存在
    prismaMock.roomPlugin.findUnique.mockResolvedValue({
      roomId: roomA,
      pluginId,
    });

    const res = await app.inject({
      method: 'POST',
      url: `/rooms/${roomA}/plugins`,
      headers: { authorization: 'Bearer test-token' },
      payload: { pluginId },
    });

    expect(res.statusCode).toBe(409);
    const body = JSON.parse(res.payload);
    expect(body.code).toBe('PLUGIN_ALREADY_ADDED');
    // 不应进入事务
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('3. 跨房间注册：pluginId 已在 roomA，注册到 roomB 应返回 409 + AGENT_ALREADY_IN_ROOM', async () => {
    // roomB 中无重复
    prismaMock.roomPlugin.findUnique.mockResolvedValue(null);
    // 但已在其他房间（roomA）存在
    prismaMock.roomPlugin.findFirst.mockResolvedValue({
      roomId: roomA,
      pluginId,
    });

    const res = await app.inject({
      method: 'POST',
      url: `/rooms/${roomB}/plugins`,
      headers: { authorization: 'Bearer test-token' },
      payload: { pluginId },
    });

    expect(res.statusCode).toBe(409);
    const body = JSON.parse(res.payload);
    expect(body.code).toBe('AGENT_ALREADY_IN_ROOM');
    // 不应进入事务
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('4. 插件不存在：应返回 404 + PLUGIN_NOT_FOUND', async () => {
    prismaMock.pluginRegistration.findUnique.mockResolvedValue(null);

    const res = await app.inject({
      method: 'POST',
      url: `/rooms/${roomA}/plugins`,
      headers: { authorization: 'Bearer test-token' },
      payload: { pluginId },
    });

    expect(res.statusCode).toBe(404);
    const body = JSON.parse(res.payload);
    expect(body.code).toBe('PLUGIN_NOT_FOUND');
  });

  it('5. pluginId 缺失：应返回 400 + VALIDATION_ERROR', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/rooms/${roomA}/plugins`,
      headers: { authorization: 'Bearer test-token' },
      payload: {},
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.payload);
    expect(body.code).toBe('VALIDATION_ERROR');
  });
});
