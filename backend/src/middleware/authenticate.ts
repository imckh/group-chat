import { FastifyRequest, FastifyReply } from 'fastify';
import { getRedis } from '../config/redis';

export async function authenticate(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  try {
    await req.jwtVerify();

    const payload = req.user as { jti?: string };
    if (payload.jti) {
      const redis = getRedis();
      const blacklisted = await redis.get(`jwt:blacklist:${payload.jti}`);
      if (blacklisted) {
        reply.status(401).send({ code: 'TOKEN_REVOKED', message: 'Token 已失效' });
        return;
      }
    }
  } catch {
    reply.status(401).send({ code: 'UNAUTHORIZED', message: '请先登录' });
  }
}
