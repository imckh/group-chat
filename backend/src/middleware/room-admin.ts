import { FastifyRequest, FastifyReply } from 'fastify';
import { PrismaClient, RoomMember } from '@prisma/client';

const prisma = new PrismaClient();

declare module 'fastify' {
  interface FastifyRequest {
    roomMember?: RoomMember;
  }
}

export async function requireRoomAdmin(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const user = req.user as { sub: string };
  const { roomId } = req.params as { roomId: string };

  const member = await prisma.roomMember.findUnique({
    where: { roomId_userId: { roomId, userId: user.sub } },
  });

  if (!member || member.role !== 'admin') {
    reply.status(403).send({ code: 'FORBIDDEN', message: '需要管理员权限' });
    return;
  }

  req.roomMember = member;
}
