import { FastifyRequest, FastifyReply } from 'fastify';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export async function requireSuperAdmin(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const user = req.user as { sub: string };

  const found = await prisma.user.findFirst({
    where: { id: user.sub, systemRole: 'superadmin' },
    select: { id: true },
  });

  if (!found) {
    reply.status(403).send({ code: 'FORBIDDEN', message: '需要超级管理员权限' });
  }
}
