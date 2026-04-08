import { FastifyInstance } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { PrismaClient } from '@prisma/client';
import { RegisterSchema, LoginSchema } from './auth.schema';
import { registerUser, loginUser } from './auth.service';
import { authenticate } from '../../middleware/authenticate';

const prisma = new PrismaClient();

const isTest = process.env.NODE_ENV === 'test';
const AUTH_RATE_LIMIT = { max: isTest ? 1000 : 10, timeWindow: '5 minutes' };

export async function authRoutes(fastify: FastifyInstance): Promise<void> {
  // POST /auth/register
  fastify.post('/register', {
    config: { rateLimit: AUTH_RATE_LIMIT },
    handler: async (req, reply) => {
      const parsed = RegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0].message,
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }

      try {
        const result = await registerUser(parsed.data, fastify);
        return reply.status(201).send(result);
      } catch (err) {
        const error = err as Error & { code?: string };
        if (error.code === 'USERNAME_TAKEN') {
          return reply.status(409).send({
            code: 'USERNAME_TAKEN',
            message: '用户名已存在',
            requestId: uuidv4(),
            timestamp: Date.now(),
          });
        }
        throw err;
      }
    },
  });

  // POST /auth/login  — rate limited: 10次/5分钟/IP（test 环境为 1000）
  fastify.post('/login', {
    config: { rateLimit: AUTH_RATE_LIMIT },
    handler: async (req, reply) => {
      const parsed = LoginSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0].message,
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }

      try {
        const result = await loginUser(parsed.data, fastify);
        return reply.status(200).send(result);
      } catch (err) {
        const error = err as Error & { code?: string };
        if (error.code === 'INVALID_CREDENTIALS') {
          return reply.status(401).send({
            code: 'INVALID_CREDENTIALS',
            message: '用户名或密码错误',
            requestId: uuidv4(),
            timestamp: Date.now(),
          });
        }
        throw err;
      }
    },
  });

  // GET /auth/me
  fastify.get('/me', {
    preHandler: [authenticate],
    handler: async (req, reply) => {
      const user = req.user as { sub: string };

      const found = await prisma.user.findUnique({
        where: { id: user.sub },
        select: { id: true, username: true, systemRole: true },
      });

      if (!found) {
        return reply.status(404).send({ code: 'USER_NOT_FOUND', message: '用户不存在' });
      }

      return reply.send(found);
    },
  });
}
