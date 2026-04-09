import { FastifyInstance } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { authenticate } from '../../middleware/authenticate';
import { requireRoomAdmin } from '../../middleware/room-admin';
import { wsBroadcaster } from '../../core/ws-broadcaster';

const prisma = new PrismaClient();

export async function adminRoutes(fastify: FastifyInstance): Promise<void> {
  // DELETE /rooms/:roomId/members/:userId - 踢出成员
  fastify.delete('/:roomId/members/:userId', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId, userId } = req.params as { roomId: string; userId: string };
      const operator = req.user as { sub: string };

      if (userId === operator.sub) {
        return reply.status(400).send({ code: 'CANNOT_KICK_SELF', message: '不能踢出自己' });
      }

      const target = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId } },
      });
      if (!target) {
        return reply.status(404).send({ code: 'MEMBER_NOT_FOUND', message: '成员不存在' });
      }

      await prisma.$transaction([
        prisma.roomMember.delete({ where: { roomId_userId: { roomId, userId } } }),
        prisma.adminAuditLog.create({
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action: 'kick_member',
            targetId: userId,
          },
        }),
      ]);

      wsBroadcaster.broadcastToRoom(roomId, {
        type: 'member_kicked',
        userId,
        roomId,
        reason: 'kicked',
      });

      return reply.send({ success: true });
    },
  });

  // POST /rooms/:roomId/members/:userId/ban - 封禁
  fastify.post('/:roomId/members/:userId/ban', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId, userId } = req.params as { roomId: string; userId: string };
      const operator = req.user as { sub: string };

      if (userId === operator.sub) {
        return reply.status(400).send({ code: 'CANNOT_BAN_SELF', message: '不能封禁自己' });
      }

      const target = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId } },
      });
      if (target?.role === 'admin') {
        return reply.status(403).send({ code: 'CANNOT_BAN_ADMIN', message: '不能封禁管理员' });
      }

      // 保留 RoomMember 记录并标记封禁（如果存在则更新，否则创建）
      await prisma.$transaction([
        prisma.roomMember.upsert({
          where: { roomId_userId: { roomId, userId } },
          update: { isBanned: true, bannedAt: new Date(), bannedBy: operator.sub },
          create: {
            roomId,
            userId,
            role: 'member',
            isBanned: true,
            bannedAt: new Date(),
            bannedBy: operator.sub,
          },
        }),
        prisma.adminAuditLog.create({
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action: 'ban_member',
            targetId: userId,
          },
        }),
      ]);

      wsBroadcaster.broadcastToRoom(roomId, {
        type: 'member_kicked',
        userId,
        roomId,
        reason: 'banned',
      });

      return reply.send({ success: true });
    },
  });

  // DELETE /rooms/:roomId/members/:userId/ban - 解封
  fastify.delete('/:roomId/members/:userId/ban', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId, userId } = req.params as { roomId: string; userId: string };

      const target = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId } },
      });
      if (!target || !target.isBanned) {
        return reply.status(404).send({ code: 'BAN_NOT_FOUND', message: '封禁记录不存在' });
      }

      const operator = req.user as { sub: string };

      await prisma.$transaction([
        prisma.roomMember.update({
          where: { roomId_userId: { roomId, userId } },
          data: { isBanned: false, bannedAt: null, bannedBy: null },
        }),
        prisma.adminAuditLog.create({
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action: 'unban_member',
            targetId: userId,
          },
        }),
      ]);

      return reply.send({ success: true });
    },
  });

  // POST /rooms/:roomId/members/:userId/mute - 禁言
  fastify.post('/:roomId/members/:userId/mute', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId, userId } = req.params as { roomId: string; userId: string };
      const operator = req.user as { sub: string };
      const body = req.body as { durationMinutes: number; reason?: string };

      if (!body.durationMinutes || body.durationMinutes < 1 || body.durationMinutes > 43200) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'durationMinutes 必须在 1-43200 之间',
        });
      }

      if (userId === operator.sub) {
        return reply.status(400).send({ code: 'CANNOT_MUTE_SELF', message: '不能禁言自己' });
      }

      const target = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId } },
      });
      if (!target) {
        return reply.status(404).send({ code: 'MEMBER_NOT_FOUND', message: '成员不存在' });
      }
      if (target.role === 'admin') {
        return reply.status(403).send({ code: 'CANNOT_MUTE_ADMIN', message: '不能禁言管理员' });
      }

      const mutedUntil = new Date(Date.now() + body.durationMinutes * 60 * 1000);

      await prisma.$transaction([
        prisma.roomMember.update({
          where: { roomId_userId: { roomId, userId } },
          data: { mutedUntil, mutedBy: operator.sub },
        }),
        prisma.adminAuditLog.create({
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action: 'mute_user',
            targetId: userId,
            meta: { durationMinutes: body.durationMinutes, reason: body.reason ?? null },
          },
        }),
      ]);

      return reply.send({ success: true, mutedUntil });
    },
  });

  // DELETE /rooms/:roomId/members/:userId/mute - 解禁
  fastify.delete('/:roomId/members/:userId/mute', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId, userId } = req.params as { roomId: string; userId: string };
      const operator = req.user as { sub: string };

      const target = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId } },
      });
      if (!target) {
        return reply.status(404).send({ code: 'MEMBER_NOT_FOUND', message: '成员不存在' });
      }

      await prisma.$transaction([
        prisma.roomMember.update({
          where: { roomId_userId: { roomId, userId } },
          data: { mutedUntil: null, mutedBy: null },
        }),
        prisma.adminAuditLog.create({
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action: 'unmute_user',
            targetId: userId,
          },
        }),
      ]);

      return reply.send({ success: true });
    },
  });

  // PATCH /rooms/:roomId/members/:userId/nickname - 修改昵称（本人或管理员）
  fastify.patch('/:roomId/members/:userId/nickname', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const { roomId, userId } = req.params as { roomId: string; userId: string };
      const operator = req.user as { sub: string };
      const body = req.body as { nickname?: string | null };

      // 权限：本人 或 管理员
      if (operator.sub !== userId) {
        const operatorMember = await prisma.roomMember.findUnique({
          where: { roomId_userId: { roomId, userId: operator.sub } },
        });
        if (!operatorMember || operatorMember.role !== 'admin') {
          return reply.status(403).send({ code: 'FORBIDDEN', message: '仅管理员或本人可修改昵称' });
        }
      }

      const target = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId } },
      });
      if (!target) {
        return reply.status(404).send({ code: 'MEMBER_NOT_FOUND', message: '成员不存在' });
      }

      const nickname = body.nickname?.trim() || null;
      if (nickname && nickname.length > 32) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', message: '昵称最长32个字符' });
      }

      await prisma.roomMember.update({
        where: { roomId_userId: { roomId, userId } },
        data: { nickname },
      });

      return reply.send({ success: true, nickname });
    },
  });

  // PATCH /rooms/:roomId/members/:userId/role - 角色变更
  fastify.patch('/:roomId/members/:userId/role', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId, userId } = req.params as { roomId: string; userId: string };
      const operator = req.user as { sub: string };
      const body = req.body as { role: 'admin' | 'member' };

      if (!['admin', 'member'].includes(body.role)) {
        return reply
          .status(400)
          .send({ code: 'VALIDATION_ERROR', message: 'role 必须是 admin 或 member' });
      }

      // 降级操作：检查是否是最后一个 admin
      if (body.role === 'member') {
        const adminCount = await prisma.roomMember.count({
          where: { roomId, role: 'admin' },
        });
        if (adminCount <= 1) {
          return reply.status(400).send({ code: 'LAST_ADMIN', message: '至少需要保留一名管理员' });
        }
      }

      const target = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId } },
      });
      if (!target) {
        return reply.status(404).send({ code: 'MEMBER_NOT_FOUND', message: '成员不存在' });
      }

      const action = body.role === 'admin' ? 'promote_member' : 'demote_member';

      await prisma.$transaction([
        prisma.roomMember.update({
          where: { roomId_userId: { roomId, userId } },
          data: { role: body.role },
        }),
        prisma.adminAuditLog.create({
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action,
            targetId: userId,
            meta: { newRole: body.role },
          },
        }),
      ]);

      return reply.send({ success: true });
    },
  });

  // PATCH /rooms/:roomId - 编辑房间
  fastify.patch('/:roomId', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const body = req.body as {
        name?: string;
        description?: string;
        visibility?: string;
        password?: string;
        speakMode?: string;
        agentReadMode?: string;
      };

      const allowedVisibility = ['public', 'private'];
      if (body.visibility && !allowedVisibility.includes(body.visibility)) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'visibility 必须是 public 或 private',
        });
      }

      const allowedSpeakModes = ['mixed', 'human_only', 'agent_only'];
      if (body.speakMode && !allowedSpeakModes.includes(body.speakMode)) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'speakMode 必须是 mixed、human_only 或 agent_only',
        });
      }

      const allowedAgentReadModes = ['all', 'mention_only'];
      if (body.agentReadMode && !allowedAgentReadModes.includes(body.agentReadMode)) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'agentReadMode 必须是 all 或 mention_only',
        });
      }

      const updateData: {
        name?: string;
        description?: string;
        visibility?: string;
        passwordHash?: string | null;
        speakMode?: string;
        agentReadMode?: string;
      } = {};
      if (body.name !== undefined) updateData.name = body.name;
      if (body.description !== undefined) updateData.description = body.description;
      if (body.visibility !== undefined) updateData.visibility = body.visibility;
      if (body.password !== undefined) {
        updateData.passwordHash = body.password ? await bcrypt.hash(body.password, 10) : null;
      }
      if (body.speakMode !== undefined) updateData.speakMode = body.speakMode;
      if (body.agentReadMode !== undefined) updateData.agentReadMode = body.agentReadMode;

      const room = await prisma.room.update({
        where: { id: roomId },
        data: updateData,
      });

      wsBroadcaster.broadcastToRoom(roomId, {
        type: 'room_updated',
        roomId,
        name: room.name,
        description: room.description,
        visibility: room.visibility,
        speakMode: room.speakMode,
        agentReadMode: room.agentReadMode,
      });

      const { passwordHash: _ph, ...roomData } = room;
      return reply.send({ ...roomData, hasPassword: !!room.passwordHash });
    },
  });

  // DELETE /rooms/:roomId - 关闭房间（软删除）
  fastify.delete('/:roomId', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const operator = req.user as { sub: string };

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
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action: 'close_room',
          },
        }),
      ]);

      wsBroadcaster.broadcastToRoom(roomId, { type: 'room_closed', roomId });

      return reply.send({ success: true });
    },
  });

  // DELETE /rooms/:roomId/messages/:messageId - 软删除消息
  fastify.delete('/:roomId/messages/:messageId', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId, messageId } = req.params as { roomId: string; messageId: string };
      const operator = req.user as { sub: string };

      const message = await prisma.message.findUnique({ where: { id: messageId } });
      if (!message || message.roomId !== roomId) {
        return reply.status(404).send({ code: 'MESSAGE_NOT_FOUND', message: '消息不存在' });
      }

      await prisma.$transaction([
        prisma.message.update({
          where: { id: messageId },
          data: { deletedAt: new Date(), deletedBy: operator.sub },
        }),
        prisma.adminAuditLog.create({
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action: 'remove_message',
            targetId: messageId,
          },
        }),
      ]);

      wsBroadcaster.broadcastToRoom(roomId, { type: 'message_deleted', roomId, messageId });

      return reply.send({ success: true });
    },
  });

  // POST /rooms/:roomId/announcements - 置顶公告
  fastify.post('/:roomId/announcements', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const operator = req.user as { sub: string };
      const body = req.body as { messageId: string };

      if (!body.messageId) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'messageId 必填' });
      }

      const message = await prisma.message.findUnique({ where: { id: body.messageId } });
      if (!message || message.roomId !== roomId || message.deletedAt) {
        return reply.status(404).send({ code: 'MESSAGE_NOT_FOUND', message: '消息不存在' });
      }

      await prisma.$transaction([
        prisma.message.updateMany({
          where: { roomId, isPinned: true },
          data: { isPinned: false },
        }),
        prisma.message.update({
          where: { id: body.messageId },
          data: { isPinned: true },
        }),
        prisma.adminAuditLog.create({
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action: 'pin_message',
            targetId: body.messageId,
          },
        }),
      ]);

      wsBroadcaster.broadcastToRoom(roomId, {
        type: 'room_announcement_updated',
        roomId,
        messageId: body.messageId,
        content: message.content,
        senderName: message.senderName,
      });

      return reply.send({ success: true });
    },
  });

  // DELETE /rooms/:roomId/announcements - 取消置顶
  fastify.delete('/:roomId/announcements', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const operator = req.user as { sub: string };

      await prisma.$transaction([
        prisma.message.updateMany({
          where: { roomId, isPinned: true },
          data: { isPinned: false },
        }),
        prisma.adminAuditLog.create({
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action: 'unpin_message',
          },
        }),
      ]);

      wsBroadcaster.broadcastToRoom(roomId, {
        type: 'room_announcement_updated',
        roomId,
        messageId: null,
      });

      return reply.send({ success: true });
    },
  });

  // GET /rooms/:roomId/plugins - 列出房间已授权插件
  fastify.get('/:roomId/plugins', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };

      const roomPlugins = await prisma.roomPlugin.findMany({
        where: { roomId },
      });

      const pluginIds = roomPlugins.map((rp) => rp.pluginId);
      const registrations = await prisma.pluginRegistration.findMany({
        where: { pluginId: { in: pluginIds } },
        select: { pluginId: true, serverUrl: true, isActive: true },
      });

      const regMap = new Map(registrations.map((r) => [r.pluginId, r]));

      return reply.send({
        plugins: roomPlugins.map((rp) => ({
          id: rp.id,
          pluginId: rp.pluginId,
          isEnabled: rp.isEnabled,
          addedBy: rp.addedBy,
          addedAt: rp.addedAt,
          serverUrl: regMap.get(rp.pluginId)?.serverUrl ?? null,
          isActive: regMap.get(rp.pluginId)?.isActive ?? false,
        })),
      });
    },
  });

  // POST /rooms/:roomId/plugins - 授权插件进入房间
  fastify.post('/:roomId/plugins', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const operator = req.user as { sub: string };
      const body = req.body as { pluginId: string };

      if (!body.pluginId) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'pluginId 必填' });
      }

      const registration = await prisma.pluginRegistration.findUnique({
        where: { pluginId: body.pluginId },
      });
      if (!registration || !registration.isActive) {
        return reply.status(404).send({ code: 'PLUGIN_NOT_FOUND', message: '插件不存在或已停用' });
      }

      const existing = await prisma.roomPlugin.findUnique({
        where: { roomId_pluginId: { roomId, pluginId: body.pluginId } },
      });
      if (existing) {
        return reply.status(409).send({ code: 'PLUGIN_ALREADY_ADDED', message: '插件已添加' });
      }

      const existingInOtherRoom = await prisma.roomPlugin.findFirst({
        where: { pluginId: body.pluginId, NOT: { roomId } },
      });
      if (existingInOtherRoom) {
        return reply.status(409).send({
          code: 'AGENT_ALREADY_IN_ROOM',
          message: 'Agent is already registered in another room. Remove it first.',
        });
      }

      const roomPlugin = await prisma.$transaction(async (tx) => {
        const rp = await tx.roomPlugin.create({
          data: {
            id: uuidv4(),
            roomId,
            pluginId: body.pluginId,
            addedBy: operator.sub,
          },
        });
        await tx.adminAuditLog.create({
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action: 'add_plugin',
            targetId: body.pluginId,
          },
        });
        return rp;
      });

      return reply.status(201).send(roomPlugin);
    },
  });

  // DELETE /rooms/:roomId/plugins/:pluginId - 撤销授权
  fastify.delete('/:roomId/plugins/:pluginId', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId, pluginId } = req.params as { roomId: string; pluginId: string };
      const operator = req.user as { sub: string };

      const existing = await prisma.roomPlugin.findUnique({
        where: { roomId_pluginId: { roomId, pluginId } },
      });
      if (!existing) {
        return reply.status(404).send({ code: 'PLUGIN_NOT_FOUND', message: '插件未授权' });
      }

      await prisma.$transaction([
        prisma.roomPlugin.delete({
          where: { roomId_pluginId: { roomId, pluginId } },
        }),
        prisma.adminAuditLog.create({
          data: {
            id: uuidv4(),
            roomId,
            operatorId: operator.sub,
            action: 'remove_plugin',
            targetId: pluginId,
          },
        }),
      ]);

      return reply.send({ success: true });
    },
  });

  // PATCH /rooms/:roomId/plugins/:pluginId - 启用/禁用插件
  fastify.patch('/:roomId/plugins/:pluginId', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId, pluginId } = req.params as { roomId: string; pluginId: string };
      const body = req.body as { isEnabled: boolean };

      if (typeof body.isEnabled !== 'boolean') {
        return reply
          .status(400)
          .send({ code: 'VALIDATION_ERROR', message: 'isEnabled 必须是布尔值' });
      }

      const existing = await prisma.roomPlugin.findUnique({
        where: { roomId_pluginId: { roomId, pluginId } },
      });
      if (!existing) {
        return reply.status(404).send({ code: 'PLUGIN_NOT_FOUND', message: '插件未授权' });
      }

      const updated = await prisma.roomPlugin.update({
        where: { roomId_pluginId: { roomId, pluginId } },
        data: { isEnabled: body.isEnabled },
      });

      return reply.send(updated);
    },
  });

  // PATCH /rooms/:roomId/agents/:pluginId/name - 修改 agent 显示名称
  fastify.patch('/:roomId/agents/:pluginId/name', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId, pluginId } = req.params as { roomId: string; pluginId: string };
      const body = req.body as { displayName: string };

      if (!body.displayName || typeof body.displayName !== 'string') {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'displayName 必填' });
      }
      const displayName = body.displayName.trim();
      if (displayName.length < 1 || displayName.length > 50) {
        return reply
          .status(400)
          .send({ code: 'VALIDATION_ERROR', message: 'displayName 长度必须在 1-50 字符之间' });
      }

      const roomPlugin = await prisma.roomPlugin.findUnique({
        where: { roomId_pluginId: { roomId, pluginId } },
      });
      if (!roomPlugin) {
        return reply
          .status(404)
          .send({ code: 'PLUGIN_NOT_FOUND', message: 'Agent 未授权或不在该房间' });
      }

      const registration = await prisma.pluginRegistration.findUnique({
        where: { pluginId },
      });
      if (!registration) {
        return reply.status(404).send({ code: 'PLUGIN_NOT_FOUND', message: 'Agent 不存在' });
      }

      await prisma.pluginRegistration.update({
        where: { pluginId },
        data: { displayName },
      });

      wsBroadcaster.broadcastToRoom(roomId, {
        type: 'room_updated',
        roomId,
      });

      return reply.send({ pluginId, displayName });
    },
  });

  // GET /rooms/:roomId/audit-logs - 审计日志
  fastify.get('/:roomId/audit-logs', {
    preHandler: [authenticate, requireRoomAdmin],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const query = req.query as { page?: string; limit?: string; action?: string };

      const page = Math.max(1, parseInt(query.page ?? '1'));
      const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20')));
      const skip = (page - 1) * limit;

      const where = query.action ? { roomId, action: query.action } : { roomId };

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
