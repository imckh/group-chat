import { FastifyInstance } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { PrismaClient } from '@prisma/client';
import { authenticate } from '../../middleware/authenticate';
import { requireSuperAdmin } from '../../middleware/super-admin';
import { wsBroadcaster } from '../../core/ws-broadcaster';

const prisma = new PrismaClient();

export async function superadminRoutes(fastify: FastifyInstance): Promise<void> {
  // GET /admin/users - 用户列表
  fastify.get('/users', {
    preHandler: [authenticate, requireSuperAdmin],
    handler: async (req, reply) => {
      const query = req.query as { page?: string; limit?: string; search?: string };

      const page = Math.max(1, parseInt(query.page ?? '1'));
      const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20')));
      const skip = (page - 1) * limit;

      const where = query.search
        ? { username: { contains: query.search, mode: 'insensitive' as const } }
        : {};

      const [users, total] = await Promise.all([
        prisma.user.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            username: true,
            systemRole: true,
            isBanned: true,
            bannedAt: true,
            createdAt: true,
            _count: { select: { memberships: true } },
          },
        }),
        prisma.user.count({ where }),
      ]);

      return reply.send({ users, total, page, limit });
    },
  });

  // PATCH /admin/users/:userId - 封禁/解封用户
  fastify.patch('/users/:userId', {
    preHandler: [authenticate, requireSuperAdmin],
    handler: async (req, reply) => {
      const { userId } = req.params as { userId: string };
      const operator = req.user as { sub: string };
      const body = req.body as { isBanned: boolean; reason?: string };

      if (typeof body.isBanned !== 'boolean') {
        return reply
          .status(400)
          .send({ code: 'VALIDATION_ERROR', message: 'isBanned 必须是布尔值' });
      }

      if (userId === operator.sub) {
        return reply.status(400).send({ code: 'CANNOT_BAN_SELF', message: '不能封禁自己' });
      }

      const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!target) {
        return reply.status(404).send({ code: 'USER_NOT_FOUND', message: '用户不存在' });
      }

      const action = body.isBanned ? 'ban_user' : 'unban_user';
      const updateData = body.isBanned
        ? { isBanned: true, bannedAt: new Date(), bannedBy: operator.sub }
        : { isBanned: false, bannedAt: null, bannedBy: null };

      await prisma.$transaction([
        prisma.user.update({ where: { id: userId }, data: updateData }),
        prisma.adminAuditLog.create({
          data: {
            id: uuidv4(),
            operatorId: operator.sub,
            action,
            targetId: userId,
            meta: body.reason ? { reason: body.reason } : undefined,
          },
        }),
      ]);

      return reply.send({ success: true });
    },
  });

  // GET /admin/rooms - 全局房间列表
  fastify.get('/rooms', {
    preHandler: [authenticate, requireSuperAdmin],
    handler: async (req, reply) => {
      const query = req.query as { page?: string; limit?: string; search?: string };

      const page = Math.max(1, parseInt(query.page ?? '1'));
      const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20')));
      const skip = (page - 1) * limit;

      const where = query.search
        ? { name: { contains: query.search, mode: 'insensitive' as const } }
        : {};

      const [rooms, total] = await Promise.all([
        prisma.room.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            visibility: true,
            isActive: true,
            closedAt: true,
            createdAt: true,
            createdBy: true,
            _count: { select: { members: true, messages: true } },
          },
        }),
        prisma.room.count({ where }),
      ]);

      return reply.send({ rooms, total, page, limit });
    },
  });

  // PATCH /admin/rooms/:roomId - 开启/关闭房间
  fastify.patch('/rooms/:roomId', {
    preHandler: [authenticate, requireSuperAdmin],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const operator = req.user as { sub: string };
      const body = req.body as { isActive: boolean };

      if (typeof body.isActive !== 'boolean') {
        return reply
          .status(400)
          .send({ code: 'VALIDATION_ERROR', message: 'isActive 必须是布尔值' });
      }

      const room = await prisma.room.findUnique({ where: { id: roomId }, select: { id: true } });
      if (!room) {
        return reply.status(404).send({ code: 'ROOM_NOT_FOUND', message: '房间不存在' });
      }

      const action = body.isActive ? 'reopen_room' : 'close_room';

      if (!body.isActive) {
        await prisma.$transaction([
          prisma.room.update({
            where: { id: roomId },
            data: { isActive: false, closedAt: new Date() },
          }),
          prisma.pluginTask.updateMany({
            where: { roomId, status: 'pending' },
            data: { status: 'cancelled' },
          }),
          prisma.adminAuditLog.create({
            data: { id: uuidv4(), operatorId: operator.sub, action, roomId, targetId: roomId },
          }),
        ]);

        wsBroadcaster.broadcastToRoom(roomId, { type: 'room_closed', roomId });
      } else {
        await prisma.$transaction([
          prisma.room.update({
            where: { id: roomId },
            data: { isActive: true, closedAt: null },
          }),
          prisma.adminAuditLog.create({
            data: { id: uuidv4(), operatorId: operator.sub, action, roomId, targetId: roomId },
          }),
        ]);
      }

      return reply.send({ success: true });
    },
  });

  // GET /admin/plugins - 全局插件列表
  fastify.get('/plugins', {
    preHandler: [authenticate, requireSuperAdmin],
    handler: async (req, reply) => {
      const query = req.query as { page?: string; limit?: string; search?: string };

      const page = Math.max(1, parseInt(query.page ?? '1'));
      const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20')));
      const skip = (page - 1) * limit;

      const where = query.search
        ? { pluginId: { contains: query.search, mode: 'insensitive' as const } }
        : {};

      const [plugins, total] = await Promise.all([
        prisma.pluginRegistration.findMany({
          where,
          skip,
          take: limit,
          orderBy: { registeredAt: 'desc' },
        }),
        prisma.pluginRegistration.count({ where }),
      ]);

      const userIds = [...new Set(plugins.map((p) => p.userId).filter(Boolean))];
      const users = await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, username: true },
      });
      const userMap = new Map(users.map((u) => [u.id, u.username]));

      return reply.send({
        plugins: plugins.map((p) => ({
          id: p.id,
          pluginId: p.pluginId,
          userId: p.userId,
          serverUrl: p.serverUrl,
          isActive: p.isActive,
          registeredAt: p.registeredAt,
          lastSeenAt: p.lastSeenAt,
          ownerUsername: userMap.get(p.userId) ?? null,
        })),
        total,
        page,
        limit,
      });
    },
  });

  // PATCH /admin/plugins/:pluginId - 封禁/解封插件
  fastify.patch('/plugins/:pluginId', {
    preHandler: [authenticate, requireSuperAdmin],
    handler: async (req, reply) => {
      const { pluginId } = req.params as { pluginId: string };
      const operator = req.user as { sub: string };
      const body = req.body as { isActive: boolean };

      if (typeof body.isActive !== 'boolean') {
        return reply
          .status(400)
          .send({ code: 'VALIDATION_ERROR', message: 'isActive 必须是布尔值' });
      }

      const plugin = await prisma.pluginRegistration.findUnique({
        where: { pluginId },
        select: { id: true },
      });
      if (!plugin) {
        return reply.status(404).send({ code: 'PLUGIN_NOT_FOUND', message: '插件不存在' });
      }

      const action = body.isActive ? 'unban_plugin' : 'ban_plugin';

      await prisma.$transaction([
        prisma.pluginRegistration.update({
          where: { pluginId },
          data: { isActive: body.isActive },
        }),
        prisma.adminAuditLog.create({
          data: { id: uuidv4(), operatorId: operator.sub, action, targetId: pluginId },
        }),
      ]);

      return reply.send({ success: true });
    },
  });

  // GET /admin/audit-logs - 全局审计日志
  fastify.get('/audit-logs', {
    preHandler: [authenticate, requireSuperAdmin],
    handler: async (req, reply) => {
      const query = req.query as {
        page?: string;
        limit?: string;
        action?: string;
        startDate?: string;
        endDate?: string;
      };

      const page = Math.max(1, parseInt(query.page ?? '1'));
      const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20')));
      const skip = (page - 1) * limit;

      const where: {
        action?: string;
        createdAt?: { gte?: Date; lte?: Date };
      } = {};

      if (query.action) where.action = query.action;
      if (query.startDate || query.endDate) {
        where.createdAt = {};
        if (query.startDate) where.createdAt.gte = new Date(query.startDate);
        if (query.endDate) where.createdAt.lte = new Date(query.endDate);
      }

      const [logs, total] = await Promise.all([
        prisma.adminAuditLog.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        prisma.adminAuditLog.count({ where }),
      ]);

      const operatorIds = [...new Set(logs.map((l) => l.operatorId))];
      const users = await prisma.user.findMany({
        where: { id: { in: operatorIds } },
        select: { id: true, username: true },
      });
      const userMap = new Map(users.map((u) => [u.id, u.username]));

      return reply.send({
        logs: logs.map((l) => ({
          id: l.id,
          roomId: l.roomId,
          operatorId: l.operatorId,
          operatorUsername: userMap.get(l.operatorId) ?? null,
          action: l.action,
          targetId: l.targetId,
          meta: l.meta,
          createdAt: l.createdAt,
        })),
        total,
        page,
        limit,
      });
    },
  });
}
