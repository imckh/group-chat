import { FastifyRequest, FastifyReply } from 'fastify';
import { createHash, timingSafeEqual } from 'crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export function sha256hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function verifyBridgeToken(requestToken: string, storedHash: string): boolean {
  const requestHash = sha256hex(requestToken);
  const a = Buffer.from(requestHash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function bridgeAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    reply.status(401).send({ code: 'MISSING_TOKEN', message: '缺少 Bearer Token' });
    return;
  }

  const token = authHeader.slice(7);
  const body = req.body as { pluginId?: string };

  if (!body?.pluginId) {
    reply.status(400).send({ code: 'MISSING_PLUGIN_ID', message: '缺少 pluginId' });
    return;
  }

  const registration = await prisma.pluginRegistration.findUnique({
    where: { pluginId: body.pluginId },
  });

  if (!registration || !registration.isActive) {
    reply.status(401).send({ code: 'INVALID_TOKEN', message: 'Token 无效或插件未注册' });
    return;
  }

  if (!verifyBridgeToken(token, registration.tokenHash)) {
    reply.status(401).send({ code: 'INVALID_TOKEN', message: 'Token 无效' });
    return;
  }

  // Attach registration to request for downstream handlers
  (req as FastifyRequest & { pluginRegistration: typeof registration }).pluginRegistration =
    registration;
}
