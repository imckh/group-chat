import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { PrismaClient } from '@prisma/client';
import { authenticate } from '../../middleware/authenticate';

const prisma = new PrismaClient();

const QuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().optional(), // cursor: message createdAt ISO string
});

export async function messagesRoutes(fastify: FastifyInstance): Promise<void> {
  // GET /messages/:roomId/history
  fastify.get('/:roomId/history', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const parsed = QuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0].message,
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }

      const { page, limit, before } = parsed.data;
      const skip = (page - 1) * limit;

      const where = before
        ? { roomId, createdAt: { lt: new Date(before) }, deletedAt: null }
        : { roomId, deletedAt: null };

      const [messages, total] = await Promise.allSettled([
        prisma.message.findMany({
          where,
          skip,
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
        }),
        prisma.message.count({ where }),
      ]);

      if (messages.status === 'rejected') throw messages.reason;
      if (total.status === 'rejected') throw total.reason;

      return reply.send({
        messages: messages.value,
        total: total.value,
        page,
        hasMore: skip + messages.value.length < total.value,
      });
    },
  });
}
