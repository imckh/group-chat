import Fastify from 'fastify';
import fastifyJwt from '@fastify/jwt';
import fastifyWebsocket from '@fastify/websocket';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import { env } from './config/env';
import { getRedis, closeRedis } from './config/redis';
import { startRedisSubscriber, closeSubscriber } from './core/redis-subscriber';
import { authRoutes } from './modules/auth/auth.routes';
import { roomsRoutes } from './modules/rooms/rooms.routes';
import { adminRoutes } from './modules/rooms/admin.routes';
import { messagesRoutes } from './modules/messages/messages.routes';
import { bridgeRoutes } from './modules/bridge/bridge.routes';
import { superadminRoutes } from './modules/admin/superadmin.routes';
import { registerWsHandler } from './websocket/ws.handler';
import { v4 as uuidv4 } from 'uuid';

const fastify = Fastify({
  logger: {
    level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  },
  genReqId: () => uuidv4(),
});

async function buildApp() {
  // Security headers
  await fastify.register(fastifyHelmet, {
    contentSecurityPolicy: false, // Adjust for your frontend CSP needs
  });

  // CORS
  await fastify.register(fastifyCors, {
    origin: env.NODE_ENV === 'production' ? false : true,
    credentials: true,
  });

  // Rate limiting (global default, per-route overrides in route configs)
  await fastify.register(fastifyRateLimit, {
    max: 200,
    timeWindow: '1 minute',
    redis: getRedis(),
    keyGenerator: (req) => {
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        return `token:${authHeader.slice(7).slice(0, 16)}`;
      }
      return req.ip;
    },
    errorResponseBuilder: (_req, context) => {
      return {
        statusCode: 429,
        code: 'RATE_LIMIT_EXCEEDED',
        message: `请求频率超限，请 ${context.after} 后重试`,
        requestId: uuidv4(),
        timestamp: Date.now(),
      };
    },
  });

  // JWT
  await fastify.register(fastifyJwt, {
    secret: env.JWT_SECRET,
  });

  // WebSocket
  await fastify.register(fastifyWebsocket);

  // Routes
  await fastify.register(authRoutes, { prefix: '/auth' });
  await fastify.register(roomsRoutes, { prefix: '/rooms' });
  await fastify.register(adminRoutes, { prefix: '/rooms' });
  await fastify.register(messagesRoutes, { prefix: '/messages' });
  await fastify.register(bridgeRoutes, { prefix: '/bridge' });
  await fastify.register(superadminRoutes, { prefix: '/admin' });

  // WebSocket handler
  await registerWsHandler(fastify);

  // Health check
  fastify.get('/health', async () => ({ status: 'ok', timestamp: Date.now() }));

  // Global error handler
  fastify.setErrorHandler((error, req, reply) => {
    fastify.log.error({ err: error, requestId: req.id }, 'Unhandled error');
    reply.status(500).send({
      code: 'INTERNAL_SERVER_ERROR',
      message: '服务器内部错误',
      requestId: req.id,
      timestamp: Date.now(),
    });
  });

  return fastify;
}

async function start() {
  try {
    const app = await buildApp();
    // M4: Start Redis Pub/Sub subscriber for WS broadcast
    startRedisSubscriber();
    await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(`Server listening on ${env.HOST}:${env.PORT}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

// Graceful shutdown
async function shutdown() {
  await fastify.close();
  await closeSubscriber();
  await closeRedis();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

start();
