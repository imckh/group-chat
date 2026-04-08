import { FastifyInstance } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { PrismaClient } from '@prisma/client';
import { authenticate } from '../../middleware/authenticate';
import { CreateRoomSchema, ListRoomsQuerySchema } from './rooms.schema';
import { createRoom, listRooms, getRoom, joinRoom } from './rooms.service';
import type { JoinRoomError } from './rooms.service';
import { wsBroadcaster } from '../../core/ws-broadcaster';

const prisma = new PrismaClient();

export async function roomsRoutes(fastify: FastifyInstance): Promise<void> {
  // GET /rooms
  fastify.get('/', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const parsed = ListRoomsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0].message,
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }
      const result = await listRooms(parsed.data);
      return reply.send(result);
    },
  });

  // POST /rooms
  fastify.post('/', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const parsed = CreateRoomSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0].message,
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }
      const user = req.user as { sub: string };
      const room = await createRoom(parsed.data, user.sub);
      return reply.status(201).send(room);
    },
  });

  // GET /rooms/:roomId
  fastify.get('/:roomId', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const room = await getRoom(roomId);
      if (!room) {
        return reply.status(404).send({
          code: 'ROOM_NOT_FOUND',
          message: '房间不存在',
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }
      return reply.send(room);
    },
  });

  // GET /rooms/:roomId/messages
  fastify.get('/:roomId/messages', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const query = req.query as { limit?: string; cursor?: string };
      const limit = Math.min(parseInt(query.limit ?? '50'), 100);
      const where = query.cursor
        ? { roomId, createdAt: { lt: new Date(query.cursor) }, deletedAt: null }
        : { roomId, deletedAt: null };
      const messages = await prisma.message.findMany({
        where,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          roomId: true,
          senderId: true,
          senderType: true,
          senderName: true,
          content: true,
          mentions: true,
          clientMsgId: true,
          createdAt: true,
        },
      });
      return reply.send({
        messages,
        nextCursor:
          messages.length === limit ? messages[messages.length - 1].createdAt.toISOString() : null,
      });
    },
  });

  // GET /rooms/:roomId/members
  fastify.get('/:roomId/members', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const [members, plugins] = await Promise.all([
        prisma.roomMember.findMany({
          where: { roomId },
          include: { user: { select: { id: true, username: true } } },
        }),
        prisma.roomPlugin.findMany({ where: { roomId, isEnabled: true } }),
      ]);

      // 联查插件注册信息，获取 displayName
      const pluginIds = plugins.map((p) => p.pluginId);
      const registrations =
        pluginIds.length > 0
          ? await prisma.pluginRegistration.findMany({
              where: { pluginId: { in: pluginIds } },
              select: { pluginId: true, displayName: true },
            })
          : [];
      const regMap = new Map(registrations.map((r) => [r.pluginId, r.displayName]));

      const humanMembers = members.map((m) => ({
        id: m.userId,
        username: m.user.username,
        nickname: m.nickname ?? null,
        displayName: m.nickname ?? m.user.username,
        role: m.role,
        joinedAt: m.joinedAt,
        mutedUntil: m.mutedUntil ?? null,
        isBanned: m.isBanned,
        isAgent: false,
      }));
      const agentMembers = plugins.map((p) => ({
        id: p.pluginId,
        username: regMap.get(p.pluginId) ?? p.pluginId.slice(0, 8),
        nickname: null,
        displayName: regMap.get(p.pluginId) ?? p.pluginId.slice(0, 8),
        role: 'agent',
        joinedAt: p.addedAt,
        mutedUntil: null,
        isBanned: false,
        isAgent: true,
      }));
      return reply.send({ members: [...humanMembers, ...agentMembers] });
    },
  });

  // DELETE /rooms/:roomId/members/me - 主动退出房间
  fastify.delete('/:roomId/members/me', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const user = req.user as { sub: string };

      const member = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId: user.sub } },
      });
      if (!member) {
        return reply.status(404).send({ code: 'MEMBER_NOT_FOUND', message: '您不在该房间中' });
      }

      // 唯一 admin 不允许退出
      if (member.role === 'admin') {
        const adminCount = await prisma.roomMember.count({
          where: { roomId, role: 'admin' },
        });
        if (adminCount <= 1) {
          return reply.status(400).send({
            code: 'LAST_ADMIN',
            message: '您是唯一管理员，请先转让管理员权限再退出',
          });
        }
      }

      await prisma.roomMember.delete({
        where: { roomId_userId: { roomId, userId: user.sub } },
      });

      wsBroadcaster.broadcastToRoom(roomId, {
        type: 'member_left',
        userId: user.sub,
        roomId,
      });

      return reply.send({ success: true });
    },
  });

  // GET /rooms/:roomId/my-role
  fastify.get('/:roomId/my-role', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const user = req.user as { sub: string };

      const [member, room] = await Promise.all([
        prisma.roomMember.findUnique({
          where: { roomId_userId: { roomId, userId: user.sub } },
        }),
        prisma.room.findUnique({ where: { id: roomId }, select: { createdBy: true } }),
      ]);

      if (!member || !room) {
        return reply.status(404).send({ code: 'MEMBER_NOT_FOUND', message: '用户不在该房间' });
      }

      return reply.send({ role: member.role, ownerId: room.createdBy });
    },
  });

  // POST /rooms/:roomId/join
  fastify.post('/:roomId/join', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const user = req.user as { sub: string };
      const body = req.body as { password?: string } | undefined;
      const room = await getRoom(roomId);
      if (!room) {
        return reply.status(404).send({
          code: 'ROOM_NOT_FOUND',
          message: '房间不存在',
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }
      const err = await joinRoom(roomId, user.sub, body?.password);
      if (err) {
        const statusMap: Record<JoinRoomError, number> = {
          ROOM_BANNED: 403,
          WRONG_PASSWORD: 403,
        };
        const messageMap: Record<JoinRoomError, string> = {
          ROOM_BANNED: '您已被封禁，无法加入该房间',
          WRONG_PASSWORD: '房间密码错误',
        };
        return reply
          .status(statusMap[err.error])
          .send({ code: err.error, message: messageMap[err.error] });
      }
      return reply.send({ success: true });
    },
  });
}
