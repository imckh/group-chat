import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { sha256hex, verifyBridgeToken } from '../../middleware/bridge-auth';
import {
  validateReplay,
  registerPlugin,
  pollMessages,
  handleReply,
  handleStream,
} from './bridge.service';
import {
  RegisterSchema,
  PollSchema,
  ReplySchema,
  StreamSchema,
  type RegisterInput,
} from './bridge.schema';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function extractAndVerifyToken(
  req: FastifyRequest,
  reply: FastifyReply,
  pluginId: string
): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    reply.status(401).send({
      code: 'MISSING_TOKEN',
      message: '缺少 Bearer Token',
      requestId: uuidv4(),
      timestamp: Date.now(),
    });
    return null;
  }
  return authHeader.slice(7);
}

async function verifyRegisteredToken(
  token: string,
  pluginId: string,
  reply: FastifyReply
): Promise<boolean> {
  const registration = await prisma.pluginRegistration.findUnique({
    where: { pluginId },
  });
  if (!registration || !registration.isActive) {
    reply.status(401).send({ code: 'INVALID_TOKEN', message: 'Token 无效或插件未注册' });
    return false;
  }
  if (!verifyBridgeToken(token, registration.tokenHash)) {
    reply.status(401).send({ code: 'INVALID_TOKEN', message: 'Token 无效' });
    return false;
  }
  return true;
}

export async function bridgeRoutes(fastify: FastifyInstance): Promise<void> {
  // POST /bridge/register
  fastify.post('/register', {
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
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

      const input: RegisterInput = parsed.data;
      const token = await extractAndVerifyToken(req, reply, input.pluginId);
      if (!token) return;

      try {
        await validateReplay(input.timestamp, input.nonce);
      } catch (err) {
        const e = err as Error & { code?: string };
        return reply.status(400).send({ code: e.code ?? 'REPLAY_ERROR', message: e.message });
      }

      const tokenHash = sha256hex(token);

      try {
        const result = await registerPlugin(input, tokenHash);
        return reply.send({ sessionId: result.sessionId, pollEndpoint: '/bridge/poll/v2' });
      } catch (err) {
        const e = err as Error & { code?: string };
        if (e.code === 'ALREADY_REGISTERED') {
          return reply.status(409).send({
            code: 'ALREADY_REGISTERED',
            message: '插件已注册活跃会话',
            requestId: uuidv4(),
            timestamp: Date.now(),
          });
        }
        throw err;
      }
    },
  });

  // POST /bridge/poll/v2  — long poll, hold until timeout
  fastify.post('/poll/v2', {
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    handler: async (req, reply) => {
      const parsed = PollSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0].message,
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }

      const { pluginId, sessionId, timeout, timestamp, nonce } = parsed.data;

      const token = await extractAndVerifyToken(req, reply, pluginId);
      if (!token) return;

      const tokenOk = await verifyRegisteredToken(token, pluginId, reply);
      if (!tokenOk) return;

      try {
        await validateReplay(timestamp, nonce);
      } catch (err) {
        const e = err as Error & { code?: string };
        return reply.status(400).send({ code: e.code ?? 'REPLAY_ERROR', message: e.message });
      }

      // Create abort signal tied to client disconnect
      const controller = new AbortController();
      req.raw.on('close', () => controller.abort());

      try {
        const result = await pollMessages(pluginId, sessionId, timeout, controller.signal);
        return reply.send(result);
      } catch (err) {
        const e = err as Error & { code?: string };
        if (e.code === 'INVALID_SESSION') {
          return reply.status(401).send({
            code: 'INVALID_SESSION',
            message: '会话无效',
            requestId: uuidv4(),
            timestamp: Date.now(),
          });
        }
        throw err;
      }
    },
  });

  // POST /bridge/reply  — agent pushes reply
  fastify.post('/reply', {
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    handler: async (req, reply) => {
      const parsed = ReplySchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0].message,
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }

      const { pluginId, timestamp, nonce } = parsed.data;

      const token = await extractAndVerifyToken(req, reply, pluginId);
      if (!token) return;

      const tokenOk = await verifyRegisteredToken(token, pluginId, reply);
      if (!tokenOk) return;

      try {
        await validateReplay(timestamp, nonce);
      } catch (err) {
        const e = err as Error & { code?: string };
        return reply.status(400).send({ code: e.code ?? 'REPLAY_ERROR', message: e.message });
      }

      // M4: Always verify roomId on reply
      const room = await prisma.room.findUnique({
        where: { id: parsed.data.groupId, isActive: true },
      });
      if (!room) {
        return reply.status(404).send({
          code: 'ROOM_NOT_FOUND',
          message: '房间不存在',
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }

      if (room.speakMode === 'human_only') {
        return reply.status(403).send({
          code: 'SPEAK_MODE_RESTRICTED',
          message: '当前房间仅允许人类发言',
        });
      }

      try {
        const result = await handleReply(parsed.data);
        return reply.send({ success: true, broadcastedAt: result.broadcastedAt });
      } catch (err) {
        const e = err as Error & { code?: string };
        if (e.code === 'DUPLICATE_REPLY') {
          return reply.status(409).send({
            code: 'DUPLICATE_REPLY',
            message: '该消息已回复',
            requestId: uuidv4(),
            timestamp: Date.now(),
          });
        }
        if (e.code === 'ROOM_NOT_FOUND') {
          return reply.status(404).send({
            code: 'ROOM_NOT_FOUND',
            message: '房间不存在',
            requestId: uuidv4(),
            timestamp: Date.now(),
          });
        }
        throw err;
      }
    },
  });

  // POST /bridge/stream  — streaming reply (optional)
  fastify.post('/stream', {
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    handler: async (req, reply) => {
      const parsed = StreamSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0].message,
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }

      const { pluginId } = parsed.data;
      const token = await extractAndVerifyToken(req, reply, pluginId);
      if (!token) return;

      const tokenOk = await verifyRegisteredToken(token, pluginId, reply);
      if (!tokenOk) return;

      // M4: Always verify roomId on stream
      const streamRoom = await prisma.room.findUnique({
        where: { id: parsed.data.groupId, isActive: true },
      });
      if (!streamRoom) {
        return reply.status(404).send({
          code: 'ROOM_NOT_FOUND',
          message: '房间不存在',
          requestId: uuidv4(),
          timestamp: Date.now(),
        });
      }

      await handleStream(parsed.data);
      return reply.send({ success: true, action: parsed.data.action });
    },
  });
}
